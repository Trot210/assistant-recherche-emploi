// Règles du nettoyage des dossiers « Refus » et « En attente réponse ». Calcul pur.
import { TRI_DEPUIS } from "./courrier-candidatures";

export const JOURS_AVANT_NETTOYAGE = 30;

// Un mail est concerné quand il a été reçu avant cette date. On part de la date de réception : la
// boîte mail ne garde pas la date à laquelle le mail a été rangé dans le dossier.
export function dateLimiteNettoyage(maintenant: Date, jours: number): Date {
  return new Date(maintenant.getTime() - jours * 86_400_000);
}

// Les dossiers « Refus » et « En attente réponse » ne sont nettoyés que pour les mails reçus à partir du début du
// tri automatique : les mails plus anciens, rangés lors du retri du 7 décembre 2026, y restent (choix de
// l'utilisateur). Les autres dossiers n'ont pas de plancher.
export function plancherNettoyage(): Date {
  return new Date(`${TRI_DEPUIS}T00:00:00+01:00`);
}

// Critère de recherche IMAP (dates de réception, au jour près) des mails à nettoyer dans un dossier.
export function critereNettoyage(limite: Date, plancher: Date | null): { before: Date; since?: Date } {
  return plancher ? { before: limite, since: plancher } : { before: limite };
}

export type ActionNettoyage = "corbeille" | "retirer";

// Un mail qui est aussi dans « Prospection » n'est que retiré du dossier (il reste dans « Prospection ») ;
// les autres vont à la corbeille. Sans identifiant lisible, on ne devine pas : corbeille, comme pour tout
// mail concerné, car il n'est dans aucun autre dossier géré.
export function actionDeNettoyage(messageIdNormalise: string | null, dansProspection: Set<string>): ActionNettoyage {
  return messageIdNormalise !== null && dansProspection.has(messageIdNormalise) ? "retirer" : "corbeille";
}
