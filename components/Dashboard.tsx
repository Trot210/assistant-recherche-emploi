"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { OffreAvecDetails } from "@/types/dashboard";
import type { Candidature } from "@/types/candidature";
import {
  libelleSource,
  calculerPagesAffichees,
  type CategorieContrat,
  type CandidatureStatut,
} from "@/lib/dashboard-utils";
import OfferCard from "./OfferCard";
import OfferPanel from "./OfferPanel";
import CandidatureTrackerModal from "./CandidatureTrackerModal";
import AddOfferModal from "./AddOfferModal";
import InsightsModal from "./InsightsModal";
import NouvellesOffres from "./NouvellesOffres";
import Navigation from "./Navigation";
import { lireFiltresSauvegardes, sauvegarderFiltres } from "@/lib/filtres-storage";
import { ciblageActif, depuisJours, JOURS_OFFRES_RECENTES, motifsSql, nbFiltresActifs } from "@/lib/offres-ciblees";

type ActionEnCours = { offreId: string; type: "cv" | "lm" | "message" | "score" } | null;
type Tri = "score-desc" | "score-asc" | "date-desc";
type FiltreLocalisation = "Toutes" | "Paris" | "IDF";
type FiltreNotation = "Toutes" | "Notees" | "NonNotees";
type FiltreStatut = "Toutes" | "Envoyees";

interface StatsDashboard {
  total: number;
  fortes: number;
  moyenne: number;
  documentsPrets: number;
  nonNotees: number;
  envoyees: number;
  sources: string[];
}

const STATS_VIDES: StatsDashboard = {
  total: 0,
  fortes: 0,
  moyenne: 0,
  documentsPrets: 0,
  nonNotees: 0,
  envoyees: 0,
  sources: [],
};

const TAILLE_PAGE = 24;
const DEBOUNCE_RECHERCHE_MS = 300;

// Le filtrage/tri/pagination de la liste principale se fait désormais côté
// base (RPC offres_filtrees, voir supabase/migrations/0011) plutôt qu'en
// mémoire sur la totalité du catalogue — celui-ci a dépassé les 1000 lignes
// que PostgREST charge par défaut et continue de grossir. Seule la fiche
// détail d'une offre (jamais plus d'une à la fois) et le suivi des
// candidatures (borné au nombre de candidatures suivies, pas au catalogue)
// utilisent encore une requête directe avec jointure embarquée.
export default function Dashboard() {
  const supabase = useMemo(() => createClient(), []);

  const [rechercheInput, setRechercheInput] = useState("");
  const [recherche, setRecherche] = useState("");
  const [source, setSource] = useState("Toutes");
  const [contrat, setContrat] = useState<CategorieContrat | "Toutes">("Toutes");
  const [tri, setTri] = useState<Tri>("score-desc");
  const [localisationFiltre, setLocalisationFiltre] = useState<FiltreLocalisation>("Toutes");
  const [notationFiltre, setNotationFiltre] = useState<FiltreNotation>("Toutes");
  const [statutFiltre, setStatutFiltre] = useState<FiltreStatut>("Toutes");
  const [portee, setPortee] = useState<"ciblees" | "business" | "toutes">("ciblees");
  // La fonction SQL de la vue ciblée (migration 0029) n'est peut-être pas encore installée.
  const [ciblageIndisponible, setCiblageIndisponible] = useState(false);
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  // Les filtres mémorisés ne sont lus qu'après le montage (localStorage
  // n'existe pas côté serveur : les lire dans l'état initial créerait un
  // écart d'hydratation). Tant que ce n'est pas fait, on ne charge ni ne
  // sauvegarde rien, pour ne pas écraser les valeurs mémorisées par les
  // défauts du premier rendu.
  const [filtresPrets, setFiltresPrets] = useState(false);
  const [page, setPage] = useState(1);
  const gridRef = useRef<HTMLDivElement>(null);
  const premierRenduPage = useRef(true);
  const ignorerScrollPage = useRef(false);

  const [offresPage, setOffresPage] = useState<OffreAvecDetails[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [chargementListe, setChargementListe] = useState(true);
  const [stats, setStats] = useState<StatsDashboard>(STATS_VIDES);

  const [offreSelectionneeId, setOffreSelectionneeId] = useState<string | null>(null);
  const [offreDetail, setOffreDetail] = useState<OffreAvecDetails | null>(null);
  const [modalAjoutOuvert, setModalAjoutOuvert] = useState(false);
  const [suiviOuvert, setSuiviOuvert] = useState(false);
  const [insightsOuvert, setInsightsOuvert] = useState(false);
  const [candidaturesSuivies, setCandidaturesSuivies] = useState<OffreAvecDetails[]>([]);
  const [actionEnCours, setActionEnCours] = useState<ActionEnCours>(null);
  const [syncEnCours, setSyncEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [avertissements, setAvertissements] = useState<string[]>([]);

  // Lien direct vers une offre (?offre=<id>), par exemple depuis le conseil sur une réponse.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("offre");
    if (id && /^[0-9a-f-]{36}$/i.test(id)) setOffreSelectionneeId(id);
  }, []);

  // Débounce de la recherche texte : évite une requête à chaque frappe.
  useEffect(() => {
    const t = setTimeout(() => setRecherche(rechercheInput), DEBOUNCE_RECHERCHE_MS);
    return () => clearTimeout(t);
  }, [rechercheInput]);

  // Retour en page 1 dès qu'un filtre ou la recherche (débouncée) change —
  // sinon on peut se retrouver sur une page vide après avoir réduit les
  // résultats.
  useEffect(() => {
    setPage(1);
  }, [recherche, source, contrat, tri, localisationFiltre, notationFiltre, statutFiltre, portee]);

  useEffect(() => {
    const f = lireFiltresSauvegardes(window.localStorage);
    setSource(f.source);
    setContrat(f.contrat as CategorieContrat | "Toutes");
    setTri(f.tri as Tri);
    setLocalisationFiltre(f.localisation as FiltreLocalisation);
    setNotationFiltre(f.notation as FiltreNotation);
    setStatutFiltre(f.statut as FiltreStatut);
    setPortee(f.portee as "ciblees" | "business" | "toutes");
    setFiltresPrets(true);
  }, []);

  useEffect(() => {
    if (!filtresPrets) return;
    sauvegarderFiltres(window.localStorage, {
      source,
      contrat,
      tri,
      localisation: localisationFiltre,
      notation: notationFiltre,
      statut: statutFiltre,
      portee,
    });
  }, [filtresPrets, source, contrat, tri, localisationFiltre, notationFiltre, statutFiltre, portee]);

  const chargerPage = useCallback(async () => {
    setChargementListe(true);
    const parametres = {
      p_recherche: recherche,
      p_source: source,
      p_contrat: contrat,
      p_localisation: localisationFiltre,
      p_notation: notationFiltre,
      p_statut: statutFiltre,
      p_tri: tri,
      p_page: page,
      p_taille_page: TAILLE_PAGE,
    };
    let reponse = null;
    if (ciblageActif(portee, recherche, statutFiltre)) {
      const { inclure, exclure } = motifsSql(portee);
      const ciblee = await supabase.rpc("offres_filtrees_v2", {
        ...parametres,
        p_inclure: inclure,
        p_exclure: exclure,
        p_depuis: depuisJours(JOURS_OFFRES_RECENTES),
      });
      setCiblageIndisponible(Boolean(ciblee.error));
      if (!ciblee.error) reponse = ciblee;
    }
    const { data, error } = reponse ?? (await supabase.rpc("offres_filtrees", parametres));
    if (error) {
      setErreur(error.message);
      setChargementListe(false);
      return;
    }
    const lignes = data ?? [];
    const total = lignes[0]?.total_count ?? 0;
    // Filtres réduits/offre supprimée pendant qu'on était sur une page qui
    // n'existe plus : on se raccroche à la dernière page valide plutôt que
    // d'afficher une liste vide.
    const nbPages = Math.max(1, Math.ceil(total / TAILLE_PAGE));
    if (lignes.length === 0 && total > 0 && page > nbPages) {
      setPage(nbPages);
      return;
    }
    setTotalCount(total);
    setOffresPage(
      lignes.map((l) => ({
        id: l.id,
        user_id: "",
        titre: l.titre,
        entreprise: l.entreprise,
        source: l.source,
        source_id: l.source_id,
        lien_original: l.lien_original,
        localisation: l.localisation,
        date_publication: l.date_publication,
        created_at: l.created_at,
        type_contrat: l.type_contrat,
        type_contrat_libelle: l.type_contrat_libelle,
        alternance: l.alternance,
        stage: l.stage,
        description: undefined,
        score:
          l.score == null
            ? null
            : {
                id: l.id,
                user_id: "",
                offre_id: l.id,
                score: l.score,
                points_forts: l.points_forts ?? [],
                ecarts: l.ecarts ?? [],
                calculated_at: l.created_at,
              },
        candidature:
          l.candidature_statut == null
            ? null
            : {
                id: l.id,
                user_id: "",
                offre_id: l.id,
                date_envoi: l.candidature_date_envoi,
                statut: l.candidature_statut as CandidatureStatut,
                cv_genere_url: l.candidature_cv_genere_url,
                lm_generee_url: l.candidature_lm_generee_url,
                message_motivation: l.candidature_message_motivation,
                notes: null,
                created_at: l.created_at,
                updated_at: l.created_at,
              },
      })),
    );
    setChargementListe(false);
  }, [supabase, recherche, source, contrat, localisationFiltre, notationFiltre, statutFiltre, tri, page, portee]);

  const chargerStats = useCallback(async () => {
    const { data, error } = await supabase.rpc("offres_stats");
    if (error || !data || data.length === 0) return;
    const s = data[0];
    setStats({
      total: s.total,
      fortes: s.fortes,
      moyenne: s.moyenne,
      documentsPrets: s.documents_prets,
      nonNotees: s.non_notees,
      envoyees: s.envoyees,
      sources: s.sources ?? [],
    });
  }, [supabase]);

  const chargerDetailOffre = useCallback(
    async (id: string) => {
      const { data, error } = await supabase
        .from("offres")
        .select("*, score:scores(*), candidature:candidatures(*)")
        .eq("id", id)
        .maybeSingle();
      if (error || !data) {
        setOffreDetail(null);
        return;
      }
      setOffreDetail(data as unknown as OffreAvecDetails);
    },
    [supabase],
  );

  useEffect(() => {
    if (filtresPrets) chargerPage();
  }, [filtresPrets, chargerPage]);

  // Une source mémorisée qui n'existe plus en base ne correspondrait à aucun
  // bouton : on revient à "Toutes" plutôt que d'afficher une liste vide
  // inexplicable.
  useEffect(() => {
    if (source !== "Toutes" && stats.sources.length > 0 && !stats.sources.includes(source)) {
      setSource("Toutes");
    }
  }, [source, stats.sources]);

  useEffect(() => {
    chargerStats();
  }, [chargerStats]);

  useEffect(() => {
    if (!offreSelectionneeId) {
      setOffreDetail(null);
      return;
    }
    chargerDetailOffre(offreSelectionneeId);
  }, [offreSelectionneeId, chargerDetailOffre]);

  const chargerCandidaturesSuivies = useCallback(async () => {
    const { data, error } = await supabase
      .from("offres")
      .select("*, candidatures!inner(*)")
      .neq("candidatures.statut", "a_traiter")
      .order("date_publication", { ascending: false });
    if (error || !data) {
      setCandidaturesSuivies([]);
      return;
    }
    setCandidaturesSuivies(
      data.map((row) => {
        const { candidatures, ...offre } = row as unknown as Record<string, unknown> & {
          candidatures: Candidature;
        };
        return { ...offre, score: null, candidature: candidatures } as OffreAvecDetails;
      }),
    );
  }, [supabase]);

  useEffect(() => {
    if (suiviOuvert) chargerCandidaturesSuivies();
  }, [suiviOuvert, chargerCandidaturesSuivies]);

  async function rafraichirTout() {
    await Promise.all([chargerPage(), chargerStats()]);
    if (offreSelectionneeId) await chargerDetailOffre(offreSelectionneeId);
    if (suiviOuvert) await chargerCandidaturesSuivies();
  }

  const vueCiblee = ciblageActif(portee, recherche, statutFiltre) && !ciblageIndisponible;
  const filtresActifs = nbFiltresActifs({ source, contrat, tri, localisation: localisationFiltre, notation: notationFiltre, statut: statutFiltre, portee });

  const sourcesDisponibles = useMemo(() => ["Toutes", ...stats.sources], [stats.sources]);

  const nbPages = Math.max(1, Math.ceil(totalCount / TAILLE_PAGE));

  // Scroll déclenché après coup (useEffect, pas dans le handler de clic) :
  // le handler ne fait que changer `page`, et c'est seulement une fois que
  // React a fini de réconcilier le DOM avec les nouvelles cartes que le
  // scroll se déclenche. Lancer scrollIntoView AVANT ce commit — comme le
  // faisait la première version, directement dans le handler — mesure la
  // position de la grille sur l'ancien layout : la mise à jour du contenu
  // qui suit immédiatement (surtout quand le nombre de lignes change d'une
  // page à l'autre) peut interrompre ou fausser l'animation en cours, d'où
  // le comportement "ça ne le fait pas à chaque fois".
  useEffect(() => {
    if (premierRenduPage.current) {
      premierRenduPage.current = false;
      return;
    }
    if (ignorerScrollPage.current) {
      ignorerScrollPage.current = false;
      return;
    }
    gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [page]);

  // Retour au point de départ : filtres, recherche, tri et page par défaut,
  // puis haut de page. Si on change de page à cette occasion, le scroll vers
  // la grille (déclenché par le changement de `page`) est ignoré pour ne pas
  // concurrencer le retour tout en haut.
  function reinitialiserAccueil() {
    if (page !== 1) ignorerScrollPage.current = true;
    setRechercheInput("");
    setRecherche("");
    setSource("Toutes");
    setContrat("Toutes");
    setTri("score-desc");
    setLocalisationFiltre("Toutes");
    setNotationFiltre("Toutes");
    setStatutFiltre("Toutes");
    setPortee("ciblees");
    setFiltresOuverts(false);
    setPage(1);
    setOffreSelectionneeId(null);
    setAvertissements([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function appelerApi(url: string, body: unknown) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue");
    return data;
  }

  async function genererCv(offreId: string) {
    setErreur(null);
    setAvertissements([]);
    setActionEnCours({ offreId, type: "cv" });
    try {
      const data = await appelerApi("/api/documents/cv", { offre_id: offreId });
      setAvertissements(data.avertissements ?? []);
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la génération du CV");
    } finally {
      setActionEnCours(null);
    }
  }

  async function genererLettre(offreId: string) {
    setErreur(null);
    setAvertissements([]);
    setActionEnCours({ offreId, type: "lm" });
    try {
      const data = await appelerApi("/api/documents/lettre", { offre_id: offreId });
      setAvertissements(data.avertissements ?? []);
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la génération de la lettre");
    } finally {
      setActionEnCours(null);
    }
  }

  async function genererMessage(offreId: string) {
    setErreur(null);
    setAvertissements([]);
    setActionEnCours({ offreId, type: "message" });
    try {
      const data = await appelerApi("/api/documents/message", { offre_id: offreId });
      setAvertissements(data.avertissements ?? []);
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la génération du message");
    } finally {
      setActionEnCours(null);
    }
  }

  async function noterOffre(offreId: string) {
    setErreur(null);
    setActionEnCours({ offreId, type: "score" });
    try {
      await appelerApi("/api/scoring", { offre_id: offreId });
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors du scoring");
    } finally {
      setActionEnCours(null);
    }
  }

  async function marquerStatut(offreId: string, statut: CandidatureStatut) {
    setErreur(null);
    try {
      const res = await fetch("/api/candidatures", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offre_id: offreId, statut }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la mise à jour");
    }
  }

  async function supprimerOffre(offreId: string) {
    if (!window.confirm("Supprimer cette offre ? Cette action est irréversible.")) return;
    setErreur(null);
    try {
      const res = await fetch(`/api/offres/${offreId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Erreur lors de la suppression");
      setOffreSelectionneeId(null);
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la suppression");
    }
  }

  async function synchroniser() {
    setErreur(null);
    setSyncEnCours(true);
    try {
      await appelerApi("/api/offres/sync", {});
      await rafraichirTout();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la synchronisation");
    } finally {
      setSyncEnCours(false);
    }
  }

  return (
    <div className="wrap app">
      <Navigation sousTitre="Offres" onMarque={reinitialiserAccueil} />

      <div className="outils">
        <button type="button" className="action-btn primary" onClick={synchroniser} disabled={syncEnCours}>
          {syncEnCours ? "Synchronisation…" : "Synchroniser"}
        </button>
        <button type="button" className="action-btn" onClick={() => setModalAjoutOuvert(true)}>
          + Ajouter une offre
        </button>
        <button type="button" className="action-btn" onClick={() => setSuiviOuvert(true)}>
          Suivi des candidatures
        </button>
        <button type="button" className="action-btn" onClick={() => setInsightsOuvert(true)}>
          Insights
        </button>
      </div>

      {erreur && (
        <p className="error-text" style={{ marginTop: 12 }}>
          {erreur}
        </p>
      )}

      <NouvellesOffres onOuvrirOffre={(offreId) => setOffreSelectionneeId(offreId)} />

      <div className="portee" role="group" aria-label="Offres affichées">
        <button type="button" aria-pressed={portee === "ciblees"} onClick={() => setPortee("ciblees")}>
          Mes postes ciblés
        </button>
        <button type="button" aria-pressed={portee === "business"} onClick={() => setPortee("business")}>
          Business et tech
        </button>
        <button type="button" aria-pressed={portee === "toutes"} onClick={() => setPortee("toutes")}>
          Toutes les offres
        </button>
      </div>

      <div className="controls">
        <input
          className="search"
          type="search"
          aria-label="Rechercher un poste ou une entreprise"
          placeholder="Rechercher un poste ou une entreprise…"
          value={rechercheInput}
          onChange={(e) => setRechercheInput(e.target.value)}
        />
        <button type="button" className="action-btn filtres-bascule" aria-expanded={filtresOuverts} onClick={() => setFiltresOuverts((o) => !o)}>
          {filtresOuverts ? "Masquer les filtres" : `Filtres${filtresActifs ? ` (${filtresActifs})` : ""}`}
        </button>
        <div className={`filtres${filtresOuverts ? " ouverts" : ""}`}>
          <select aria-label="Trier les offres" value={tri} onChange={(e) => setTri(e.target.value as Tri)}>
            <option value="score-desc">Trier : score décroissant</option>
            <option value="score-asc">Trier : score croissant</option>
            <option value="date-desc">Trier : plus récentes</option>
          </select>
          <select aria-label="Localisation" value={localisationFiltre} onChange={(e) => setLocalisationFiltre(e.target.value as FiltreLocalisation)}>
            <option value="Toutes">Localisation : toutes (IDF)</option>
            <option value="Paris">Paris intra-muros</option>
            <option value="IDF">IDF hors Paris</option>
          </select>
          <div className="filter-group">
            <span className="filter-group-label">Source</span>
            <div className="chip-row">
              {sourcesDisponibles.map((s) => (
                <button key={s} type="button" aria-pressed={source === s} className={`chip ${source === s ? "active" : ""}`} onClick={() => setSource(s)}>
                  {s === "Toutes" ? "Toutes" : libelleSource(s)}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-group">
            <span className="filter-group-label">Contrat</span>
            <div className="chip-row">
              {(["Toutes", "CDI", "CDD", "Alternance", "Stage", "Autre"] as const).map((c) => (
                <button key={c} type="button" aria-pressed={contrat === c} className={`chip ${contrat === c ? "active" : ""}`} onClick={() => setContrat(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-group">
            <span className="filter-group-label">Candidature</span>
            <div className="chip-row">
              {(
                [
                  { valeur: "Toutes", libelle: "À traiter" },
                  { valeur: "Envoyees", libelle: `Envoyées (${stats.envoyees})` },
                ] as const
              ).map(({ valeur, libelle }) => (
                <button
                  key={valeur}
                  type="button"
                  aria-pressed={statutFiltre === valeur}
                  className={`chip ${statutFiltre === valeur ? "active" : ""}`}
                  onClick={() => setStatutFiltre(valeur)}
                >
                  {libelle}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-group">
            <span className="filter-group-label">Notation</span>
            <div className="chip-row">
              {(
                [
                  { valeur: "Toutes", libelle: "Toutes" },
                  { valeur: "Notees", libelle: "Notées" },
                  { valeur: "NonNotees", libelle: "Non notées" },
                ] as const
              ).map(({ valeur, libelle }) => (
                <button
                  key={valeur}
                  type="button"
                  aria-pressed={notationFiltre === valeur}
                  className={`chip ${notationFiltre === valeur ? "active" : ""}`}
                  onClick={() => setNotationFiltre(valeur)}
                >
                  {libelle}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <p className="resume-liste" role="status">
        {chargementListe ? (
          "Chargement…"
        ) : (
          <>
            <b>{totalCount.toLocaleString("fr-FR")}</b> offre{totalCount > 1 ? "s" : ""}
            {vueCiblee ? ` ${portee === "business" ? "business et tech" : `ciblée${totalCount > 1 ? "s" : ""}`} publiée${totalCount > 1 ? "s" : ""} ces ${JOURS_OFFRES_RECENTES} derniers jours` : ""}
          </>
        )}
      </p>
      {ciblageIndisponible && portee !== "toutes" && (
        <p className="prospection-alerte">
          Cette vue n&apos;est pas encore installée dans la base (fichier 0029_offres_ciblees.sql à coller dans Supabase) : toutes les offres sont affichées.
        </p>
      )}

      {!chargementListe && offresPage.length === 0 ? (
        <div className="empty">Aucune offre ne correspond à ces filtres.</div>
      ) : (
        <>
          <div className="grid" ref={gridRef}>
            {offresPage.map((offre) => (
              <OfferCard
                key={offre.id}
                offre={offre}
                chargement={actionEnCours?.offreId === offre.id ? actionEnCours.type : null}
                onOuvrir={() => {
                  setOffreSelectionneeId(offre.id);
                  setAvertissements([]);
                }}
                onNoter={() => noterOffre(offre.id)}
              />
            ))}
          </div>

          {nbPages > 1 && (
            <div className="pagination">
              <button
                type="button"
                className="action-btn"
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1}
              >
                ← Précédent
              </button>
              <div className="pagination-pages">
                {calculerPagesAffichees(page, nbPages).map((entree, i) =>
                  entree === "…" ? (
                    <span key={`ellipsis-${i}`} className="pagination-ellipsis">
                      …
                    </span>
                  ) : (
                    <button
                      key={entree}
                      type="button"
                      className={`chip ${entree === page ? "active" : ""}`}
                      onClick={() => setPage(entree)}
                    >
                      {entree}
                    </button>
                  ),
                )}
              </div>
              <button
                type="button"
                className="action-btn"
                onClick={() => setPage(Math.min(nbPages, page + 1))}
                disabled={page === nbPages}
              >
                Suivant →
              </button>
            </div>
          )}
        </>
      )}

      {offreDetail && (
        <OfferPanel
          key={offreDetail.id}
          offre={offreDetail}
          erreur={erreur}
          chargement={actionEnCours?.offreId === offreDetail.id ? actionEnCours.type : null}
          avertissements={avertissements}
          onFermer={() => {
            setOffreSelectionneeId(null);
            setAvertissements([]);
          }}
          onGenererCv={() => genererCv(offreDetail.id)}
          onGenererLettre={() => genererLettre(offreDetail.id)}
          onGenererMessage={() => genererMessage(offreDetail.id)}
          onNoter={() => noterOffre(offreDetail.id)}
          onMarquerEnvoyee={() => marquerStatut(offreDetail.id, "envoyee")}
          onSupprimer={() => supprimerOffre(offreDetail.id)}
        />
      )}

      {suiviOuvert && (
        <CandidatureTrackerModal
          offres={candidaturesSuivies}
          onFermer={() => setSuiviOuvert(false)}
          onChangerStatut={(offreId, statut) => marquerStatut(offreId, statut)}
        />
      )}

      {modalAjoutOuvert && (
        <AddOfferModal
          onFermer={() => setModalAjoutOuvert(false)}
          onAjoutee={() => {
            setModalAjoutOuvert(false);
            rafraichirTout();
          }}
        />
      )}

      {insightsOuvert && (
        <InsightsModal
          onFermer={() => setInsightsOuvert(false)}
          onOuvrirOffre={(offreId) => {
            setOffreSelectionneeId(offreId);
            setAvertissements([]);
          }}
        />
      )}
    </div>
  );
}
