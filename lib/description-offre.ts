// Mise en forme de la description d'une offre : les sources envoient du texte
// brut dont les retours à la ligne structurent les paragraphes et les listes.

export function nettoyerDescription(texte: string): string {
  return texte
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Au-delà, la description est repliée pour laisser voir la suite de la fiche.
export function descriptionLongue(texte: string): boolean {
  return texte.length > 700 || texte.split("\n").length > 12;
}
