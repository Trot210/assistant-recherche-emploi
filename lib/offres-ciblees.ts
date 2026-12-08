import { MOTIFS_HORS_CIBLE } from "@/lib/france-travail/prefiltre";
import { MOTIFS_HORS_BUSINESS, TITRE_BUSINESS } from "@/lib/offres-business";
import type { FiltresDashboard } from "@/lib/filtres-storage";
import { TITRE_CIBLE } from "@/lib/prospection/offres";

// Vue par défaut de la page « Offres » : les postes visés, publiés récemment. Le catalogue compte des milliers
// d'annonces jamais notées ; sans ce tri, le premier écran montre des métiers sans rapport.

// Même durée que la purge automatique de la synchronisation (app/api/offres/sync).
export const JOURS_OFFRES_RECENTES = 45;

// Une recherche, ou la liste des candidatures envoyées, porte sur tout le catalogue.
export function ciblageActif(portee: string, recherche: string, statut: string): boolean {
  return portee !== "toutes" && recherche.trim() === "" && statut !== "Envoyees";
}

export function depuisJours(jours: number, maintenant = new Date()): string {
  return new Date(maintenant.getTime() - jours * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
}

// Les règles du site, écrites pour PostgreSQL (qui note « \y » la limite de mot). Une seule source de vérité :
// la base reçoit les motifs en paramètres (voir supabase/migrations/0029_offres_ciblees.sql).
export function motifsSql(portee = "ciblees"): { inclure: string; exclure: string } {
  const enSql = (source: string) => source.replace(/\\b/g, "\\y");
  const business = portee === "business";
  const exclusions = business ? [...MOTIFS_HORS_CIBLE, ...MOTIFS_HORS_BUSINESS] : MOTIFS_HORS_CIBLE;
  return {
    inclure: enSql((business ? TITRE_BUSINESS : TITRE_CIBLE).source),
    exclure: enSql(exclusions.map((m) => m.source).join("|")),
  };
}

export function nbFiltresActifs(f: FiltresDashboard): number {
  return [f.source, f.contrat, f.localisation, f.notation, f.statut].filter((v) => v !== "Toutes").length;
}
