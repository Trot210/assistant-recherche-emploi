-- Vidage automatique de la corbeille de la boîte mail : suppression définitive des mails qui y sont
-- depuis 7 jours. Appliquer cette migration ACTIVE la fonction (case décochable dans l'écran
-- « Automatisation »). Aucune donnée existante n'est modifiée.

alter table public.reglages
  add column if not exists vidage_corbeille boolean not null default true;

-- Première fois que le site a vu chaque mail dans la corbeille : Gmail ne donne pas cette date.
create table if not exists public.corbeille_suivi (
  user_id uuid not null references auth.users(id) on delete cascade,
  mail_id text not null,
  vu_le timestamptz not null default now(),
  primary key (user_id, mail_id)
);

alter table public.corbeille_suivi enable row level security;

drop policy if exists "corbeille_suivi_select_own" on public.corbeille_suivi;
create policy "corbeille_suivi_select_own" on public.corbeille_suivi
  for select using (auth.uid() = user_id);
