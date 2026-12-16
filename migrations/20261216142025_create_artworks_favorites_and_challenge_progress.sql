-- create artworks favorites and challenge progress
--
-- Who can see what:
--   artworks            owners read and write their own; anyone (signed in or not) reads
--                       rows marked is_public, through the columns granted below
--                       (signed-out visitors don't get owner_id)
--   favorites           owner only; you can favorite only artworks you can see
--   challenge_progress  owner only

-- ------------------------------------------------------------------ artworks

create table public.artworks (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  kind         text not null check (kind in ('curve', 'attractor', 'fractal')),
  spec         jsonb not null check (jsonb_typeof(spec) = 'object' and octet_length(spec::text) <= 16000),
  seed         bigint not null check (seed >= 0 and seed < 4294967296),
  is_public    boolean not null default false,
  author_name  text check (author_name is null or char_length(author_name) <= 60),
  remixed_from uuid references public.artworks(id) on delete set null,
  thumbnail    text check (
                 thumbnail is null or (
                   octet_length(thumbnail) <= 120000
                   and thumbnail ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
                 )
               ),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index artworks_owner_idx on public.artworks (owner_id, updated_at desc);
create index artworks_public_idx on public.artworks (created_at desc) where is_public;
create index artworks_remixed_from_idx on public.artworks (remixed_from);

alter table public.artworks enable row level security;

create policy "artworks_select_public_anon" on public.artworks for select
  to anon using (is_public);
create policy "artworks_select_public_or_own" on public.artworks for select
  to authenticated using (is_public or (select auth.uid()) = owner_id);
create policy "artworks_insert_own" on public.artworks for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "artworks_update_own" on public.artworks for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "artworks_delete_own" on public.artworks for delete
  to authenticated using ((select auth.uid()) = owner_id);

-- Signed-out visitors read the gallery columns only (no owner_id).
grant select (id, title, kind, spec, seed, is_public, author_name, remixed_from, thumbnail, created_at, updated_at)
  on public.artworks to anon;
grant select, insert, update, delete on public.artworks to authenticated;

-- ----------------------------------------------------------------- favorites

create table public.favorites (
  owner_id   text not null default auth.uid() references auth."user"(id) on delete cascade,
  artwork_id uuid not null references public.artworks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, artwork_id)
);

create index favorites_artwork_idx on public.favorites (artwork_id);

alter table public.favorites enable row level security;

create policy "favorites_select_own" on public.favorites for select
  to authenticated using ((select auth.uid()) = owner_id);
-- The artworks subquery runs under artworks' own policies, so only visible artworks qualify.
create policy "favorites_insert_own_visible" on public.favorites for insert
  to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.artworks a where a.id = artwork_id)
  );
create policy "favorites_delete_own" on public.favorites for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, delete on public.favorites to authenticated;

-- -------------------------------------------------------- challenge progress

create table public.challenge_progress (
  owner_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  challenge_id text not null check (challenge_id ~ '^[a-z0-9-]{1,40}$'),
  completed    boolean not null default false,
  best_score   real not null default 0 check (best_score between 0 and 100),
  attempts     integer not null default 0 check (attempts >= 0),
  solution     jsonb check (solution is null or octet_length(solution::text) <= 16000),
  completed_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (owner_id, challenge_id)
);

alter table public.challenge_progress enable row level security;

create policy "progress_select_own" on public.challenge_progress for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "progress_insert_own" on public.challenge_progress for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "progress_update_own" on public.challenge_progress for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "progress_delete_own" on public.challenge_progress for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.challenge_progress to authenticated;
