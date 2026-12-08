// Recherche et ordre de la liste des entreprises à prospecter.

interface Cherchable {
  nom: string;
  commune: string | null;
  secteur: string | null;
}

const normaliser = (texte: string) =>
  texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function filtrerEntreprises<T extends Cherchable>(liste: T[], recherche: string): T[] {
  const mots = normaliser(recherche).split(" ").filter(Boolean);
  if (mots.length === 0) return liste;
  return liste.filter((e) => {
    const texte = normaliser(`${e.nom} ${e.commune ?? ""} ${e.secteur ?? ""}`);
    return mots.every((mot) => texte.includes(mot));
  });
}

export function trierParScore<T>(liste: T[], score: (element: T) => number | undefined): T[] {
  return [...liste].sort((a, b) => (score(b) ?? 0) - (score(a) ?? 0));
}
