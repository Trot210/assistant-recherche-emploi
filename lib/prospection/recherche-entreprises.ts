import { SECTEURS_CIBLES, tranchesAPartirDe } from "@/lib/prospection/secteurs";

// API publique « Recherche d'entreprises » (data.gouv.fr, base Sirene) :
// gratuite, sans clé, limitée à ~7 requêtes/s. Elle ne fournit ni site web
// ni contact — les contacts sont saisis par l'utilisateur.
const SEARCH_URL = "https://recherche-entreprises.api.gouv.fr/search";

export interface CriteresRecherche {
  secteurId: string;
  departements: string[];
  effectifMin: string;
  motCle?: string;
  page?: number;
}

export interface EntrepriseTrouvee {
  siren: string;
  nom: string;
  code_naf: string | null;
  tranche_effectif: string | null;
  adresse: string | null;
  code_postal: string | null;
  commune: string | null;
  departement: string | null;
}

export interface ResultatRecherche {
  entreprises: EntrepriseTrouvee[];
  // Page de l'API à demander pour poursuivre la recherche, ou null s'il n'y
  // en a plus. Ce n'est pas un numéro de page « affiché » : une page de
  // l'API peut ne contenir aucune entreprise au siège dans la zone.
  pageSuivante: number | null;
}

const PAR_PAGE = 25;

export function construireUrlRecherche(criteres: CriteresRecherche): string {
  const secteur = SECTEURS_CIBLES.find((s) => s.id === criteres.secteurId);
  if (!secteur) throw new Error(`Secteur inconnu : ${criteres.secteurId}`);

  const motCle = criteres.motCle?.trim();
  if (secteur.motCleRequis && !motCle) {
    throw new Error("Ce secteur nécessite un mot-clé (nom de groupe ou de marque)");
  }

  const params = new URLSearchParams({
    activite_principale: secteur.codesNaf.join(","),
    etat_administratif: "A",
    per_page: String(PAR_PAGE),
    page: String(criteres.page ?? 1),
  });

  if (criteres.departements.length > 0) {
    params.set("departement", criteres.departements.join(","));
  }

  const tranches = tranchesAPartirDe(criteres.effectifMin);
  if (tranches.length > 0) {
    params.set("tranche_effectif_salarie", tranches.join(","));
  }

  if (motCle) params.set("q", motCle);

  return `${SEARCH_URL}?${params.toString()}`;
}

interface ReponseApi {
  results?: {
    siren: string;
    nom_complet?: string;
    nom_raison_sociale?: string;
    activite_principale?: string;
    tranche_effectif_salarie?: string | null;
    siege?: {
      adresse?: string;
      code_postal?: string;
      libelle_commune?: string;
      departement?: string;
      tranche_effectif_salarie?: string | null;
    };
  }[];
  total_results?: number;
  page?: number;
  total_pages?: number;
}

// "NN" = effectif non renseigné chez l'INSEE : on le stocke comme absent
// plutôt que comme une vraie tranche.
function trancheOuNull(code: string | null | undefined): string | null {
  return code && code !== "NN" ? code : null;
}

export function normaliserReponse(reponse: ReponseApi): {
  entreprises: EntrepriseTrouvee[];
  total: number;
  page: number;
  totalPages: number;
} {
  const entreprises = (reponse.results ?? []).map((r) => ({
    siren: r.siren,
    nom: r.nom_complet ?? r.nom_raison_sociale ?? r.siren,
    code_naf: r.activite_principale ?? null,
    tranche_effectif: trancheOuNull(r.tranche_effectif_salarie ?? r.siege?.tranche_effectif_salarie),
    adresse: r.siege?.adresse ?? null,
    code_postal: r.siege?.code_postal ?? null,
    commune: r.siege?.libelle_commune ?? null,
    departement: r.siege?.departement ?? null,
  }));

  return {
    entreprises,
    total: reponse.total_results ?? entreprises.length,
    page: reponse.page ?? 1,
    totalPages: reponse.total_pages ?? 1,
  };
}

// Le filtre « departement » de l'API retient toute entreprise qui a UN
// établissement dans la zone (une chaîne de boulangeries du Nord avec une
// boutique à Paris, par exemple). Pour viser un poste de siège (category,
// trade marketing...), on ne garde que celles dont le SIÈGE est dans la zone.
export function filtrerSiegeDansZone<T extends { departement: string | null }>(
  entreprises: T[],
  departements: string[],
): T[] {
  if (departements.length === 0) return entreprises;
  return entreprises.filter((e) => e.departement !== null && departements.includes(e.departement));
}

// L'API refuse parfois une demande (429) en indiquant combien de secondes patienter,
// même quand ce site en fait peu : on attend et on redemande, sans insister indéfiniment.
const ESSAIS = 3;
const ATTENTE_MAX_S = 5;

export async function appelerAnnuaire(url: string): Promise<ReponseApi> {
  for (let essai = 1; ; essai++) {
    const res = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
    if (res.ok) return (await res.json()) as ReponseApi;
    if (res.status !== 429) throw new Error(`Recherche d'entreprises indisponible (${res.status})`);
    if (essai === ESSAIS) {
      throw new Error("L'annuaire des entreprises est saturé pour le moment : réessaie dans une minute.");
    }
    const secondes = Number(res.headers.get("retry-after")) || 2;
    await new Promise((reprendre) => setTimeout(reprendre, Math.min(secondes, ATTENTE_MAX_S) * 1000));
  }
}

// Comme le filtre de siège écarte une bonne part de chaque page de l'API, on
// enchaîne quelques pages (bornées) jusqu'à remplir une page de résultats.
const MAX_APPELS_API = 5;

export async function rechercherEntreprises(criteres: CriteresRecherche): Promise<ResultatRecherche> {
  const gardees: EntrepriseTrouvee[] = [];
  let page = criteres.page ?? 1;
  let totalPages = page;

  for (let appel = 0; appel < MAX_APPELS_API && page <= totalPages; appel++) {
    let reponse: ReponseApi;
    try {
      reponse = await appelerAnnuaire(construireUrlRecherche({ ...criteres, page }));
    } catch (erreur) {
      // Ce qui est déjà reçu reste utile : « Voir la suite » reprendra à cette page.
      if (gardees.length > 0) break;
      throw erreur;
    }

    const resultat = normaliserReponse(reponse);
    totalPages = resultat.totalPages;
    gardees.push(...filtrerSiegeDansZone(resultat.entreprises, criteres.departements));
    page++;

    if (gardees.length >= PAR_PAGE) break;
  }

  return { entreprises: gardees, pageSuivante: page <= totalPages ? page : null };
}

// --- Recherche par nom ou numéro SIREN (toutes activités) -------------------------
// Pour les groupes que la recherche par secteur ne trouve pas : coopératives de
// magasins, centrales d'achat classées en « agents de commerce » ou
// « location »... La recherche par secteur ne connaît que des codes d'activité choisis.

export type TermeRecherche = { type: "siren"; siren: string } | { type: "nom"; nom: string } | { erreur: string };

// « 123 456 789 » ou un SIRET de 14 chiffres → le SIREN ; sinon un nom d'au moins 3 lettres.
export function analyserTermeRecherche(saisie: string): TermeRecherche {
  const texte = saisie.trim();
  if (texte.length === 0) return { erreur: "Saisis un nom d'entreprise ou un numéro SIREN." };

  const chiffres = texte.replace(/[\s.]/g, "");
  if (/^\d+$/.test(chiffres)) {
    if (chiffres.length === 9) return { type: "siren", siren: chiffres };
    if (chiffres.length === 14) return { type: "siren", siren: chiffres.slice(0, 9) };
    return { erreur: "Un numéro SIREN a 9 chiffres (ou 14 pour un SIRET)." };
  }

  const nom = texte.replace(/\s+/g, " ");
  if (nom.length < 3) return { erreur: "Saisis au moins 3 lettres du nom." };
  return { type: "nom", nom: nom.slice(0, 100) };
}

export interface CriteresParNom {
  terme: string;
  // Seuil d'effectif facultatif : sans lui, toutes les tailles sont proposées.
  effectifMin?: string;
  page?: number;
}

export function construireUrlParNom(criteres: CriteresParNom): string {
  const analyse = analyserTermeRecherche(criteres.terme);
  if ("erreur" in analyse) throw new Error(analyse.erreur);

  const params = new URLSearchParams({
    q: analyse.type === "siren" ? analyse.siren : analyse.nom,
    etat_administratif: "A",
    per_page: String(PAR_PAGE),
    page: String(criteres.page ?? 1),
  });
  // Un nom de famille courant correspond surtout à des particuliers : on ne garde que les sociétés.
  if (analyse.type === "nom") params.set("est_entrepreneur_individuel", "false");

  const tranches = criteres.effectifMin ? tranchesAPartirDe(criteres.effectifMin) : [];
  if (tranches.length > 0) params.set("tranche_effectif_salarie", tranches.join(","));

  return `${SEARCH_URL}?${params.toString()}`;
}

export async function rechercherParNom(criteres: CriteresParNom): Promise<ResultatRecherche> {
  const resultat = normaliserReponse(await appelerAnnuaire(construireUrlParNom(criteres)));
  const page = criteres.page ?? 1;
  return { entreprises: resultat.entreprises, pageSuivante: page < resultat.totalPages ? page + 1 : null };
}
