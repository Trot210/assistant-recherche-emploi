import { creerClientImap } from "@/lib/mail/imap";
import { NOM_DOSSIER } from "@/lib/mail/dossier";
import { trouverDossierAlertes } from "@/lib/prospection/alertes-emploi";
import { trouverDossier } from "@/lib/prospection/courrier-candidatures";
import { JOURS_MAILS_TEMPORAIRES, trouverDossierLettres, trouverDossierTemporaires } from "@/lib/prospection/courrier-automatique";
import { actionDeNettoyage, critereNettoyage, dateLimiteNettoyage, plancherNettoyage, type ActionNettoyage } from "@/lib/prospection/nettoyage";
import { normaliserIdMessage } from "@/lib/prospection/reponses";

// Nettoyage des dossiers « Refus », « En attente réponse », « Alertes emploi », « Lettres d'information » (30 jours) et « Mails temporaires » (2 jours)
// sont mis à la CORBEILLE de Gmail (récupérables ; Gmail les efface lui-même définitivement après
// 30 jours de plus). Ce code n'efface jamais rien définitivement et ne vide jamais la corbeille.
// Un mail aussi rangé dans « Prospection » est seulement retiré du dossier, pour rester dans
// « Prospection ». Seuls ces cinq dossiers sont touchés : jamais la boîte de réception ni les envoyés.

const MAX_PAR_PASSAGE = 100;

export interface LigneNettoyage {
  dossier: string;
  action: ActionNettoyage;
  expediteur: string;
  sujet: string;
  date: string | null;
}

export interface BilanNettoyage {
  apercu: boolean;
  lignes: LigneNettoyage[];
  corbeille: number;
  retires: number;
  erreurs: string[];
}

export async function nettoyerDossiers(options: { jours: number; apercu: boolean }): Promise<BilanNettoyage> {
  const bilan: BilanNettoyage = { apercu: options.apercu, lignes: [], corbeille: 0, retires: 0, erreurs: [] };

  const client = creerClientImap();
  await client.connect();
  try {
    const boites = await client.list();
    const corbeille = boites.find((b) => b.specialUse === "\\Trash")?.path;
    const prospection = boites.find((b) => b.name === NOM_DOSSIER)?.path;

    // Messages déjà rangés dans « Prospection » : ils n'en sont pas retirés.
    const dansProspection = new Set<string>();
    if (prospection) {
      const verrou = await client.getMailboxLock(prospection, { readOnly: true });
      try {
        for await (const m of client.fetch("1:*", { envelope: true })) {
          const id = normaliserIdMessage(m.envelope?.messageId);
          if (id) dansProspection.add(id);
        }
      } catch {
        /* dossier vide : rien à lire */
      } finally {
        verrou.release();
      }
    }

    let restant = MAX_PAR_PASSAGE;
    // Durée avant la corbeille : 30 jours, sauf les mails temporaires (mots de passe, codes) : 2 jours.
    // Plancher : les mails de candidature reçus avant le début du tri automatique restent dans leur dossier.
    const plancher = plancherNettoyage();
    const dossiers: { libelle: string; chemin: string | null; jours: number; plancher: Date | null }[] = [
      { libelle: "En attente réponse", chemin: trouverDossier(boites, "attente"), jours: options.jours, plancher },
      { libelle: "Refus", chemin: trouverDossier(boites, "refus"), jours: options.jours, plancher },
      { libelle: "Alertes emploi", chemin: trouverDossierAlertes(boites), jours: options.jours, plancher: null },
      { libelle: "Lettres d'information", chemin: trouverDossierLettres(boites), jours: options.jours, plancher: null },
      { libelle: "Mails temporaires", chemin: trouverDossierTemporaires(boites), jours: JOURS_MAILS_TEMPORAIRES, plancher: null },
    ];
    for (const { libelle, chemin, jours, plancher: depuis } of dossiers) {
      if (!chemin || restant <= 0) continue;
      const limite = dateLimiteNettoyage(new Date(), jours);

      const verrou = await client.getMailboxLock(chemin, { readOnly: options.apercu });
      try {
        const uids = (await client.search(critereNettoyage(limite, depuis), { uid: true })) || [];
        if (uids.length === 0) continue;

        const aCorbeille: number[] = [];
        const aRetirer: number[] = [];
        for await (const m of client.fetch(uids.slice(0, restant), { uid: true, envelope: true }, { uid: true })) {
          const action = actionDeNettoyage(normaliserIdMessage(m.envelope?.messageId), dansProspection);
          (action === "retirer" ? aRetirer : aCorbeille).push(m.uid);
          bilan.lignes.push({
            dossier: libelle,
            action,
            expediteur: m.envelope?.from?.[0]?.address ?? "?",
            sujet: m.envelope?.subject ?? "",
            date: m.envelope?.date ? new Date(m.envelope.date).toISOString().slice(0, 10) : null,
          });
        }
        restant -= aCorbeille.length + aRetirer.length;
        if (options.apercu) continue;

        if (aCorbeille.length > 0) {
          if (!corbeille) bilan.erreurs.push("Corbeille de la boîte mail introuvable : rien n'a été supprimé");
          else {
            await client.messageMove(aCorbeille, corbeille, { uid: true });
            bilan.corbeille += aCorbeille.length;
          }
        }
        if (aRetirer.length > 0) {
          // Dans un libellé Gmail, « supprimer » retire seulement le libellé : le message reste ailleurs.
          await client.messageDelete(aRetirer, { uid: true });
          bilan.retires += aRetirer.length;
        }
      } catch (e) {
        bilan.erreurs.push(e instanceof Error ? e.message : "nettoyage impossible");
      } finally {
        verrou.release();
      }
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  return bilan;
}
