// Quand une offre dépasse la durée de conservation, sa ligne de candidature la protège-t-elle de la purge ?
// Oui si quelque chose est parti ou a une suite (c'est ton historique), ou si tu y as écrit une note. Un CV ou
// une lettre générés sans envoi ne suffisent pas : l'annonce est trop ancienne pour resservir.
export function candidatureAConserver(c: { statut: string; notes: string | null }): boolean {
  return c.statut !== "a_traiter" || Boolean(c.notes?.trim());
}
