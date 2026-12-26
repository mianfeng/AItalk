begin;
create table public.wayword_progress (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision uuid not null,
  generation uuid not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and snapshot @> '{"version":3}' and octet_length(snapshot::text) <= 8388608)
);
alter table public.wayword_progress enable row level security;
revoke all on public.wayword_progress from public, anon, authenticated;
grant select, insert, update (snapshot, revision, generation) on public.wayword_progress to authenticated;
create policy own_progress on public.wayword_progress for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
commit;
