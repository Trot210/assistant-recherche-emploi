import { estOffreHorsCible, normaliserTitre } from "@/lib/france-travail/prefiltre";

// Vue « Business et tech » de la page « Offres » : développement commercial, vente B2B, relation client. Elle est
// séparée de « Mes postes ciblés » pour ne pas les noyer : ces intitulés sont bien plus nombreux. Les motifs
// partent aussi vers la base (voir lib/offres-ciblees.ts) : rester sur une syntaxe que PostgreSQL comprend.
export const TITRE_BUSINESS =
  /business develop|d[ée]veloppement commercial|ing[ée]nieure? commerciale?|account (manager|executive)|customer success|sales development|\bsdr\b|\bbdr\b|inside sales|commerciale? (s[ée]dentaire )?b ?(to ?|2 ?)b|(commercial|sales)[^,|]{0,30}(saas|logiciel)|(responsable|charg[ée]+) (des? )?(comptes?|partenariats)|partnership manager/i;

// Écartés de cette vue seulement, sur l'intitulé sans accents ni ponctuation.
export const MOTIFS_HORS_BUSINESS: RegExp[] = [
  // Statuts sans salaire fixe, et immobilier (y compris « immobilières », que le filtre général laisse passer)
  /\b(independante?|mandataire|vdi|freelance|immobili\w*)\b/,
  // Postes qui demandent déjà plusieurs années dans le métier
  /\b(senior|confirme\w*|experimente\w*|expert\w*|directeur|directrice|head of|enterprise)\b/,
  // Métiers voisins sans rapport avec le profil
  /\b(recrutement|portage|epargne|mecenat|btoc)\b/,
  // Vente technique ou industrielle
  /\b(btp|batiment|cvc|photovoltaique|irve|courant faible|electroniques?|automatismes?|industriel\w*|surete|technical account|technico)\b/,
];

export function posteBusiness(titre: string): boolean {
  if (!TITRE_BUSINESS.test(titre) || estOffreHorsCible(titre)) return false;
  const normalise = normaliserTitre(titre);
  return !MOTIFS_HORS_BUSINESS.some((motif) => motif.test(normalise));
}
