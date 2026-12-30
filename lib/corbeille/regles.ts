// Vidage automatique de la corbeille Gmail. Calcul pur : la boîte mail et la base sont ailleurs.
// La suppression est définitive, d'où les garde-fous : une semaine de délai, et jamais les mails
// étoilés ou liés à « Entretiens » et « Prospection ». Gmail ne dit pas quand un mail est arrivé dans
// la corbeille : le site note la première fois qu'il l'y voit, et compte à partir de là.

export const JOURS_DANS_LA_CORBEILLE = 7;
export const MAX_SUPPRESSIONS_PAR_PASSAGE = 200;

const LIBELLES_PROTEGES = /entretien|prospection/i;

export interface MailCorbeille {
  id: string;
  libelles: string[];
  etoile: boolean;
}

export interface Suivi {
  id: string;
  vuLe: string;
}

export function planVidage(params: { corbeille: MailCorbeille[]; suivis: Suivi[]; maintenant?: Date }): {
  aSuivre: string[];
  aSupprimer: string[];
  aOublier: string[];
} {
  const limite = (params.maintenant ?? new Date()).getTime() - JOURS_DANS_LA_CORBEILLE * 86_400_000;
  const vus = new Map(params.suivis.map((s) => [s.id, new Date(s.vuLe).getTime()]));
  const presents = new Set(params.corbeille.map((m) => m.id));

  const aSupprimer = params.corbeille
    .filter((m) => {
      const vu = vus.get(m.id);
      // Une date illisible donne NaN : la comparaison est fausse, le mail est gardé.
      return vu !== undefined && vu <= limite && !m.etoile && !m.libelles.some((l) => LIBELLES_PROTEGES.test(l));
    })
    .slice(0, MAX_SUPPRESSIONS_PAR_PASSAGE)
    .map((m) => m.id);

  return {
    aSuivre: params.corbeille.filter((m) => !vus.has(m.id)).map((m) => m.id),
    aSupprimer,
    aOublier: params.suivis.filter((s) => !presents.has(s.id)).map((s) => s.id),
  };
}
