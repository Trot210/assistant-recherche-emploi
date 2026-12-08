"use client";

import Navigation from "@/components/Navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formaterDateFr } from "@/lib/prospection/dates";
import { estEnvoye } from "@/lib/prospection/suppression";
import { aujourdhuiParis, estEnCours, jourDeRelance, relanceDue } from "@/lib/prospection/workflow";
import type { Langue } from "@/types/database.types";
import type { ContactEntreprise, Entreprise, EnvoiProgramme, Prospection as ProspectionRow } from "@/types/prospection";
import RechercheEntreprises from "./RechercheEntreprises";
import EntrepriseRow from "./EntrepriseRow";
import MessageCard, { type CvInfo } from "./MessageCard";
import CvReference from "./CvReference";
import EmployeursQuiRecrutent from "./EmployeursQuiRecrutent";
import EnvoisProgrammes from "./EnvoisProgrammes";
import Bilan from "./Bilan";
import MessageEnvoye from "./MessageEnvoye";
import ReponsesPanel from "./ReponsesPanel";
import CoutClaude from "@/components/CoutClaude";
import { BAREME, calculerPriorite, type Priorite } from "@/lib/prospection/priorite";
import { filtrerEntreprises, trierParScore } from "@/lib/prospection/liste-entreprises";

export type Onglet = "entreprises" | "messages" | "relances" | "bilan";
export type FiltreMessages = "en_cours" | "programmes" | "envoyes" | "tous";
type TriEntreprises = "recentes" | "priorite";

interface Props {
  userId: string;
  hunterActif: boolean;
  smtpActif: boolean;
  imapActif: boolean;
  ongletInitial?: Onglet;
  filtreInitial?: FiltreMessages;
}

// Les listes ci-dessous sont chargées en entier : ce volet gère quelques
// dizaines à quelques centaines d'entreprises ciblées à la main, loin des
// 1000 lignes que PostgREST renvoie par défaut. Si l'import devait
// grossir, il faudrait paginer côté base comme le dashboard des offres.
export default function Prospection({ userId, hunterActif, smtpActif, imapActif, ongletInitial, filtreInitial }: Props) {
  const supabase = useMemo(() => createClient(), []);
  // Coût Claude et CV : repliés en bas de page, la liste passe avant. Chargés à la première ouverture.
  const [reglagesVus, setReglagesVus] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [trouver, setTrouver] = useState(false);
  const [onglet, setOnglet] = useState<Onglet>(ongletInitial ?? "entreprises");
  const [filtreMessages, setFiltreMessages] = useState<FiltreMessages>(filtreInitial ?? "en_cours");
  const [entreprises, setEntreprises] = useState<Entreprise[]>([]);
  const [contacts, setContacts] = useState<ContactEntreprise[]>([]);
  const [prospections, setProspections] = useState<ProspectionRow[]>([]);
  const [envois, setEnvois] = useState<EnvoiProgramme[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [voirEcartees, setVoirEcartees] = useState(false);
  const [tri, setTri] = useState<TriEntreprises>("priorite");
  const [relanceEnCours, setRelanceEnCours] = useState<string | null>(null);
  const [cvs, setCvs] = useState<Record<Langue, CvInfo | null>>({ fr: null, en: null });

  const charger = useCallback(async () => {
    const [e, c, p, ep] = await Promise.all([
      supabase.from("entreprises").select().order("created_at", { ascending: false }),
      supabase.from("contacts").select(),
      supabase.from("prospections").select().order("created_at", { ascending: false }),
      supabase.from("envois_programmes").select().order("prevu_at", { ascending: true }),
    ]);
    // La table des envois programmés peut manquer tant que la migration 0020 n'est pas appliquée.
    const echec = e.error ?? c.error ?? p.error;
    if (echec) {
      setErreur(echec.message);
    } else {
      setEntreprises(e.data ?? []);
      setContacts(c.data ?? []);
      setProspections(p.data ?? []);
      setEnvois(ep.error ? [] : (ep.data ?? []));
    }
    setChargement(false);
  }, [supabase]);

  const chargerCv = useCallback(async () => {
    const res = await fetch("/api/profil/cv");
    const data = await res.json().catch(() => ({}));
    setCvs(res.ok && data.cv ? data.cv : { fr: null, en: null });
  }, []);

  useEffect(() => {
    charger();
    chargerCv();
  }, [charger, chargerCv]);

  const aujourdhui = aujourdhuiParis();
  const envoisActifs = envois.filter((x) => x.statut === "programme" || x.statut === "en_cours").length;
  // Les entreprises « écartées » (retirées de la liste) restent en base pour
  // garder l'historique de leurs messages, mais n'encombrent plus la liste ni
  // les compteurs.
  const entreprisesActives = useMemo(() => entreprises.filter((e) => e.statut !== "ecartee"), [entreprises]);
  const entreprisesEcartees = useMemo(() => entreprises.filter((e) => e.statut === "ecartee"), [entreprises]);
  // Note de priorité de chaque entreprise (règles simples, voir lib/prospection/priorite.ts).
  const priorites = useMemo(() => {
    const parEntreprise = new Map<string, Priorite>();
    for (const e of entreprises) {
      parEntreprise.set(
        e.id,
        calculerPriorite({
          entreprise: e,
          contacts: contacts.filter((c) => c.entreprise_id === e.id),
          nbMessages: prospections.filter((p) => p.entreprise_id === e.id).length,
        }),
      );
    }
    return parEntreprise;
  }, [entreprises, contacts, prospections]);
  const entreprisesAffichees = useMemo(() => {
    const liste = voirEcartees && entreprisesEcartees.length > 0 ? entreprisesEcartees : entreprisesActives;
    const trouvees = filtrerEntreprises(liste, recherche);
    return tri === "priorite" ? trierParScore(trouvees, (e) => priorites.get(e.id)?.score) : trouvees;
  }, [voirEcartees, entreprisesEcartees, entreprisesActives, recherche, tri, priorites]);
  const entrepriseParId = useMemo(() => new Map(entreprises.map((e) => [e.id, e])), [entreprises]);
  const contactParId = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const stats = useMemo(() => {
    const initiaux = prospections.filter((p) => p.type === "initial");
    // Un message qui n'est pas arrivé (adresse invalide) ne compte ni comme envoyé ni comme sans réponse.
    const envoyes = initiaux.filter(
      (p) => ["envoyee", "reponse_recue", "sans_suite"].includes(p.statut) && p.reponse_type !== "non_distribue",
    );
    const reponses = initiaux.filter((p) => p.statut === "reponse_recue");
    return {
      entreprises: entreprisesActives.length,
      aTraiter: prospections.filter((p) => estEnCours(p.statut)).length,
      envoyes: envoyes.length,
      reponses: reponses.length,
      taux: envoyes.length > 0 ? Math.round((reponses.length / envoyes.length) * 100) : null,
      relancesDues: initiaux.filter((p) => relanceDue(p, aujourdhui)).length,
    };
  }, [prospections, entreprisesActives, aujourdhui]);

  // « À traiter » : brouillons et messages prêts. « Envoyés et clos » : un fil par
  // candidature envoyée (le message initial ; ses relances s'affichent dedans).
  const messagesEnCours = prospections.filter((p) => estEnCours(p.statut));
  const fils = prospections.filter((p) => p.type === "initial" && estEnvoye(p));
  const actionsPrevues = fils
    .filter((p) => p.prochaine_action)
    .sort((a, b) => ((a.prochaine_action_date ?? "9999") < (b.prochaine_action_date ?? "9999") ? -1 : 1));

  const relances = prospections
    .filter((p) => p.type === "initial" && p.statut === "envoyee" && p.prochaine_relance !== null)
    .sort((a, b) => (a.prochaine_relance! < b.prochaine_relance! ? -1 : 1));

  function retirerMessages(ids: string[]) {
    setProspections((l) => l.filter((p) => !ids.includes(p.id)));
  }

  function entrepriseSupprimee(entrepriseId: string, ids: string[]) {
    setEntreprises((l) => l.filter((e) => e.id !== entrepriseId));
    setContacts((l) => l.filter((c) => c.entreprise_id !== entrepriseId));
    retirerMessages(ids);
  }

  function entrepriseRetiree(maj: Entreprise, ids: string[]) {
    setEntreprises((l) => l.map((e) => (e.id === maj.id ? maj : e)));
    retirerMessages(ids);
  }

  function remplacerProspection(maj: ProspectionRow) {
    setProspections((liste) => liste.map((p) => (p.id === maj.id ? maj : p)));
  }

  function ajouterProspection(nouvelle: ProspectionRow) {
    setProspections((liste) => [nouvelle, ...liste]);
    setFiltreMessages("en_cours");
    setOnglet("messages");
  }

  async function preparerRelance(initial: ProspectionRow) {
    setRelanceEnCours(initial.id);
    setErreur(null);
    try {
      const res = await fetch("/api/prospection/generer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parent_id: initial.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur lors de la préparation de la relance");
      ajouterProspection(data.prospection);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la préparation de la relance");
    } finally {
      setRelanceEnCours(null);
    }
  }

  const nbParEntreprise = useMemo(() => {
    const compte = new Map<string, number>();
    for (const p of prospections) compte.set(p.entreprise_id, (compte.get(p.entreprise_id) ?? 0) + 1);
    return compte;
  }, [prospections]);

  return (
    <div className="wrap app">
      <Navigation sousTitre="Candidatures spontanées" />

      <p className="resume-liste">
        <b>{stats.envoyes}</b> message{stats.envoyes > 1 ? "s" : ""} envoyé{stats.envoyes > 1 ? "s" : ""}
        {stats.taux !== null && (
          <>
            {" · "}
            <b>{stats.taux}&nbsp;%</b> de réponses ({stats.reponses})
          </>
        )}
      </p>

      <CoutClaude alerteSeulement />
      {erreur && <p className="prospection-erreur" style={{ marginBottom: 14 }}>{erreur}</p>}

      <div className="prospection-tabs">
        {(
          [
            ["entreprises", `Entreprises (${entreprisesActives.length})`],
            ["messages", `Messages (${stats.aTraiter} en cours)`],
            ["relances", `Relances (${stats.relancesDues} dues)`],
            ["bilan", "Bilan"],
          ] as [Onglet, string][]
        ).map(([id, libelle]) => (
          <button key={id} className={`chip${onglet === id ? " active" : ""}`} onClick={() => setOnglet(id)}>
            {libelle}
          </button>
        ))}
      </div>

      {chargement && <p className="prospection-meta">Chargement...</p>}

      {!chargement && onglet === "entreprises" && (
        <>
          <div className="barre-liste">
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Entreprise, ville, secteur…"
              aria-label="Chercher dans mes entreprises"
              autoComplete="off"
            />
            <button type="button" className="action-btn" aria-expanded={trouver} onClick={() => setTrouver((v) => !v)}>
              {trouver ? "Fermer la recherche" : "+ Trouver des entreprises"}
            </button>
            <select value={tri} onChange={(e) => setTri(e.target.value as TriEntreprises)} aria-label="Ordre de la liste">
              <option value="priorite">Priorité d&apos;abord</option>
              <option value="recentes">Plus récentes</option>
            </select>
            {entreprisesEcartees.length > 0 && (
              <button
                type="button"
                className={`chip${voirEcartees ? " active" : ""}`}
                aria-pressed={voirEcartees}
                onClick={() => setVoirEcartees((v) => !v)}
              >
                Écartées ({entreprisesEcartees.length})
              </button>
            )}
          </div>
          {/* Masqué plutôt que démonté : les résultats d'une recherche restent là si on referme. */}
          <div hidden={!trouver && entreprises.length > 0}>
            <RechercheEntreprises
              userId={userId}
              onImportees={(nouvelles) => setEntreprises((liste) => [...nouvelles, ...liste])}
            />
            <EmployeursQuiRecrutent
              entreprises={entreprises}
              onCiblee={(e) =>
                setEntreprises((liste) => (liste.some((x) => x.id === e.id) ? liste.map((x) => (x.id === e.id ? e : x)) : [e, ...liste]))
              }
            />
          </div>
          <details className="legende-note">
            <summary>La note sur 100 dit à qui écrire en premier</summary>
            <ul>
              {BAREME.map((regle) => (
                <li key={regle}>{regle}</li>
              ))}
            </ul>
          </details>
          <div className="prospection-liste">
            {entreprisesAffichees.length === 0 && (
              <p className="track-empty">
                {recherche.trim()
                  ? "Aucune entreprise de ta liste ne correspond à cette recherche."
                  : "Aucune entreprise pour l\u2019instant. Lance une recherche ci-dessus et importe celles qui t\u2019intéressent."}
              </p>
            )}
            {entreprisesAffichees.map((entreprise) => (
              <EntrepriseRow
                key={entreprise.id}
                userId={userId}
                hunterActif={hunterActif}
                entreprise={entreprise}
                priorite={priorites.get(entreprise.id)}
                contacts={contacts.filter((c) => c.entreprise_id === entreprise.id)}
                nbMessages={nbParEntreprise.get(entreprise.id) ?? 0}
                messages={prospections.filter((p) => p.entreprise_id === entreprise.id)}
                nbProgrammes={
                  envois.filter(
                    (x) =>
                      (x.statut === "programme" || x.statut === "en_cours") &&
                      prospections.some((p) => p.id === x.prospection_id && p.entreprise_id === entreprise.id),
                  ).length
                }
                onRetiree={entrepriseRetiree}
                onSupprimee={entrepriseSupprimee}
                onEntrepriseChange={(maj) => setEntreprises((l) => l.map((e) => (e.id === maj.id ? maj : e)))}
                onContactAjoute={(c) => setContacts((l) => [...l, c])}
                onContactMaj={(c) => setContacts((l) => l.map((x) => (x.id === c.id ? c : x)))}
                onContactSupprime={(id) => setContacts((l) => l.filter((c) => c.id !== id))}
                onMessageCree={ajouterProspection}
              />
            ))}
          </div>
        </>
      )}

      {!chargement && onglet === "messages" && (
        <>
          <div className="chip-row" style={{ marginBottom: 16 }}>
            {(
              [
                ["en_cours", `À traiter (${messagesEnCours.length})`],
                ["programmes", `Programmés (${envoisActifs})`],
                ["envoyes", `Envoyés et clos (${fils.length})`],
                ["tous", "Tous"],
              ] as [FiltreMessages, string][]
            ).map(([id, libelle]) => (
              <button
                key={id}
                className={`chip${filtreMessages === id ? " active" : ""}`}
                onClick={() => setFiltreMessages(id)}
              >
                {libelle}
              </button>
            ))}
          </div>

          {filtreMessages === "programmes" && (
            <EnvoisProgrammes envois={envois} prospections={prospections} entreprises={entreprises} contacts={contacts} onChange={charger} />
          )}

          {(filtreMessages === "envoyes" || filtreMessages === "tous") && imapActif && (
            <ReponsesPanel onAssociee={remplacerProspection} onFilModifie={charger} />
          )}

          <div className="prospection-liste" style={filtreMessages === "programmes" ? { display: "none" } : undefined}>
            {filtreMessages !== "envoyes" && messagesEnCours.length === 0 && filtreMessages === "en_cours" && (
              <p className="track-empty">Aucun message à traiter. Rédige-en un depuis la fiche d&apos;une entreprise.</p>
            )}
            {filtreMessages !== "envoyes" &&
              messagesEnCours.map((p) => (
                <MessageCard
                  key={p.id}
                  cvs={cvs}
                  smtpActif={smtpActif}
                  prospection={p}
                  entreprise={entrepriseParId.get(p.entreprise_id)}
                  contact={p.contact_id ? contactParId.get(p.contact_id) : undefined}
                  onChange={remplacerProspection}
                  onFilModifie={charger}
                  nbRelances={prospections.filter((r) => r.parent_id === p.id).length}
                  onSupprime={retirerMessages}
                  programmation={envois.find((x) => x.prospection_id === p.id && (x.statut === "programme" || x.statut === "en_cours"))}
                  onVoirProgrammes={() => {
                    setFiltreMessages("programmes");
                    setOnglet("messages");
                  }}
                />
              ))}

            {filtreMessages !== "en_cours" && fils.length === 0 && (
              <p className="track-empty">Aucune candidature envoyée pour l&apos;instant.</p>
            )}
            {filtreMessages !== "en_cours" &&
              fils.map((p) => (
                <MessageEnvoye
                  key={p.id}
                  prospection={p}
                  relances={prospections.filter((r) => r.parent_id === p.id && estEnvoye(r))}
                  nbRelances={prospections.filter((r) => r.parent_id === p.id).length}
                  entreprise={entrepriseParId.get(p.entreprise_id)}
                  contact={p.contact_id ? contactParId.get(p.contact_id) : undefined}
                  cvs={cvs}
                  onChange={remplacerProspection}
                  onFilModifie={charger}
                  onSupprime={retirerMessages}
                />
              ))}
          </div>
        </>
      )}

      {!chargement && onglet === "bilan" && <Bilan prospections={prospections} contacts={contacts} entreprises={entreprises} />}

      {!chargement && onglet === "relances" && actionsPrevues.length > 0 && (
        <div className="prospection-bloc">
          <h3>Prochaines actions</h3>
          <div className="prospection-liste">
            {actionsPrevues.map((p) => (
              <div
                key={p.id}
                className={`prospection-ligne${p.prochaine_action_date && p.prochaine_action_date <= aujourdhui ? " due" : ""}`}
              >
                <div className="prospection-titre">
                  {entrepriseParId.get(p.entreprise_id)?.nom ?? "Entreprise"} — {p.prochaine_action}
                </div>
                <div className="prospection-meta">
                  {p.prochaine_action_date ? `Pour le ${formaterDateFr(p.prochaine_action_date)}` : "Sans date"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!chargement && onglet === "relances" && (
        <div className="prospection-liste">
          {relances.length === 0 && (
            <p className="track-empty">
              Aucune relance planifiée. Elles apparaissent ici dès qu&apos;un message est marqué comme envoyé
              (relance à J+7, puis J+14).
            </p>
          )}
          {relances.map((p) => {
            const due = relanceDue(p, aujourdhui);
            const entreprise = entrepriseParId.get(p.entreprise_id);
            const enPreparation = prospections.some((r) => r.parent_id === p.id && estEnCours(r.statut));
            return (
              <div key={p.id} className={`prospection-ligne${due ? " due" : ""}`}>
                <div className="prospection-ligne-tete">
                  <div>
                    <div className="prospection-titre">
                      {entreprise?.nom ?? "Entreprise"} — {p.poste_vise}
                    </div>
                    <div className="prospection-meta">
                      Envoyé le {p.date_envoi} · {p.nb_relances} relance(s) déjà envoyée(s) · prochaine le{" "}
                      {jourDeRelance(p.prochaine_relance as string)}
                      {due && " — à faire maintenant"}
                    </div>
                  </div>
                  <div className="prospection-actions">
                    {enPreparation ? (
                      <button className="action-btn" onClick={() => setOnglet("messages")}>
                        Relance en préparation
                      </button>
                    ) : (
                      <button
                        className={`action-btn${due ? " primary" : ""}`}
                        onClick={() => preparerRelance(p)}
                        disabled={relanceEnCours !== null}
                      >
                        {relanceEnCours === p.id ? "Rédaction..." : "Préparer la relance"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <details className="reglages-bas" onToggle={(e) => e.currentTarget.open && setReglagesVus(true)}>
        <summary>Mes CV et coût Claude</summary>
        {reglagesVus && (
          <>
            <CvReference cvs={cvs} onChange={chargerCv} />
            <CoutClaude />
          </>
        )}
      </details>
    </div>
  );
}
