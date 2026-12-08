"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OffreAvecDetails } from "@/types/dashboard";
import {
  paletteScore,
  estAutomatique,
  libelleSource,
  domaine,
  libelleTypeContrat,
  estStageOuAlternance,
} from "@/lib/dashboard-utils";
import { descriptionLongue, nettoyerDescription } from "@/lib/description-offre";

interface Props {
  offre: OffreAvecDetails;
  chargement: "cv" | "lm" | "message" | "score" | null;
  avertissements: string[];
  erreur: string | null;
  onFermer: () => void;
  onGenererCv: () => void;
  onGenererLettre: () => void;
  onGenererMessage: () => void;
  onNoter: () => void;
  onMarquerEnvoyee: () => void;
  onSupprimer: () => void;
}

export default function OfferPanel({
  offre,
  chargement,
  avertissements,
  erreur,
  onFermer,
  onGenererCv,
  onGenererLettre,
  onGenererMessage,
  onNoter,
  onMarquerEnvoyee,
  onSupprimer,
}: Props) {
  const palette = offre.score ? paletteScore(offre.score.score) : null;
  // Dès qu'une candidature est partie (ou a eu une suite), on ne propose plus de la marquer.
  const traitee = Boolean(offre.candidature && offre.candidature.statut !== "a_traiter");
  const description = offre.description ? nettoyerDescription(offre.description) : null;
  const longue = description !== null && descriptionLongue(description);
  const [entiere, setEntiere] = useState(false);
  const cvPret = Boolean(offre.candidature?.cv_genere_url);
  const lettrePrete = Boolean(offre.candidature?.lm_generee_url);
  const [copie, setCopie] = useState(false);
  const dialogue = useRef<HTMLDialogElement>(null);
  const controle = useRef<HTMLDivElement>(null);

  // Fenêtre modale native : le clavier reste dans la fiche, la page derrière est inerte
  // et le focus revient à sa place à la fermeture (effet « layout » : la fenêtre est encore là).
  useLayoutEffect(() => {
    const d = dialogue.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  useEffect(() => {
    if (avertissements.length > 0) controle.current?.scrollIntoView({ block: "nearest" });
  }, [avertissements]);

  async function copierMessage() {
    if (!offre.candidature?.message_motivation) return;
    await navigator.clipboard.writeText(offre.candidature.message_motivation);
    setCopie(true);
    setTimeout(() => setCopie(false), 2000);
  }

  return (
    <dialog
      ref={dialogue}
      className="fiche"
      aria-labelledby="fiche-titre"
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      // Un clic sur le fond assombri vise la fenêtre elle-même ; son contenu la remplit entièrement.
      onClick={(e) => e.target === e.currentTarget && onFermer()}
    >
      <button type="button" className="close-btn" onClick={onFermer} aria-label="Fermer">
        ✕
      </button>
      <div className="fiche-corps">
          {offre.score && palette ? (
            <div className="panel-tag" style={{ background: palette.bg, color: palette.text }}>
              <b>{offre.score.score}%</b>
              <i>COMPATIBILITÉ</i>
            </div>
          ) : (
            <div style={{ marginBottom: 18, clear: "both" }}>
              <button className="btn btn-outline" onClick={onNoter} disabled={chargement === "score"}>
                {chargement === "score" ? "Notation en cours…" : "Noter cette offre"}
              </button>
            </div>
          )}

          <h2 id="fiche-titre">{offre.titre}</h2>
          <p className="p-company">
            {offre.entreprise ?? "Entreprise non précisée"} · {offre.localisation ?? "Localisation non précisée"} ·{" "}
            <span className="source">{libelleSource(offre.source)}</span>{" "}
            <span className={`source-type ${estAutomatique(offre.source) ? "auto" : ""}`}>
              {estAutomatique(offre.source) ? "Auto" : "Manuel"}
            </span>{" "}
            <span className={`contrat ${estStageOuAlternance(offre) ? "stage-alternance" : ""}`}>
              {libelleTypeContrat(offre)}
            </span>
          </p>

          <div className="panel-section">
            <h3>Description du poste</h3>
            <p className={`fiche-description${longue && !entiere ? " repliee" : ""}`}>
              {offre.description === undefined ? "Chargement…" : (description ?? "Aucune description disponible.")}
            </p>
            {longue && (
              <button type="button" className="btn-link" aria-expanded={entiere} onClick={() => setEntiere((v) => !v)}>
                {entiere ? "Réduire la description" : "Lire toute la description"}
              </button>
            )}
          </div>

          {offre.score && (
            <>
              <div className="panel-section">
                <h3>Points forts de ton profil</h3>
                {offre.score.points_forts.map((p, i) => (
                  <div key={i} className="list-item ok">
                    <span className="mark">✓</span>
                    {p}
                  </div>
                ))}
              </div>
              <div className="panel-section">
                <h3>Écarts à anticiper</h3>
                {offre.score.ecarts.length > 0 ? (
                  offre.score.ecarts.map((e, i) => (
                    <div key={i} className="list-item gap">
                      <span className="mark">−</span>
                      {e}
                    </div>
                  ))
                ) : (
                  <div className="list-item">
                    <span className="mark" />
                    Aucun écart majeur identifié.
                  </div>
                )}
              </div>
            </>
          )}

          {avertissements.length > 0 && (
            <div className="panel-section" ref={controle}>
              <h3>⚠ Contrôle qualité — à relire</h3>
              {avertissements.map((a, i) => (
                <div key={i} className="list-item gap">
                  <span className="mark">!</span>
                  {a}
                </div>
              ))}
            </div>
          )}

          <div className="panel-section">
            <h3>Documents</h3>
            {cvPret && (
              <div className="doc-row">
                <div>
                  <span className="doc-name">CV adapté</span>
                  <span className="doc-meta">Prêt</span>
                </div>
                <a className="doc-dl" href={`/api/documents/${offre.id}/cv`} target="_blank" rel="noopener noreferrer">
                  Télécharger
                </a>
              </div>
            )}
            {lettrePrete && (
              <div className="doc-row">
                <div>
                  <span className="doc-name">Lettre de motivation</span>
                  <span className="doc-meta">Prête</span>
                </div>
                <a className="doc-dl" href={`/api/documents/${offre.id}/lettre`} target="_blank" rel="noopener noreferrer">
                  Télécharger
                </a>
              </div>
            )}
            <div className="actions">
              {cvPret && (
                <button type="button" className="btn btn-outline" onClick={onGenererCv} disabled={chargement === "cv"}>
                  {chargement === "cv" ? "Génération…" : "Refaire le CV"}
                </button>
              )}
              <button type="button" className="btn btn-outline" onClick={onGenererLettre} disabled={chargement === "lm"}>
                {chargement === "lm" ? "Génération…" : lettrePrete ? "Refaire la lettre" : "Générer une lettre de motivation"}
              </button>
              <button type="button" className="btn btn-outline" onClick={onGenererMessage} disabled={chargement === "message"}>
                {chargement === "message"
                  ? "Génération…"
                  : offre.candidature?.message_motivation
                    ? "Régénérer le message court"
                    : "Générer un message de motivation court"}
              </button>
            </div>
          </div>

          {offre.candidature?.message_motivation && (
            <div className="panel-section">
              <h3>Message de motivation court</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{offre.candidature.message_motivation}</p>
              <p className="doc-meta" style={{ marginTop: 6 }}>
                {offre.candidature.message_motivation.length} / 1800 caractères
              </p>
              <button className="btn btn-outline" style={{ marginTop: 8 }} onClick={copierMessage}>
                {copie ? "Copié ✓" : "Copier le message"}
              </button>
            </div>
          )}

          <div className="panel-section">
            <button type="button" className="btn-link fiche-supprimer" onClick={onSupprimer}>
              Supprimer cette offre
            </button>
          </div>
      </div>

      <div className="fiche-actions">
        {erreur && (
          <p className="prospection-erreur" role="alert">
            {erreur}
          </p>
        )}
        {cvPret ? (
          <a className="btn btn-primary" href={`/api/documents/${offre.id}/cv`} target="_blank" rel="noopener noreferrer">
            Télécharger le CV
          </a>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onGenererCv} disabled={chargement === "cv"}>
            {chargement === "cv" ? "Génération…" : "Créer le CV"}
          </button>
        )}
        <a
          className="btn btn-outline"
          href={offre.lien_original}
          target="_blank"
          rel="noopener noreferrer"
          title={`${libelleSource(offre.source)} (${domaine(offre.lien_original)})`}
        >
          Annonce ↗
        </a>
        {traitee ? (
          <span className="already-sent">
            Enregistrée
            {offre.candidature?.date_envoi ? ` le ${new Date(offre.candidature.date_envoi).toLocaleDateString("fr-FR")}` : ""}
          </span>
        ) : (
          <button type="button" className="btn btn-outline" onClick={onMarquerEnvoyee}>
            J&apos;ai postulé
          </button>
        )}
      </div>
    </dialog>
  );
}
