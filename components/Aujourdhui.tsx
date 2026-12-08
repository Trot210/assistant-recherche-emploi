"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { formaterDateFr } from "@/lib/prospection/dates";
import { offrePertinente } from "@/lib/prospection/offres";
import { aujourdhuiParis, jourDeRelance } from "@/lib/prospection/workflow";
import { calculerPriorite, resumerPriorite } from "@/lib/prospection/priorite";
import { envoiASurveiller } from "@/lib/prospection/envois-alertes";
import { formaterProgrammation } from "@/lib/prospection/planification";
import type { ContactEntreprise, Entreprise, EnvoiProgramme, Prospection } from "@/types/prospection";
import AlertePanne from "@/components/AlertePanne";
import Automatisation from "@/components/Automatisation";
import CandidaturesARelancer from "@/components/CandidaturesARelancer";
import OutilsBoiteMail from "@/components/OutilsBoiteMail";
import Statistiques from "@/components/Statistiques";
import CoutClaude from "@/components/CoutClaude";
import MailsAFaire from "@/components/MailsAFaire";
import Navigation from "@/components/Navigation";
import ListeRepliable from "@/components/ListeRepliable";
import { repartirMessages, type RelanceDuJour } from "@/lib/prospection/relances-du-jour";
import ReponsesPanel from "@/components/prospection/ReponsesPanel";

const JOURS_NOUVELLES_OFFRES = 3;
const JOURS_ACTIONS_A_VENIR = 7;

function ajouterJours(date: string, jours: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

// Ce qu'il faut faire aujourd'hui, au même endroit : messages à valider, relances
// dues, actions prévues, réponses à lire, nouvelles offres. Tout est calculé sur
// les données existantes, sans appel à Claude.
export default function Aujourdhui({ imapActif }: { imapActif: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [entreprises, setEntreprises] = useState<Entreprise[]>([]);
  const [prospections, setProspections] = useState<Prospection[]>([]);
  const [contacts, setContacts] = useState<ContactEntreprise[]>([]);
  const [envois, setEnvois] = useState<EnvoiProgramme[]>([]);
  const [nouvellesOffres, setNouvellesOffres] = useState<number | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  // Comptés par le bloc des mails ; null tant qu'ils ne sont pas lus.
  const [comptesMails, setComptesMails] = useState<{ entretiens: number; aFaire: number } | null>(null);
  // Les réglages ne sont chargés qu'à leur première ouverture.
  const [reglagesVus, setReglagesVus] = useState(false);

  const charger = useCallback(async () => {
    const depuis = new Date(Date.now() - JOURS_NOUVELLES_OFFRES * 86_400_000).toISOString();
    const [e, p, o, c, ep] = await Promise.all([
      supabase.from("entreprises").select(),
      supabase.from("prospections").select().order("created_at", { ascending: false }),
      supabase.from("offres").select("titre").gte("created_at", depuis).limit(1000),
      supabase.from("contacts").select(),
      supabase.from("envois_programmes").select().in("statut", ["programme", "en_cours", "echec", "annule"]).order("prevu_at"),
    ]);
    const echec = e.error ?? p.error;
    if (echec) setErreur(echec.message);
    else {
      setEntreprises(e.data ?? []);
      setProspections(p.data ?? []);
      setContacts(c.data ?? []);
      setEnvois(ep.error ? [] : (ep.data ?? []));
    }
    setNouvellesOffres(o.error ? null : (o.data ?? []).filter((x) => offrePertinente(x.titre)).length);
    setChargement(false);
  }, [supabase]);

  useEffect(() => {
    charger();
  }, [charger]);

  const aujourdhui = aujourdhuiParis();
  const nomEntreprise = useMemo(() => new Map(entreprises.map((e) => [e.id, e.nom])), [entreprises]);

  const limiteActions = ajouterJours(aujourdhui, JOURS_ACTIONS_A_VENIR);
  const actions = prospections
    .filter((p) => p.type === "initial" && p.prochaine_action && (p.prochaine_action_date ?? "") <= limiteActions)
    .sort((a, b) => ((a.prochaine_action_date ?? "") < (b.prochaine_action_date ?? "") ? -1 : 1));
  const avecMessage = new Set(prospections.map((p) => p.entreprise_id));
  const sansMessage = entreprises.filter((e) => e.statut !== "ecartee" && !avecMessage.has(e.id));

  // Les entreprises à écrire en premier : les mieux notées, pas encore contactées.
  const prioritaires = entreprises
    .map((e) => ({
      entreprise: e,
      priorite: calculerPriorite({
        entreprise: e,
        contacts: contacts.filter((c) => c.entreprise_id === e.id),
        nbMessages: prospections.filter((p) => p.entreprise_id === e.id).length,
      }),
    }))
    .filter((x) => !x.priorite.exclue && x.priorite.score >= 40)
    .sort((a, b) => b.priorite.score - a.priorite.score)
    .slice(0, 3);

  const envoisAVenir = envois.filter((x) => x.statut === "programme" || x.statut === "en_cours");
  // Envois échoués, ou annulés par le site (message modifié, adresse invalide...), à reprogrammer.
  const envoisEchoues = envois.filter((x) => envoiASurveiller(x, new Date()));
  const nomEnvoi = (x: EnvoiProgramme) => {
    const p = prospections.find((y) => y.id === x.prospection_id);
    return p ? `${nomEntreprise.get(p.entreprise_id) ?? "Entreprise"} — ${p.poste_vise}` : "Message";
  };

  const idsProgrammes = new Set(envoisAVenir.map((x) => x.prospection_id));
  const { messages, relances } = repartirMessages(prospections, aujourdhui, idsProgrammes);
  const aRelire = relances.filter((r) => r.brouillon).length;

  const compteurs = [
    { libelle: "Relances", valeur: chargement ? undefined : relances.length, href: "#relances", ton: "ambre" },
    { libelle: "À faire dans les mails", valeur: comptesMails?.aFaire, href: "#a-faire", ton: "brique" },
    { libelle: "Entretiens à venir", valeur: comptesMails?.entretiens, href: "#entretiens", ton: "vert" },
    { libelle: `Offres ciblées (${JOURS_NOUVELLES_OFFRES} j)`, valeur: nouvellesOffres ?? undefined, href: "/offres", ton: "bleu" },
  ];

  const rien =
    !chargement && comptesMails?.entretiens === 0 && comptesMails.aFaire === 0 && relances.length === 0 && messages.length === 0 && actions.length === 0;

  const nom = (p: Prospection) => nomEntreprise.get(p.entreprise_id) ?? "Entreprise";

  const ligneRelance = ({ initial, brouillon }: RelanceDuJour) => {
    const p = (brouillon ?? initial) as Prospection;
    return (
      <div key={p.id} className="prospection-ligne due">
        <div className="prospection-titre">
          {nom(p)} — {p.poste_vise}
        </div>
        <div className="prospection-meta">
          {brouillon ? "Brouillon prêt à relire" : "À préparer"}
          {initial?.date_envoi ? ` · premier envoi le ${formaterDateFr(initial.date_envoi)}` : ""}
          {initial?.prochaine_relance ? ` · prévue le ${formaterDateFr(jourDeRelance(initial.prochaine_relance))}` : ""}
        </div>
      </div>
    );
  };

  return (
    <div className="wrap app">
      <Navigation sousTitre={`Aujourd'hui · ${formaterDateFr(aujourdhui)}`} />

      <nav className="stats compteurs" aria-label="Résumé du jour">
        {compteurs.map((c) => (
          <Link key={c.libelle} href={c.href} className={`stat ${c.valeur ? c.ton : "zero"}`}>
            <b>{c.valeur ?? "…"}</b>
            <span>{c.libelle}</span>
          </Link>
        ))}
      </nav>

      <AlertePanne />
      <CoutClaude alerteSeulement />

      {erreur && <p className="prospection-erreur" style={{ marginBottom: 14 }}>{erreur}</p>}
      {rien && <p className="track-empty">Rien d&apos;urgent aujourd&apos;hui.</p>}

      {relances.length > 0 && (
        <section id="relances" className="prospection-bloc">
          <h3>Relances ({relances.length})</h3>
          <ListeRepliable elements={relances} rendre={ligneRelance} />
          <div className="pied-bloc">
            {aRelire > 0 && (
              <Link href="/prospection?onglet=messages" className="action-btn primary">
                Relire les brouillons ({aRelire})
              </Link>
            )}
            {relances.length > aRelire && (
              <Link href="/prospection?onglet=relances" className={`action-btn${aRelire > 0 ? "" : " primary"}`}>
                Préparer les relances ({relances.length - aRelire})
              </Link>
            )}
          </div>
        </section>
      )}

      <MailsAFaire onComptes={setComptesMails} />

      {envoisEchoues.length > 0 && (
        <section className="prospection-bloc">
          <h3>Envois programmés annulés ou échoués ({envoisEchoues.length})</h3>
          <ListeRepliable
            elements={envoisEchoues}
            rendre={(x) => (
              <div key={x.id} className="prospection-ligne due">
                <div className="prospection-titre">{nomEnvoi(x)}</div>
                <div className="prospection-erreur">
                  {x.statut === "annule" ? "Annulé : " : "Échoué : "}
                  {x.erreur ?? "raison inconnue"}
                </div>
              </div>
            )}
          />
          <div className="pied-bloc">
            <Link href="/prospection?onglet=messages&filtre=programmes" className="action-btn primary">
              Voir les envois programmés
            </Link>
          </div>
        </section>
      )}

      {messages.length > 0 && (
        <section className="prospection-bloc">
          <h3>Premiers messages à valider ({messages.length})</h3>
          <ListeRepliable
            elements={messages}
            rendre={(p) => (
              <div key={p.id} className="prospection-ligne">
                <div className="prospection-titre">
                  {nom(p)} — {p.poste_vise}
                </div>
                <div className="prospection-meta">{p.statut === "a_valider" ? "À relire" : "Prêt à envoyer"}</div>
              </div>
            )}
          />
          <div className="pied-bloc">
            <Link href="/prospection?onglet=messages" className="action-btn primary">
              Ouvrir les messages
            </Link>
          </div>
        </section>
      )}

      <CandidaturesARelancer />

      {envoisAVenir.length > 0 && (
        <section className="prospection-bloc">
          <h3>Envois programmés ({envoisAVenir.length})</h3>
          <ListeRepliable
            elements={envoisAVenir}
            rendre={(x) => (
              <div key={x.id} className="prospection-ligne">
                <div className="prospection-titre">{nomEnvoi(x)}</div>
                <div className="prospection-meta">{formaterProgrammation(new Date(x.prevu_at))}</div>
                {x.statut === "programme" && x.erreur && new Date(x.prevu_at).getTime() < Date.now() && (
                  <div className="prospection-erreur">En retard : {x.erreur}</div>
                )}
              </div>
            )}
          />
          <div className="pied-bloc">
            <Link href="/prospection?onglet=messages&filtre=programmes" className="action-btn">
              Gérer les envois programmés
            </Link>
          </div>
        </section>
      )}

      {actions.length > 0 && (
        <section className="prospection-bloc">
          <h3>Prochaines actions ({actions.length})</h3>
          <ListeRepliable
            elements={actions}
            rendre={(p) => (
              <div
                key={p.id}
                className={`prospection-ligne${p.prochaine_action_date && p.prochaine_action_date <= aujourdhui ? " due" : ""}`}
              >
                <div className="prospection-titre">
                  {nom(p)} — {p.prochaine_action}
                </div>
                <div className="prospection-meta">
                  {p.prochaine_action_date ? `Pour le ${formaterDateFr(p.prochaine_action_date)}` : "Sans date"}
                </div>
              </div>
            )}
          />
        </section>
      )}

      {imapActif ? (
        <ReponsesPanel repliable onAssociee={charger} onFilModifie={charger} />
      ) : (
        <p className="prospection-meta">La lecture des réponses n&apos;est pas configurée (SMTP_USER et SMTP_PASSWORD).</p>
      )}

      {(prioritaires.length > 0 || sansMessage.length > 0) && (
        <section className="prospection-bloc">
          <h3>À écrire en premier</h3>
          <div className="prospection-liste">
            {prioritaires.map(({ entreprise, priorite }) => (
              <div key={entreprise.id} className="prospection-ligne">
                <div className="prospection-titre">
                  {entreprise.nom} — priorité {priorite.score}/100
                </div>
                <div className="prospection-meta">{resumerPriorite(priorite)}</div>
              </div>
            ))}
          </div>
          <div className="pied-bloc">
            <Link href="/prospection?onglet=entreprises" className="action-btn">
              Ouvrir les entreprises
            </Link>
            {sansMessage.length > 0 && <span className="prospection-meta">{sansMessage.length} sans message</span>}
          </div>
        </section>
      )}

      <details className="reglages-bas" onToggle={(e) => e.currentTarget.open && setReglagesVus(true)}>
        <summary>Statistiques, coût et réglages</summary>
        {reglagesVus && (
          <>
            <CoutClaude detail />
            <Statistiques />
            <OutilsBoiteMail imapActif={imapActif} />
            <Automatisation />
          </>
        )}
      </details>
    </div>
  );
}
