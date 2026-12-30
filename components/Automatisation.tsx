"use client";

import { useCallback, useEffect, useState } from "react";

interface Reglages {
  relances_auto: boolean;
  recap_actif: boolean;
  purge_dossiers: boolean;
  vidage_corbeille: boolean;
  vidage_disponible: boolean;
  // Faux tant que la migration 0026 n'est pas appliquée : le réglage ne peut pas être lu.
  purge_disponible: boolean;
}

interface BilanNettoyage {
  apercu: boolean;
  lignes: { dossier: string; action: "corbeille" | "retirer"; expediteur: string; sujet: string; date: string | null }[];
  corbeille: number;
  retires: number;
  erreurs: string[];
}

interface LigneClassement {
  sens: "recu" | "envoye" | "recap";
  entreprise: string;
  detail: string;
  date: string | null;
}

interface ResultatClassement {
  apercu: boolean;
  dossier: string;
  nbRecus: number;
  nbRecaps?: number;
  nbEnvoyes: number;
  lignes: LigneClassement[];
  bilan: { dossierCree: boolean; copies: number; deplaces: number; ajoutes: number; introuvables: number; erreurs: string[] } | null;
}

interface LigneCourrier {
  expediteur: string;
  sujet: string;
  nature: "accuse_reception" | "refus" | "entretien" | "autre" | "non_lie";
  resume: string;
  date: string | null;
  prospection: boolean;
  action?: string | null;
}

interface ResultatCourrier {
  action: "analyser" | "ranger";
  lignes?: LigneCourrier[];
  restants?: number;
  aRanger?: { attente: number; refus: number; entretiens: number };
  ranges?: number;
  bilan?: { erreurs: string[] } | null;
}

const LIBELLE_NATURE_COURRIER: Record<LigneCourrier["nature"], string> = {
  accuse_reception: "Accusé de réception → En attente",
  refus: "Refus → Refus",
  entretien: "Invitation à un entretien → Entretiens (étoilé)",
  autre: "Autre (reste en boîte de réception)",
  non_lie: "Sans rapport (reste en boîte de réception)",
};

interface Apercu {
  nb_actions: number;
  nouvelles_reponses: number;
  recap: { sujet: string; texte: string } | null;
}

// Réglages du traitement du matin (relances préparées, récapitulatif par e-mail)
// et aperçu de ce qu'il dirait maintenant, sans rien rédiger ni envoyer.
export default function Automatisation() {
  const [reglages, setReglages] = useState<Reglages | null>(null);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Dossier « Prospection » : aperçu de la reprise de l'existant, puis classement.
  const [classement, setClassement] = useState<ResultatClassement | null>(null);
  const [classementEnCours, setClassementEnCours] = useState(false);
  const [erreurClassement, setErreurClassement] = useState<string | null>(null);
  // Tri des mails de candidature : lecture (analyser), puis rangement.
  const [courrier, setCourrier] = useState<ResultatCourrier | null>(null);
  const [courrierEnCours, setCourrierEnCours] = useState(false);
  const [erreurCourrier, setErreurCourrier] = useState<string | null>(null);
  const [lignesCourrier, setLignesCourrier] = useState<LigneCourrier[]>([]);

  const charger = useCallback(async () => {
    const res = await fetch("/api/quotas").catch(() => null);
    if (res?.ok) setReglages(((await res.json()) as { reglages: Reglages }).reglages);
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const [nettoyage, setNettoyage] = useState<BilanNettoyage | null>(null);
  const [nettoyageEnCours, setNettoyageEnCours] = useState(false);
  const [erreurNettoyage, setErreurNettoyage] = useState<string | null>(null);

  async function nettoyer(apercu: boolean) {
    setNettoyageEnCours(true);
    setErreurNettoyage(null);
    try {
      const res = await fetch("/api/prospection/nettoyage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apercu }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      setNettoyage(data as BilanNettoyage);
    } catch (e) {
      setErreurNettoyage(e instanceof Error ? e.message : "Erreur");
    } finally {
      setNettoyageEnCours(false);
    }
  }

  async function changer(cle: "relances_auto" | "recap_actif" | "purge_dossiers" | "vidage_corbeille", valeur: boolean) {
    setErreur(null);
    const avant = reglages;
    setReglages((r) => (r ? { ...r, [cle]: valeur } : r));
    const res = await fetch("/api/quotas", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [cle]: valeur }),
    });
    if (!res.ok) {
      setReglages(avant);
      setErreur((await res.json().catch(() => ({}))).error ?? "Erreur");
    }
  }

  async function voirApercu() {
    setEnCours(true);
    setErreur(null);
    try {
      const res = await fetch("/api/cron/quotidien", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulation: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      setApercu(data as Apercu);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur");
    } finally {
      setEnCours(false);
    }
  }

  async function classer(apercu: boolean) {
    setClassementEnCours(true);
    setErreurClassement(null);
    try {
      const res = await fetch("/api/prospection/classement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apercu }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      setClassement(data as ResultatClassement);
    } catch (e) {
      setErreurClassement(e instanceof Error ? e.message : "Erreur");
    } finally {
      setClassementEnCours(false);
    }
  }

  // Retri des mails d'avant le 3 novembre 2026 : ils sont rangés mais jamais nettoyés.
  const [courrierAnciens, setCourrierAnciens] = useState(false);

  async function trierCourrier(action: "analyser" | "ranger") {
    setCourrierEnCours(true);
    setErreurCourrier(null);
    try {
      const res = await fetch("/api/prospection/courrier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, anciens: courrierAnciens }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      const r = data as ResultatCourrier;
      if (action === "analyser") setLignesCourrier((avant) => [...(r.lignes ?? []), ...avant]);
      setCourrier((avant) => (action === "ranger" && avant ? { ...avant, ...r, lignes: avant.lignes } : r));
    } catch (e) {
      setErreurCourrier(e instanceof Error ? e.message : "Erreur");
    } finally {
      setCourrierEnCours(false);
    }
  }

  if (!reglages) return null;

  return (
    <div className="prospection-bloc" style={{ marginTop: 18 }}>
      <h3>Automatisation du matin</h3>
      <p className="prospection-meta" style={{ marginBottom: 8 }}>
        Chaque matin, le site prépare les brouillons des relances dues (3 au maximum), compte tes nouvelles réponses et
        t&apos;écrit un récapitulatif, à toi seul. Aucun message ne part vers une entreprise sans ta validation.
      </p>
      <label className="prospection-meta" style={{ display: "block" }}>
        <input type="checkbox" checked={reglages.relances_auto} onChange={(e) => changer("relances_auto", e.target.checked)} />{" "}
        Préparer les relances dues (utilise Claude, environ 2 centimes chacune)
      </label>
      <label className="prospection-meta" style={{ display: "block" }}>
        <input type="checkbox" checked={reglages.recap_actif} onChange={(e) => changer("recap_actif", e.target.checked)} />{" "}
        M&apos;envoyer le récapitulatif par e-mail (seulement s&apos;il y a quelque chose à faire)
      </label>
      <button className="action-btn" style={{ marginTop: 10 }} onClick={voirApercu} disabled={enCours}>
        {enCours ? "Calcul…" : "Voir l'aperçu du récapitulatif"}
      </button>
      {erreur && <p className="prospection-erreur" style={{ marginTop: 8 }}>{erreur}</p>}
      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
        <h3 style={{ marginBottom: 6 }}>Dossier « Prospection 🥶 » dans ta boîte mail</h3>
        <p className="prospection-meta" style={{ marginBottom: 8 }}>
          Chaque message que le site envoie y est copié (il reste aussi dans « Envoyés »), et les réponses des entreprises ainsi que le
          récapitulatif du matin y sont déplacés hors de ta boîte de réception, toutes les dix minutes environ. Seuls les messages rattachés à une candidature sont touchés ; rien
          n&apos;est supprimé. Ici : reprendre ce qui existe déjà.
        </p>
        <div className="prospection-actions">
          <button className="action-btn" onClick={() => classer(true)} disabled={classementEnCours}>
            {classementEnCours && !classement ? "Lecture de la boîte…" : "Voir ce qui serait classé"}
          </button>
          {classement?.apercu && (classement.nbRecus > 0 || (classement.nbRecaps ?? 0) > 0 || classement.nbEnvoyes > 0) && (
            <button className="action-btn primary" onClick={() => classer(false)} disabled={classementEnCours}>
              {classementEnCours ? "Classement…" : `Classer maintenant (${classement.nbEnvoyes} envoyé(s), ${classement.nbRecus} réponse(s), ${classement.nbRecaps ?? 0} récapitulatif(s))`}
            </button>
          )}
        </div>
        {erreurClassement && <p className="prospection-erreur" style={{ marginTop: 8 }}>{erreurClassement}</p>}
        {classement && (
          <div style={{ marginTop: 10 }}>
            {classement.apercu ? (
              <p className="prospection-meta">
                À classer : {classement.nbEnvoyes} message(s) envoyé(s) à copier, {classement.nbRecus} réponse(s) et {classement.nbRecaps ?? 0}{" "}
                récapitulatif(s) du matin à déplacer hors de la boîte de réception.
              </p>
            ) : (
              <p className="prospection-info">
                {classement.bilan
                  ? `Fait : ${classement.bilan.copies} envoyé(s) copié(s), ${classement.bilan.deplaces} réponse(s) déplacée(s)${
                      classement.bilan.ajoutes ? `, ${classement.bilan.ajoutes} archivée(s) ajoutée(s)` : ""
                    }${classement.bilan.dossierCree ? `. Dossier « ${classement.dossier} » créé.` : "."}${
                      classement.bilan.introuvables ? ` ${classement.bilan.introuvables} introuvable(s).` : ""
                    }`
                  : "Rien à classer."}
              </p>
            )}
            {classement.bilan && classement.bilan.erreurs.length > 0 && (
              <p className="prospection-erreur">Erreurs : {[...new Set(classement.bilan.erreurs)].slice(0, 3).join(" ; ")}</p>
            )}
            {classement.apercu && classement.lignes.length > 0 && (
              <ul style={{ margin: "6px 0 0 18px" }}>
                {classement.lignes
                  .filter((l) => l.sens === "recu")
                  .slice(0, 12)
                  .map((l, i) => (
                    <li key={i} className="prospection-meta">
                      Réponse · {l.entreprise} — {l.detail}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
        <h3 style={{ marginBottom: 6 }}>Mails de candidature : « En attente réponse » et « Refus »</h3>
        <p className="prospection-meta" style={{ marginBottom: 8 }}>
          Le site lit les mails de candidature reçus à partir du 3 novembre 2026 (les plus anciens seulement si tu coches la case ci-dessous), jusqu&apos;à 25 par clic, environ 0,5 centime chacun. Un accusé de
          réception va dans « En attente réponse », un refus va dans « Refus » ; une invitation à un entretien va dans « Entretiens », avec une étoile. Un mail qui te demande
          quelque chose (finaliser une candidature, envoyer un document) reste en boîte de réception et apparaît dans « À faire dans mes mails ». Tu vois d&apos;abord ce qui a été lu, puis tu choisis de ranger. Rien n&apos;est supprimé.
        </p>
        <label className="prospection-meta" style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 8 }}>
          <input type="checkbox" checked={courrierAnciens} onChange={(e) => setCourrierAnciens(e.target.checked)} disabled={courrierEnCours} />
          Lire aussi les mails d&apos;avant le 3 novembre : ils sont rangés de la même façon et restent dans leurs dossiers (jamais mis à la corbeille).
        </label>
        <div className="prospection-actions">
          <button className="action-btn" onClick={() => trierCourrier("analyser")} disabled={courrierEnCours}>
            {courrierEnCours ? "Lecture en cours…" : courrier ? "Lire la suite" : "Lire mes mails de candidature"}
          </button>
          {courrier?.aRanger && courrier.aRanger.attente + courrier.aRanger.refus + courrier.aRanger.entretiens > 0 && (
            <button className="action-btn primary" onClick={() => trierCourrier("ranger")} disabled={courrierEnCours}>
              Ranger ({courrier.aRanger.attente} en attente, {courrier.aRanger.refus} refus, {courrier.aRanger.entretiens} entretien(s))
            </button>
          )}
        </div>
        {erreurCourrier && <p className="prospection-erreur" style={{ marginTop: 8 }}>{erreurCourrier}</p>}
        {courrier?.action === "ranger" && (
          <p className="prospection-info" style={{ marginTop: 8 }}>
            {courrier.ranges ?? 0} mail(s) rangé(s).
            {courrier.bilan && courrier.bilan.erreurs.length > 0 ? ` Erreurs : ${[...new Set(courrier.bilan.erreurs)].slice(0, 2).join(" ; ")}` : ""}
          </p>
        )}
        {courrier && typeof courrier.restants === "number" && courrier.restants > 0 && (
          <p className="prospection-meta" style={{ marginTop: 8 }}>Il en reste à lire : clique sur « Lire la suite ».</p>
        )}
        {lignesCourrier.length > 0 && (
          <ul style={{ margin: "8px 0 0 18px" }}>
            {lignesCourrier.slice(0, 40).map((l, i) => (
              <li key={i} className="prospection-meta">
                <b>{l.expediteur}</b> — {l.sujet.slice(0, 60)} · {LIBELLE_NATURE_COURRIER[l.nature]}
                {l.prospection ? " · réponse à ta prospection" : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
        <h3 style={{ marginBottom: 6 }}>Nettoyage des dossiers « Refus », « En attente réponse », « Alertes emploi », « Lettres d&apos;information » et « Mails temporaires »</h3>
        <p className="prospection-meta" style={{ marginBottom: 8 }}>
          Un mail reçu il y a plus de 30 jours (2 jours pour « Mails temporaires » : mots de passe et codes) est mis à la corbeille de ta boîte mail, une fois par jour : tu peux l&apos;y récupérer (sa durée
          dans la corbeille est réglée par la case ci-dessous). Un mail aussi rangé dans
          « Prospection » est seulement retiré du dossier et reste dans « Prospection ». Le délai part de la date de réception du mail. Les mails reçus avant
          le 3 novembre 2026 restent toujours dans « Refus » et « En attente réponse ».
        </p>
        <label className="prospection-meta" style={{ display: "block" }}>
          <input
            type="checkbox"
            checked={reglages.purge_dossiers}
            disabled={!reglages.purge_disponible}
            onChange={(e) => changer("purge_dossiers", e.target.checked)}
          />{" "}
          Nettoyer ces dossiers automatiquement chaque matin
          {!reglages.purge_disponible && " (indisponible : migration 0026 à appliquer dans Supabase)"}
        </label>
        <label className="prospection-meta" style={{ display: "block", marginTop: 6 }}>
          <input
            type="checkbox"
            checked={reglages.vidage_corbeille}
            disabled={!reglages.vidage_disponible}
            onChange={(e) => changer("vidage_corbeille", e.target.checked)}
          />{" "}
          Supprimer définitivement ce qui est dans la corbeille depuis 7 jours (sauf mails étoilés, « Entretiens » et « Prospection »)
          {!reglages.vidage_disponible && " (indisponible : migration 0031 à appliquer dans Supabase)"}
        </label>
        <div className="prospection-actions" style={{ marginTop: 8 }}>
          <button className="action-btn" onClick={() => nettoyer(true)} disabled={nettoyageEnCours}>
            {nettoyageEnCours && !nettoyage ? "Lecture…" : "Voir ce qui serait nettoyé"}
          </button>
          {nettoyage?.apercu && nettoyage.lignes.length > 0 && (
            <button className="action-btn danger" onClick={() => nettoyer(false)} disabled={nettoyageEnCours}>
              {nettoyageEnCours ? "Nettoyage…" : `Nettoyer maintenant (${nettoyage.lignes.length})`}
            </button>
          )}
        </div>
        {erreurNettoyage && <p className="prospection-erreur" style={{ marginTop: 8 }}>{erreurNettoyage}</p>}
        {nettoyage && (
          <div style={{ marginTop: 8 }}>
            {nettoyage.apercu ? (
              <p className="prospection-meta">
                {nettoyage.lignes.length === 0 ? "Rien à nettoyer : aucun mail n'a dépassé sa durée de conservation dans ces dossiers." : `${nettoyage.lignes.length} mail(s) ont dépassé leur durée de conservation :`}
              </p>
            ) : (
              <p className="prospection-info">
                {nettoyage.corbeille} mis à la corbeille, {nettoyage.retires} retiré(s) du dossier.
              </p>
            )}
            {nettoyage.erreurs.length > 0 && <p className="prospection-erreur">Erreurs : {[...new Set(nettoyage.erreurs)].slice(0, 2).join(" ; ")}</p>}
            {nettoyage.apercu && nettoyage.lignes.length > 0 && (
              <ul style={{ margin: "6px 0 0 18px" }}>
                {nettoyage.lignes.slice(0, 20).map((l, i) => (
                  <li key={i} className="prospection-meta">
                    {l.dossier} · {l.date} · {l.expediteur} — {l.sujet.slice(0, 50)} · {l.action === "corbeille" ? "corbeille" : "retiré du dossier"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {apercu && (
        <div style={{ marginTop: 10 }}>
          {apercu.recap ? (
            <>
              <p className="prospection-meta">
                <b>{apercu.recap.sujet}</b>
              </p>
              <pre className="prospection-citation" style={{ whiteSpace: "pre-wrap" }}>{apercu.recap.texte}</pre>
            </>
          ) : (
            <p className="prospection-meta">Rien à signaler pour l&apos;instant : aucun e-mail ne serait envoyé.</p>
          )}
        </div>
      )}
    </div>
  );
}
