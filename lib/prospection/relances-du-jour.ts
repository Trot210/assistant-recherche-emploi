import { estEnCours, relanceDue } from "@/lib/prospection/workflow";
import type { Prospection } from "@/types/prospection";

// Une relance à traiter : soit son brouillon attend ta relecture, soit il reste à le préparer.
export interface RelanceDuJour {
  initial?: Prospection;
  brouillon?: Prospection;
}

// « Aujourd'hui » montrait la même relance deux fois (« à valider » et « à faire »). Ici chaque message en
// attente n'apparaît qu'à un endroit ; ce qui est déjà programmé figure avec les envois programmés.
export function repartirMessages(
  prospections: Prospection[],
  aujourdhui: string,
  idsProgrammes: ReadonlySet<string> = new Set(),
): { messages: Prospection[]; relances: RelanceDuJour[] } {
  const parId = new Map(prospections.map((p) => [p.id, p]));
  const enAttente = prospections.filter((p) => estEnCours(p.statut));
  const messages = enAttente.filter((p) => p.type !== "relance" && !idsProgrammes.has(p.id));
  const brouillons = enAttente.filter((p) => p.type === "relance");
  const dejaCouvertes = new Set(brouillons.map((b) => b.parent_id));
  const relances: RelanceDuJour[] = [
    ...brouillons.filter((b) => !idsProgrammes.has(b.id)).map((b) => ({ brouillon: b, initial: b.parent_id ? parId.get(b.parent_id) : undefined })),
    ...prospections
      .filter((p) => p.type === "initial" && relanceDue(p, aujourdhui) && !dejaCouvertes.has(p.id))
      .map((initial) => ({ initial })),
  ];
  return { messages, relances };
}
