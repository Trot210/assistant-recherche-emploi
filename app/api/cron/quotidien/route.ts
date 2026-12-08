import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lireBilanUsage, ouvrirUsage, plafondAtteint, suivreUsage } from "@/lib/anthropic/usage";
import { hunterConfigure, lireQuotaHunter } from "@/lib/hunter/client";
import { classerRecapRecu, dossierDisponible, lireLettresRecentes } from "@/lib/mail/dossier";
import { nettoyerDossiers } from "@/lib/mail/nettoyage";
import { JOURS_AVANT_NETTOYAGE } from "@/lib/prospection/nettoyage";
import { imapConfigure } from "@/lib/mail/imap";
import { estLundi, regrouperLettres } from "@/lib/prospection/lettres-information";
import { entretiensRecents, mailsAFaire } from "@/lib/prospection/mails-a-faire";
import { classerEchanges } from "@/lib/prospection/classement-courrier";
import { detecterReponses } from "@/lib/prospection/detecter-reponses";
import { envoyerEmail, smtpConfigure } from "@/lib/mail/smtp";
import { offrePertinente } from "@/lib/prospection/offres";
import { preparerRelance } from "@/lib/prospection/preparer-relance";
import { ficheAPreparer } from "@/lib/prospection/fiche-entretien";
import { preparerFicheEntretien } from "@/lib/prospection/service-fiche-entretien";
import { lireCandidaturesARelancer } from "@/lib/prospection/relance-candidature";
import { diagnostiquerSante, lireEtatPassage } from "@/lib/prospection/sante";
import { calculerPriorite } from "@/lib/prospection/priorite";
import { MAX_RELANCES_PAR_JOUR, relancesAPreparer } from "@/lib/prospection/quotidien";
import { construireRecap, type DonneesRecap } from "@/lib/prospection/recap";
import { decomposerParis, parisVersUtc } from "@/lib/prospection/planification";
import { aujourdhuiParis, estEnCours, relanceDue } from "@/lib/prospection/workflow";
import type { Database } from "@/types/database.types";

// Plusieurs relances à rédiger (2 appels Claude chacune), la boîte mail à lire et
// un e-mail à envoyer : plus long qu'une route ordinaire.
export const maxDuration = 60;

const JOURS_LECTURE_REPONSES = 120;
// Réponses classées par Claude chaque matin (environ 1 centime chacune).
const MAX_CLASSEMENTS_MATIN = 4;
// Fiches de préparation d'entretien rédigées chaque matin (un appel à Claude chacune, quelques centimes).
const MAX_FICHES_MATIN = 2;
// La lecture de la boîte mail ne doit jamais retarder le récapitulatif ni dépasser la durée
// maximale de la route : passé ce délai, on la déclare indisponible ce matin.
const DELAI_LECTURE_MS = 25_000;

function avecDelai<T>(promesse: Promise<T>, ms: number, defaut: T): Promise<T> {
  return Promise.race([promesse, new Promise<T>((resolve) => setTimeout(() => resolve(defaut), ms))]);
}

// Le traitement du matin travaille pour l'utilisateur seul : il prépare des
// BROUILLONS de relance (jamais envoyés), compte les nouvelles réponses sans les
// enregistrer, et lui envoie un récapitulatif à sa propre adresse. Aucun message
// ne part vers un tiers depuis ici.
async function resoudreAppelant(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && request.headers.get("authorization")?.trim() === `Bearer ${secret}`) {
    const userId = process.env.SYNC_USER_ID?.trim();
    if (!userId) return { error: "SYNC_USER_ID non configuré côté serveur", statut: 500 } as const;
    return { supabase: createAdminClient() as SupabaseClient<Database>, userId } as const;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Non authentifié", statut: 401 } as const;
  return { supabase: supabase as SupabaseClient<Database>, userId: user.id } as const;
}

// Nouvelles réponses d'entreprises à qui l'utilisateur a écrit et qu'il n'a pas encore
// traitées. Lecture seule de la boîte mail ; les nouvelles réponses sont classées (au
// plus MAX_CLASSEMENTS_MATIN, pour borner le coût) et mémorisées, prêtes à valider dans
// « Aujourd'hui ». Rien n'est enregistré sur une candidature sans l'accord de l'utilisateur.
async function compterNouvellesReponses(supabase: SupabaseClient<Database>, userId: string): Promise<number> {
  const bilan = await lireBilanUsage(supabase, userId).catch(() => null);
  const detection = await detecterReponses(supabase, userId, {
    jours: JOURS_LECTURE_REPONSES,
    maxClassements: MAX_CLASSEMENTS_MATIN,
    claudeDisponible: bilan ? !plafondAtteint(bilan) : true,
  });
  return detection.propositions.filter((p) => p.classement.type !== "automatique").length;
}

export async function POST(request: Request) {
  const appelant = await resoudreAppelant(request);
  if ("error" in appelant) return NextResponse.json({ error: appelant.error }, { status: appelant.statut });
  const { supabase, userId } = appelant;

  const corps = await request.json().catch(() => null);
  const simulation = corps?.simulation === true;
  const aujourdhui = aujourdhuiParis();

  const { data: reglages } = await supabase
    .from("reglages")
    .select("relances_auto, recap_actif, dernier_traitement")
    .eq("user_id", userId)
    .maybeSingle();
  const relancesAuto = reglages?.relances_auto ?? true;
  const recapActif = reglages?.recap_actif ?? true;

  if (!simulation && corps?.forcer !== true && reglages?.dernier_traitement === aujourdhui) {
    return NextResponse.json({ deja_fait: true, date: aujourdhui });
  }

  const { data: profil } = await supabase.from("profil").select().eq("user_id", userId).maybeSingle();

  // 1. Relances dues : brouillons préparés dans la limite du jour et du plafond Claude.
  const { data: toutes } = await supabase.from("prospections").select().eq("user_id", userId);
  const prospections = toutes ?? [];
  const { data: entreprises } = await supabase.from("entreprises").select().eq("user_id", userId);
  const nomEntreprise = new Map((entreprises ?? []).map((e) => [e.id, e.nom]));

  const dues = prospections.filter((p) => p.type === "initial" && relanceDue(p, aujourdhui));
  const idsAPreparer = relancesAPreparer(prospections, aujourdhui, MAX_RELANCES_PAR_JOUR);
  const dejaEnPreparation = new Set(prospections.filter((p) => p.parent_id && estEnCours(p.statut)).map((p) => p.parent_id));

  const relancesPreparees: DonneesRecap["relancesPreparees"] = [];
  const raisonsEchec = new Map<string, string>();

  // Le coût du classement des réponses est compté à part des relances.
  suivreUsage(supabase, userId, "classement-reponses");
  // null : lecture impossible ou trop lente ce matin (indiqué dans le récapitulatif).
  const lecture: Promise<number | null> = imapConfigure()
    ? avecDelai(
        compterNouvellesReponses(supabase, userId).catch((e): null => {
          console.error("Lecture des réponses impossible (traitement quotidien):", e);
          return null;
        }),
        DELAI_LECTURE_MS,
        null,
      )
    : Promise.resolve(null);

  let plafond = false;
  if (!relancesAuto) {
    for (const id of idsAPreparer) raisonsEchec.set(id, "relances automatiques désactivées");
  } else if (simulation) {
    for (const id of idsAPreparer) raisonsEchec.set(id, "simulation : rien n'est rédigé");
  } else if (!profil) {
    for (const id of idsAPreparer) raisonsEchec.set(id, "profil non renseigné");
  } else {
    const bloque = await ouvrirUsage(supabase, userId, "relances-auto");
    plafond = bloque !== null;
    for (const id of idsAPreparer) {
      if (plafond) {
        raisonsEchec.set(id, "plafond Claude atteint");
        continue;
      }
      try {
        const r = await preparerRelance(supabase, userId, id, profil);
        const initial = prospections.find((p) => p.id === id);
        if ("erreur" in r) raisonsEchec.set(id, r.erreur);
        else relancesPreparees.push({ entreprise: nomEntreprise.get(r.prospection.entreprise_id) ?? "Entreprise", poste: initial?.poste_vise ?? r.prospection.poste_vise });
      } catch (e) {
        console.error("Préparation d'une relance impossible (traitement quotidien):", e);
        raisonsEchec.set(id, "rédaction impossible");
      }
    }
  }

  const relancesRestantes: DonneesRecap["relancesRestantes"] = dues
    .filter((p) => !dejaEnPreparation.has(p.id) && !relancesPreparees.some((r) => r.entreprise === (nomEntreprise.get(p.entreprise_id) ?? "") && r.poste === p.poste_vise))
    .map((p) => ({
      entreprise: nomEntreprise.get(p.entreprise_id) ?? "Entreprise",
      poste: p.poste_vise,
      raison: raisonsEchec.get(p.id) ?? "limite de relances préparées par jour",
    }));

  // 2. État du jour, relu après la préparation des brouillons.
  const { data: apres } = await supabase.from("prospections").select().eq("user_id", userId);
  const etat = apres ?? prospections;
  const { data: contacts } = await supabase.from("contacts").select().eq("user_id", userId);

  const hier = new Date(Date.now() - 26 * 3_600_000).toISOString();
  const { data: offresRecentes } = await supabase.from("offres").select("titre").eq("user_id", userId).gte("created_at", hier).limit(1000);

  // Envois programmés : ceux du jour (information) et les échecs récents (à traiter).
  const debutJour = parisVersUtc(aujourdhui, "00:00");
  const finJour = new Date(debutJour.getTime() + 86_400_000);
  const { data: envoisDuJour } = await supabase
    .from("envois_programmes")
    .select("prospection_id, prevu_at")
    .eq("user_id", userId)
    .eq("statut", "programme")
    .gte("prevu_at", debutJour.toISOString())
    .lt("prevu_at", finJour.toISOString())
    .order("prevu_at");
  const { data: envoisEchoues } = await supabase
    .from("envois_programmes")
    .select("prospection_id, erreur")
    .eq("user_id", userId)
    .eq("statut", "echec")
    .gte("termine_at", new Date(Date.now() - 26 * 3_600_000).toISOString());
  const entrepriseDe = (prospectionId: string) => {
    const p = etat.find((x) => x.id === prospectionId);
    return p ? (nomEntreprise.get(p.entreprise_id) ?? "Entreprise") : "Entreprise";
  };

  const bilan = await lireBilanUsage(supabase, userId).catch(() => null);
  const quotaHunter = hunterConfigure() ? await lireQuotaHunter().catch(() => null) : null;

  const prioritaires = (entreprises ?? [])
    .map((e) => ({
      nom: e.nom,
      priorite: calculerPriorite({
        entreprise: e,
        contacts: (contacts ?? []).filter((c) => c.entreprise_id === e.id),
        nbMessages: etat.filter((p) => p.entreprise_id === e.id).length,
      }),
    }))
    .filter((x) => !x.priorite.exclue && x.priorite.score >= 40)
    .sort((a, b) => b.priorite.score - a.priorite.score)
    .slice(0, 3);

  const nouvellesReponses = await lecture;

  // Filet de sécurité du matin : copie dans le dossier « Prospection » les messages envoyés ces
  // derniers jours et déplace les réponses reçues, au cas où un passage aurait échoué.
  if (!simulation && dossierDisponible()) {
    await avecDelai(
      classerEchanges(supabase, userId, { jours: 3, apercu: false }).catch((e): null => {
        console.error("Classement du matin dans le dossier impossible:", e);
        return null;
      }),
      15_000,
      null,
    );
  }

  // Nettoyage des dossiers « Refus », « En attente réponse » et « Alertes emploi » (mails de plus de 30 jours, mis à la
  // corbeille de la boîte mail). Seulement si le réglage est lisible ET actif : sans lui, rien n'est supprimé.
  if (!simulation && dossierDisponible()) {
    const { data: nettoyage, error: nettoyageError } = await supabase.from("reglages").select("purge_dossiers").eq("user_id", userId).maybeSingle();
    if (!nettoyageError && (nettoyage?.purge_dossiers ?? true)) {
      await avecDelai(
        nettoyerDossiers({ jours: JOURS_AVANT_NETTOYAGE, apercu: false }).catch((e): null => {
          console.error("Nettoyage des dossiers impossible:", e);
          return null;
        }),
        15_000,
        null,
      );
    }
  }

  // Mails de candidature à traiter : lus dans la mémoire du tri (aucun appel à la boîte mail ni à Claude). Si la
  // migration 0027 n'est pas appliquée, la requête échoue et ces deux blocs sont simplement absents.
  const { data: lignesCourrier, error: courrierError } = await supabase
    .from("courrier_candidatures")
    .select("nature, expediteur, sujet, resume, date_mail, action_requise, action_texte, action_lien, action_faite_at")
    .eq("user_id", userId)
    .or("nature.eq.entretien,action_requise.eq.true")
    .gte("date_mail", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .limit(100);
  const lignesATraiter = courrierError ? [] : (lignesCourrier ?? []);

  // Bilan du lundi : lettres d'information de la semaine et liens de désinscription (lecture seule).
  const lettresDeLaSemaine =
    !simulation && estLundi(aujourdhui) && dossierDisponible()
      ? await avecDelai(
          lireLettresRecentes({ jours: 7 })
            .then(regrouperLettres)
            .catch((e): null => {
              console.error("Lecture des lettres d'information impossible:", e);
              return null;
            }),
          15_000,
          null,
        )
      : null;

  // Fiches de préparation pour les invitations à un entretien récentes qui n'en ont pas encore (au plus
  // MAX_FICHES_MATIN, dans la limite du plafond Claude). Sans la migration 0028, la requête échoue : on passe.
  if (!simulation && profil) {
    const { data: entretiensSansFiche, error: ficheError } = await supabase
      .from("courrier_candidatures")
      .select("id, nature, date_mail, fiche_entretien")
      .eq("user_id", userId)
      .eq("nature", "entretien")
      .is("fiche_entretien", null)
      .is("action_faite_at", null)
      .gte("date_mail", new Date(Date.now() - 14 * 86_400_000).toISOString())
      .limit(20);
    const aPreparer = ficheError ? [] : ficheAPreparer(entretiensSansFiche ?? []).slice(0, MAX_FICHES_MATIN);
    if (aPreparer.length > 0 && !plafond && (await ouvrirUsage(supabase, userId, "fiche-entretien")) === null) {
      for (const id of aPreparer) {
        try {
          const r = await preparerFicheEntretien(supabase, userId, id);
          if ("erreur" in r) console.error("Fiche d'entretien non préparée (traitement quotidien):", r.erreur);
        } catch (e) {
          console.error("Préparation d'une fiche d'entretien impossible (traitement quotidien):", e);
        }
      }
    }
  }

  // Panne de l'automatisation et candidatures sur offres sans nouvelles : lues dans la base, sans Claude. Si la
  // migration 0028 n'est pas appliquée, les lectures renvoient simplement des listes vides.
  const alertesSysteme = diagnostiquerSante(await lireEtatPassage(supabase, userId).catch(() => ({ dernierPassage: null, derniereErreur: null })));
  const candidaturesARelancer = await lireCandidaturesARelancer(supabase, userId).catch(() => []);

  const donnees: DonneesRecap = {
    aujourdhui,
    urlSite: new URL(request.url).origin,
    aValider: etat
      .filter((p) => estEnCours(p.statut))
      .map((p) => ({ entreprise: nomEntreprise.get(p.entreprise_id) ?? "Entreprise", poste: p.poste_vise, relance: p.type === "relance" })),
    relancesPreparees,
    relancesRestantes,
    nouvellesReponses: nouvellesReponses ?? 0,
    reponsesIndisponibles: imapConfigure() && nouvellesReponses === null,
    actionsDuJour: etat
      .filter((p) => p.type === "initial" && p.prochaine_action && p.prochaine_action_date && p.prochaine_action_date <= aujourdhui)
      .map((p) => ({ entreprise: nomEntreprise.get(p.entreprise_id) ?? "Entreprise", action: p.prochaine_action as string, date: p.prochaine_action_date })),
    envoisDuJour: (envoisDuJour ?? []).map((e) => ({ entreprise: entrepriseDe(e.prospection_id), heure: decomposerParis(new Date(e.prevu_at)).heure })),
    envoisEchoues: (envoisEchoues ?? []).map((e) => ({ entreprise: entrepriseDe(e.prospection_id), raison: e.erreur ?? "raison inconnue" })),
    entretiens: entretiensRecents(lignesATraiter, new Date(), 2).map((e) => ({ expediteur: e.expediteur, sujet: e.sujet })),
    mailsAFaire: mailsAFaire(lignesATraiter).map((m) => ({ expediteur: m.expediteur, action: m.action, lien: m.lien })),
    lettresDeLaSemaine: lettresDeLaSemaine ?? undefined,
    alertesSysteme,
    candidaturesARelancer: candidaturesARelancer.map((c) => ({ entreprise: c.entreprise, poste: c.titre, jours: c.jours })),
    nouvellesOffres: (offresRecentes ?? []).filter((o) => offrePertinente(o.titre)).length,
    prioritaires: prioritaires.map((x) => ({
      nom: x.nom,
      score: x.priorite.score,
      resume: [...x.priorite.raisons].slice(0, 3).join(", ") || "aucun atout particulier",
    })),
    coutMoisUsd: bilan?.depenseMoisUsd ?? null,
    plafondUsd: bilan?.plafondUsd ?? null,
    hunterVerificationsRestantes: quotaHunter ? quotaHunter.verifications.disponibles - quotaHunter.verifications.utilisees : null,
    plafondAtteint: plafond || (bilan ? plafondAtteint(bilan) : false),
  };

  const recap = construireRecap(donnees);

  // 3. Récapitulatif envoyé à l'utilisateur seul (sa propre adresse d'envoi).
  let recapEnvoye = false;
  let recapErreur: string | null = null;
  if (recap && recapActif && !simulation && smtpConfigure()) {
    try {
      const { messageId } = await envoyerEmail({ a: process.env.SMTP_USER as string, objet: recap.sujet, corps: recap.texte, nomExpediteur: "Le Rayon" });
      recapEnvoye = true;
      // Le récapitulatif arrive en boîte de réception : on le range avec le reste de la prospection.
      await classerRecapRecu(messageId);
    } catch (e) {
      console.error("Envoi du récapitulatif impossible:", e);
      recapErreur = e instanceof Error ? e.message : "erreur inconnue";
    }
  }

  if (!simulation) {
    await supabase.from("reglages").upsert({ user_id: userId, dernier_traitement: aujourdhui, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  }

  return NextResponse.json({
    date: aujourdhui,
    simulation,
    relances_preparees: relancesPreparees.length,
    relances_non_preparees: relancesRestantes.length,
    nouvelles_reponses: donnees.nouvellesReponses,
    reponses_indisponibles: donnees.reponsesIndisponibles,
    nb_actions: recap?.nbActions ?? 0,
    recap_envoye: recapEnvoye,
    recap_erreur: recapErreur,
    recap: simulation ? recap : undefined,
  });
}
