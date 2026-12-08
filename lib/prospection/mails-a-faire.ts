// Mails de candidature à traiter, tels que le site les montre dans « Aujourd'hui » et dans le récapitulatif
// du matin : ceux qui demandent une action (« Finalisez votre candidature ») et les invitations à un entretien.
// Calcul pur ; la lecture des lignes est faite par l'appelant (client Supabase du navigateur ou de la tâche du matin).

// Un mail à faire n'est plus proposé au bout de ce délai : s'il traîne, c'est qu'il n'est plus d'actualité.
import { assainirFiche, type FicheEntretien } from "@/lib/prospection/fiche-entretien";

export const JOURS_MAILS_A_FAIRE = 30;
// Une invitation à un entretien reste visible ce nombre de jours.
export const JOURS_ENTRETIENS = 21;
// Sans date de rendez-vous lisible, une invitation plus vieille que ceci est rangée avec les passées.
const JOURS_SANS_DATE = 10;

export interface LigneCourrierBrute {
  id?: string;
  nature: string;
  expediteur: string;
  sujet: string;
  resume: string;
  date_mail: string | null;
  action_requise?: boolean | null;
  action_texte?: string | null;
  action_lien?: string | null;
  action_faite_at?: string | null;
  // Fiche de préparation déjà rédigée (colonne de la migration 0028).
  fiche_entretien?: unknown;
}

export interface MailAFaire {
  id: string | null;
  expediteur: string;
  sujet: string;
  action: string;
  lien: string | null;
  date: string | null;
}

export interface Entretien {
  id: string | null;
  // Tous les mails regroupés sous cette ligne (le plus récent d'abord) : « Terminé » les marque ensemble.
  ids: string[];
  // Date du rendez-vous lue dans le résumé, quand il y en a une.
  jourRdv: string | null;
  passe: boolean;
  fiche: FicheEntretien | null;
  expediteur: string;
  sujet: string;
  resume: string;
  date: string | null;
}

// « Nom Prénom <adresse@exemple.fr> » → « Nom Prénom » ; à défaut, le domaine de l'adresse.
export function nomExpediteur(expediteur: string): string {
  const nom = expediteur.replace(/<[^>]*>/g, "").replace(/["']/g, "").trim();
  if (nom) return nom;
  const adresse = expediteur.match(/<([^>]+)>/)?.[1] ?? expediteur;
  return adresse.split("@")[1] ?? adresse;
}

const depuisJours = (jours: number, maintenant: Date) => maintenant.getTime() - jours * 86_400_000;
const recent = (date: string | null, jours: number, maintenant: Date) => date === null || new Date(date).getTime() >= depuisJours(jours, maintenant);

export function mailsAFaire(lignes: LigneCourrierBrute[], maintenant = new Date()): MailAFaire[] {
  return lignes
    .filter((l) => l.action_requise === true && !l.action_faite_at && recent(l.date_mail, JOURS_MAILS_A_FAIRE, maintenant))
    .sort((a, b) => (b.date_mail ?? "").localeCompare(a.date_mail ?? ""))
    .map((l) => ({
      id: l.id ?? null,
      expediteur: nomExpediteur(l.expediteur),
      sujet: l.sujet,
      action: l.action_texte?.trim() || "Voir le message",
      // Un lien affiché au clic doit être sûr : seulement du https.
      lien: l.action_lien && /^https:\/\//i.test(l.action_lien) ? l.action_lien : null,
      date: l.date_mail,
    }));
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const jourParis = (date: Date) => date.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

// Compose une date « AAAA-MM-JJ », ou null si elle n'existe pas (31 février).
function composerJour(annee: number, mois: number, jour: number): string | null {
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  return d.getUTCMonth() === mois - 1 && d.getUTCDate() === jour ? d.toISOString().slice(0, 10) : null;
}

// Date du rendez-vous écrite dans un résumé (« mardi 1er décembre », « 7 décembre 2026 », « 10/12/2026 »). S'il y
// en a plusieurs (report), la plus tardive. Sans année, celle du mail, ou la suivante pour un rendez-vous de
// début d'année annoncé en fin d'année.
export function dateDuRendezVous(texte: string, dateMail: string | null): string | null {
  const recu = dateMail ? new Date(dateMail) : new Date();
  const anneeMail = Number(jourParis(recu).slice(0, 4));
  const limiteBasse = jourParis(new Date(recu.getTime() - 60 * 86_400_000));
  const trouvees: string[] = [];
  const enLettres = new RegExp(`(?<![0-9])(1er|[0-9]{1,2})\\s+(${MOIS.join("|")})(?:\\s+([0-9]{4}))?`, "gi");
  for (const m of texte.matchAll(enLettres)) {
    const jour = parseInt(m[1], 10);
    const mois = MOIS.indexOf(m[2].toLowerCase()) + 1;
    let compose = composerJour(m[3] ? Number(m[3]) : anneeMail, mois, jour);
    if (compose && !m[3] && compose < limiteBasse) compose = composerJour(anneeMail + 1, mois, jour);
    if (compose) trouvees.push(compose);
  }
  for (const m of texte.matchAll(/(?<![0-9])([0-9]{2})\/([0-9]{2})\/([0-9]{4})/g)) {
    const compose = composerJour(Number(m[3]), Number(m[2]), Number(m[1]));
    if (compose) trouvees.push(compose);
  }
  return trouvees.sort().at(-1) ?? null;
}

// Un rappel reprend le sujet du premier mail, au « Re: » près.
function cleDeGroupe(l: LigneCourrierBrute): string {
  const sujet = l.sujet.replace(/^(\s*(re|fwd?|tr)\s*:)+/i, "").replace(/\s+/g, " ").trim();
  return `${nomExpediteur(l.expediteur)}|${sujet}`.toLowerCase();
}

// `jours` : l'écran garde les invitations 21 jours ; le récapitulatif du matin ne signale que les toutes récentes.
// Une ligne par invitation (les rappels sont regroupés) ; celles marquées « Terminé » n'apparaissent plus.
export function entretiensRecents(lignes: LigneCourrierBrute[], maintenant = new Date(), jours = JOURS_ENTRETIENS): Entretien[] {
  const groupes = new Map<string, LigneCourrierBrute[]>();
  const retenues = lignes
    .filter((l) => l.nature === "entretien" && !l.action_faite_at && recent(l.date_mail, jours, maintenant))
    .sort((a, b) => (b.date_mail ?? "").localeCompare(a.date_mail ?? ""));
  for (const l of retenues) {
    const cle = cleDeGroupe(l);
    groupes.set(cle, [...(groupes.get(cle) ?? []), l]);
  }
  const aujourdhui = jourParis(maintenant);
  return [...groupes.values()].map((groupe) => {
    const l = groupe[0];
    const jourRdv = groupe.map((x) => dateDuRendezVous(x.resume, x.date_mail)).filter((x): x is string => x !== null).sort().at(-1) ?? null;
    return {
      id: l.id ?? null,
      ids: groupe.map((x) => x.id).filter((x): x is string => Boolean(x)),
      jourRdv,
      passe: jourRdv ? jourRdv < aujourdhui : !recent(l.date_mail, JOURS_SANS_DATE, maintenant),
      fiche: groupe.map((x) => assainirFiche(x.fiche_entretien)).find(Boolean) ?? null,
      expediteur: nomExpediteur(l.expediteur),
      sujet: l.sujet,
      resume: l.resume,
      date: l.date_mail,
    };
  });
}
