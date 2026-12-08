-- Correctif de 0029 : les intitules accentues passaient le tri des exclusions (chaque lettre accentuee devenait
-- un espace). Les accents sont maintenant retires par decomposition Unicode, sans caractere accentue dans le
-- code. Remplace la meme fonction : aucune donnee n'est modifiee. A coller dans l'editeur SQL de Supabase ;
-- peut etre relance sans risque.

create or replace function public.offres_filtrees_v2(
  p_recherche text default '',
  p_source text default 'Toutes',
  p_contrat text default 'Toutes',
  p_localisation text default 'Toutes',
  p_notation text default 'Toutes',
  p_statut text default 'Toutes',
  p_tri text default 'score-desc',
  p_page int default 1,
  p_taille_page int default 24,
  p_user_id uuid default null,
  -- Motifs d'intitulés à garder / à écarter (fournis par l'application) et date de publication la plus ancienne.
  p_inclure text default '',
  p_exclure text default '',
  p_depuis date default null
)
returns table (
  id uuid,
  titre text,
  entreprise text,
  source text,
  source_id text,
  lien_original text,
  localisation text,
  date_publication date,
  created_at timestamptz,
  type_contrat text,
  type_contrat_libelle text,
  alternance boolean,
  stage boolean,
  score int,
  points_forts jsonb,
  ecarts jsonb,
  candidature_statut text,
  candidature_date_envoi date,
  candidature_cv_genere_url text,
  candidature_lm_generee_url text,
  candidature_message_motivation text,
  total_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    o.id, o.titre, o.entreprise, o.source, o.source_id, o.lien_original,
    o.localisation, o.date_publication, o.created_at, o.type_contrat,
    o.type_contrat_libelle, o.alternance, o.stage,
    s.score, s.points_forts, s.ecarts,
    c.statut::text as candidature_statut, c.date_envoi as candidature_date_envoi,
    c.cv_genere_url as candidature_cv_genere_url, c.lm_generee_url as candidature_lm_generee_url,
    c.message_motivation as candidature_message_motivation,
    count(*) over() as total_count
  from public.offres o
  left join public.scores s on s.offre_id = o.id
  left join public.candidatures c on c.offre_id = o.id
  where o.user_id = coalesce(p_user_id, auth.uid())
    and (
      p_recherche = ''
      or (o.titre || ' ' || coalesce(o.entreprise, '')) ilike '%' || p_recherche || '%'
    )
    and (p_source = 'Toutes' or o.source = p_source)
    and (p_inclure = '' or o.titre ~* p_inclure)
    and (
      p_exclure = ''
      or trim(regexp_replace(
           regexp_replace(normalize(lower(o.titre), NFD), '[\u0300-\u036f]', '', 'g'),
           '[^a-z0-9]+', ' ', 'g'
         )) !~ p_exclure
    )
    and (p_depuis is null or coalesce(o.date_publication, o.created_at::date) >= p_depuis)
    and (
      case p_contrat
        when 'Alternance' then o.alternance
        when 'Stage' then (not o.alternance and o.stage)
        when 'CDI' then (not o.alternance and not o.stage and o.type_contrat = 'CDI')
        when 'CDD' then (not o.alternance and not o.stage and o.type_contrat = 'CDD')
        when 'Autre' then (
          not o.alternance and not o.stage
          and o.type_contrat is distinct from 'CDI'
          and o.type_contrat is distinct from 'CDD'
        )
        else (not o.alternance and not o.stage)
      end
    )
    and (
      p_localisation = 'Toutes'
      or (
        p_localisation = 'Paris'
        and (o.localisation ~* '\mparis\M' or o.localisation ~* '^75\M')
      )
      or (
        p_localisation = 'IDF'
        and not (o.localisation ~* '\mparis\M' or o.localisation ~* '^75\M')
      )
    )
    and (
      p_notation = 'Toutes'
      or (p_notation = 'NonNotees' and s.score is null)
      or (p_notation = 'Notees' and s.score is not null)
    )
    and (
      case
        when p_statut = 'Envoyees' then (c.statut is not null and c.statut::text <> 'a_traiter')
        else (c.statut is null or c.statut::text = 'a_traiter')
      end
    )
  order by
    case when p_tri = 'score-desc' then coalesce(s.score, -1) end desc,
    case when p_tri = 'score-asc' then coalesce(s.score, 999) end asc,
    o.date_publication desc nulls last,
    o.id
  limit greatest(p_taille_page, 0)
  offset greatest(p_page - 1, 0) * greatest(p_taille_page, 0)
$$;

revoke all on function public.offres_filtrees_v2 from public;
grant execute on function public.offres_filtrees_v2 to authenticated;
