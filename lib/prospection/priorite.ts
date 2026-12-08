import type { PolitiqueCandidature } from "@/types/database.types";
import { pertinenceContact } from "@/lib/prospection/contacts";
import type { ContactEntreprise, Entreprise } from "@/types/prospection";

// Note de priorité d'une entreprise, de 0 à 100 : où écrire en premier ? Des
// règles simples et lisibles (pas d'IA, rien à payer), avec les raisons
// affichées. Les pondérations sont des choix de départ, faciles à ajuster.

const SECTEURS_COEUR = new Set([
  "Agroalimentaire",
  "Boissons et spiritueux",
  "Beauté, hygiène et entretien",
  "Grande distribution (GMS)",
  "Santé grand public",
  "Négoce et grossistes alimentaires",
]);
const SECTEURS_PROCHES = new Set([
  "Distribution spécialisée",
  "E-commerce et marketplaces",
  "Conseil, études et marketing retail",
  "Équipement de la maison, sport et loisirs",
]);

// Codes d'effectif INSEE : les postes de category ou de trade marketing se
// trouvent surtout dans les structures de plus de 250 salariés.
const POINTS_TAILLE: Record<string, number> = {
  "53": 20, "52": 20, "51": 20, "42": 20, "41": 18, "32": 14, "31": 8, "22": 8, "21": 3,
  "12": 3, "11": 3, "03": 3, "02": 3, "01": 3, "00": 3,
};

export interface EntreeScore {
  entreprise: Pick<
    Entreprise,
    "statut" | "secteur" | "tranche_effectif" | "departement" | "politique_candidature" | "offre_reperee_url" | "offre_reperee_titre" | "contact_interne"
  >;
  contacts: Pick<ContactEntreprise, "email" | "generique" | "poste" | "email_statut" | "email_verification">[];
  // Messages déjà rédigés ou envoyés à cette entreprise.
  nbMessages: number;
}

export interface Priorite {
  score: number;
  // Ce qui joue en faveur de l'entreprise, puis ce qui freine, en clair.
  raisons: string[];
  freins: string[];
  // Écartée ou « ne plus contacter » : pas de note.
  exclue: boolean;
}

function pointsSecteur(secteur: string | null): { points: number; raison: string | null } {
  if (secteur && SECTEURS_COEUR.has(secteur)) return { points: 25, raison: "secteur cible" };
  if (secteur && SECTEURS_PROCHES.has(secteur)) return { points: 15, raison: "secteur proche" };
  return { points: 10, raison: null };
}

function pointsProximite(departement: string | null): { points: number; raison: string | null } {
  if (!departement) return { points: 5, raison: null };
  if (["75", "92", "93"].includes(departement)) return { points: 15, raison: `siège proche (${departement})` };
  if (["94", "95"].includes(departement)) return { points: 10, raison: `siège en Île-de-France (${departement})` };
  return { points: 6, raison: null };
}

const FREINS_POLITIQUE: Partial<Record<PolitiqueCandidature, string>> = {
  non_conservees: "ne conserve pas les candidatures spontanées",
  portail_uniquement: "candidature par son portail uniquement",
};

export function calculerPriorite({ entreprise, contacts, nbMessages }: EntreeScore): Priorite {
  if (entreprise.statut === "ecartee" || entreprise.politique_candidature === "ne_pas_recontacter") {
    return { score: 0, raisons: [], freins: ["écartée ou « ne plus contacter »"], exclue: true };
  }

  const raisons: string[] = [];
  const freins: string[] = [];
  let score = 0;

  const secteur = pointsSecteur(entreprise.secteur);
  score += secteur.points;
  if (secteur.raison) raisons.push(secteur.raison);

  const taille = entreprise.tranche_effectif ? (POINTS_TAILLE[entreprise.tranche_effectif] ?? 8) : 8;
  score += taille;
  if (taille >= 18) raisons.push("grande structure");
  else if (taille <= 3) freins.push("petite structure");

  const proximite = pointsProximite(entreprise.departement);
  score += proximite.points;
  if (proximite.raison) raisons.push(proximite.raison);

  // Joignabilité : une personne nommée, de préférence confirmée et dans le bon métier.
  const joignables = contacts.filter((c) => c.email && c.email_statut === "ok" && c.email_verification !== "invalide");
  const nominatifs = joignables.filter((c) => !c.generique);
  if (nominatifs.length > 0) {
    score += 12;
    raisons.push("contact nominatif");
    if (nominatifs.some((c) => c.email_verification === "valide")) {
      score += 10;
      raisons.push("adresse vérifiée");
    }
    if (nominatifs.some((c) => c.poste && pertinenceContact({ ...c, generique: false }, "").role === "decideur")) {
      score += 8;
      raisons.push("contact décideur du poste");
    }
  } else if (joignables.length > 0) {
    score += 4;
    freins.push("seulement une adresse générique");
  } else {
    freins.push("aucun contact joignable");
  }

  if (entreprise.contact_interne) {
    score += 10;
    raisons.push("contact interne");
  }

  if (entreprise.offre_reperee_url || entreprise.offre_reperee_titre) {
    score -= 25;
    freins.push("offre publiée : postule plutôt");
  }
  const frein = entreprise.politique_candidature ? FREINS_POLITIQUE[entreprise.politique_candidature] : undefined;
  if (frein) {
    score -= 40;
    freins.push(frein);
  }
  if (nbMessages > 0) {
    score -= 50;
    freins.push("déjà contactée");
  }

  return { score: Math.max(0, Math.min(100, Math.round(score))), raisons, freins, exclue: false };
}

export function resumerPriorite(p: Priorite): string {
  if (p.exclue) return p.freins[0] ?? "exclue";
  const plus = p.raisons.length > 0 ? p.raisons.join(", ") : "aucun atout particulier";
  return p.freins.length > 0 ? `${plus} — mais : ${p.freins.join(", ")}` : plus;
}

// Rappel des pondérations ci-dessus, affiché sous la liste : à garder en phase avec les règles.
export const BAREME = [
  "Secteur cible : +25 (secteur proche +15, autre +10)",
  "Taille : jusqu’à +20 pour une grande structure",
  "Siège : +15 à Paris, dans le 92 ou le 93, +10 dans le 94 ou le 95",
  "Contact : +12 nominatif, +10 si l’adresse est vérifiée, +8 s’il décide du poste",
  "Quelqu’un que tu connais sur place : +10",
  "En moins : offre déjà publiée −25, candidatures spontanées refusées −40, déjà contactée −50",
];

// Freins qui expliquent une note basse sans déconseiller d’écrire ; les autres sont des alertes.
const MANQUES: Record<string, string> = {
  "petite structure": "petite structure",
  "seulement une adresse générique": "adresse générique seulement",
  "aucun contact joignable": "pas encore de contact",
};

// Version courte des raisons, pour la ligne d’une entreprise dans la liste.
export function expliquerPriorite({ raisons, freins }: Priorite): { alertes: string[]; atouts: string[]; manques: string[] } {
  const a = (raison: string) => raisons.includes(raison);
  const atouts: string[] = [];
  if (a("contact interne")) atouts.push("contact interne");
  if (a("contact nominatif")) {
    const qui = a("contact décideur du poste") ? "décideur trouvé" : "contact nominatif";
    atouts.push(a("adresse vérifiée") ? `${qui} (vérifié)` : qui);
  }
  const siege = raisons.find((r) => r.startsWith("siège"));
  if (siege) atouts.push(siege.replace("siège proche", "proche").replace("siège en ", ""));
  if (a("grande structure")) atouts.push("grande structure");
  atouts.push(...raisons.filter((r) => r.startsWith("secteur")));
  return {
    alertes: freins.filter((f) => !(f in MANQUES)),
    atouts,
    manques: freins.filter((f) => f in MANQUES).map((f) => MANQUES[f]),
  };
}
