"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formaterDateFr } from "@/lib/prospection/dates";
import type { FicheEntretien } from "@/lib/prospection/fiche-entretien";
import { entretiensRecents, mailsAFaire, type Entretien, type LigneCourrierBrute, type MailAFaire } from "@/lib/prospection/mails-a-faire";
import ListeRepliable from "@/components/ListeRepliable";

// Deux blocs d'« Aujourd'hui » tirés du tri des mails de candidature : les invitations à un entretien (rangées dans
// « Entretiens », étoilées) et les mails qui demandent une action de ta part. Lecture seule sur la boîte mail : ce
// composant ne lit que la mémoire du tri, déjà en base.
export default function MailsAFaire({ onComptes }: { onComptes?: (comptes: { entretiens: number; aFaire: number }) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [lignes, setLignes] = useState<(LigneCourrierBrute & { id: string })[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  // Fiches d'entretien rédigées depuis l'ouverture de la page, et préparation en cours.
  const [fiches, setFiches] = useState<Record<string, FicheEntretien>>({});
  const [preparation, setPreparation] = useState<string | null>(null);
  const [charge, setCharge] = useState(false);
  // Dernier « Fait » ou « Terminé », pour pouvoir l'annuler.
  const [annulable, setAnnulable] = useState<{ ids: string[]; libelle: string } | null>(null);

  const charger = useCallback(async () => {
    const depuis = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const colonnes = "id, nature, expediteur, sujet, resume, date_mail, action_requise, action_texte, action_lien, action_faite_at";
    const lire = (liste: string) =>
      supabase
        .from("courrier_candidatures")
        .select(liste)
        .or("nature.eq.entretien,action_requise.eq.true")
        .gte("date_mail", depuis)
        .order("date_mail", { ascending: false })
        .limit(100);
    // La fiche d'entretien vient de la migration 0028 : sans elle, on relit sans cette colonne.
    let res = await lire(`${colonnes}, fiche_entretien`);
    if (res.error) res = await lire(colonnes);
    // Colonnes absentes (migration 0027 pas encore appliquée) : on n'affiche simplement rien.
    if (!res.error) setLignes((res.data ?? []) as unknown as (LigneCourrierBrute & { id: string })[]);
    setCharge(true);
  }, [supabase]);

  useEffect(() => {
    charger();
  }, [charger]);

  // Le message « Annuler » s'efface de lui-même.
  useEffect(() => {
    if (!annulable) return;
    const t = setTimeout(() => setAnnulable(null), 8000);
    return () => clearTimeout(t);
  }, [annulable]);

  const aFaire = mailsAFaire(lignes);
  const entretiens = entretiensRecents(lignes);
  const aVenir = entretiens.filter((e) => !e.passe);
  const passes = entretiens.filter((e) => e.passe);

  const nbAVenir = aVenir.length;
  const nbAFaire = aFaire.length;
  useEffect(() => {
    if (charge) onComptes?.({ entretiens: nbAVenir, aFaire: nbAFaire });
  }, [charge, nbAVenir, nbAFaire, onComptes]);

  // « Fait » et « Terminé » ne touchent pas à la boîte mail : la ligne disparaît seulement d'ici.
  async function marquer(ids: string[], date: string | null, libelle: string) {
    if (ids.length === 0) return;
    setErreur(null);
    const { error } = await supabase.from("courrier_candidatures").update({ action_faite_at: date }).in("id", ids);
    if (error) return setErreur(error.message);
    setAnnulable(date ? { ids, libelle } : null);
    await charger();
  }

  async function preparerEntretien(id: string | null) {
    if (!id) return;
    setErreur(null);
    setPreparation(id);
    try {
      const res = await fetch("/api/entretiens/preparer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      setFiches((f) => ({ ...f, [id]: data.fiche as FicheEntretien }));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur");
    } finally {
      setPreparation(null);
    }
  }

  const ligneEntretien = (e: Entretien) => (
    <div key={e.id ?? e.sujet} className={`prospection-ligne${e.passe ? "" : " due"}`}>
      <div className="prospection-titre">
        {e.expediteur} — {e.sujet}
      </div>
      <div className="prospection-meta">
        {[
          e.jourRdv ? `Rendez-vous le ${formaterDateFr(e.jourRdv)}` : e.date ? `Reçu le ${formaterDateFr(e.date.slice(0, 10))}` : "",
          e.ids.length > 1 ? `${e.ids.length} mails` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </div>
      <ResumeCourt texte={e.resume} />
      <FicheAffichee fiche={(e.id ? fiches[e.id] : undefined) ?? e.fiche} />
      <div className="prospection-actions" style={{ marginTop: 8 }}>
        {e.id && !e.passe && !(fiches[e.id] ?? e.fiche) && (
          <button type="button" className="action-btn" disabled={preparation !== null} onClick={() => preparerEntretien(e.id)}>
            {preparation === e.id ? "Préparation…" : "Préparer l'entretien"}
          </button>
        )}
        <button type="button" className="action-btn" onClick={() => marquer(e.ids, new Date().toISOString(), "Entretien retiré de la liste.")}>
          Terminé
        </button>
      </div>
    </div>
  );

  const ligneMail = (m: MailAFaire, i: number) => (
    <div key={m.id ?? i} className="prospection-ligne due">
      <div className="prospection-titre">
        {m.expediteur} — {m.action}
      </div>
      <div className="prospection-meta">
        {m.sujet}
        {m.date ? ` · reçu le ${formaterDateFr(m.date.slice(0, 10))}` : ""}
      </div>
      <div className="prospection-actions" style={{ marginTop: 8 }}>
        {m.lien && (
          <a href={m.lien} target="_blank" rel="noopener noreferrer" className="action-btn primary">
            Ouvrir le lien
          </a>
        )}
        <button type="button" className="action-btn" onClick={() => marquer(m.id ? [m.id] : [], new Date().toISOString(), "Mail marqué comme fait.")}>
          Fait
        </button>
      </div>
    </div>
  );

  return (
    <>
      {erreur && <p className="prospection-erreur">{erreur}</p>}
      <div role="status">
        {annulable && (
          <p className="prospection-info annulation">
            {annulable.libelle}{" "}
            <button type="button" className="prospection-link-btn" onClick={() => marquer(annulable.ids, null, "")}>
              Annuler
            </button>
          </p>
        )}
      </div>

      {aFaire.length > 0 && (
        <section id="a-faire" className="prospection-bloc">
          <h3>À faire dans mes mails ({aFaire.length})</h3>
          <ListeRepliable elements={aFaire} rendre={ligneMail} />
        </section>
      )}

      {entretiens.length > 0 && (
        <section id="entretiens" className="prospection-bloc">
          <h3>Entretiens ({aVenir.length})</h3>
          {aVenir.length === 0 && <p className="prospection-meta">Aucun rendez-vous à venir.</p>}
          <ListeRepliable elements={aVenir} rendre={ligneEntretien} />
          {passes.length > 0 && (
            <details className="passes">
              <summary>Passés ({passes.length})</summary>
              <div className="prospection-liste">{passes.map(ligneEntretien)}</div>
            </details>
          )}
        </section>
      )}
    </>
  );
}

// Résumé limité à deux lignes, avec « Lire la suite » quand il est long.
function ResumeCourt({ texte }: { texte: string }) {
  const [entier, setEntier] = useState(false);
  const long = texte.length > 130;
  return (
    <div className="resume">
      <div className={`prospection-meta${long && !entier ? " deux-lignes" : ""}`}>{texte}</div>
      {long && (
        <button type="button" className="prospection-link-btn" aria-expanded={entier} onClick={() => setEntier((v) => !v)}>
          {entier ? "Réduire" : "Lire la suite"}
        </button>
      )}
    </div>
  );
}

// Fiche de préparation d'un entretien : repliée par défaut pour ne pas allonger la page.
function FicheAffichee({ fiche }: { fiche: FicheEntretien | null | undefined }) {
  if (!fiche) return null;
  const liste = (titre: string, elements: string[]) =>
    elements.length > 0 && (
      <div style={{ marginTop: 6 }}>
        <strong>{titre}</strong>
        <ul style={{ margin: "2px 0 0 18px" }}>
          {elements.map((el) => (
            <li key={el}>{el}</li>
          ))}
        </ul>
      </div>
    );
  return (
    <details style={{ marginTop: 6 }}>
      <summary style={{ cursor: "pointer" }}>Ma fiche de préparation</summary>
      {fiche.resume && <p className="prospection-meta">{fiche.resume}</p>}
      {liste("Infos pratiques (d'après le mail)", fiche.infos_pratiques)}
      {liste("À vérifier", fiche.a_verifier)}
      {liste("Questions probables", fiche.questions_probables)}
      {liste("Mes points forts à mettre en avant", fiche.points_forts)}
      {liste("Questions à poser", fiche.questions_a_poser)}
    </details>
  );
}
