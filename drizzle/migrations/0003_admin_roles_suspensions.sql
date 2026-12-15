create type public.app_role as enum ('admin', 'moderator', 'user');
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "own roles read" on public.user_roles for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create table public.suspensions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until timestamptz not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);
alter table public.suspensions enable row level security;
grant select, insert, update, delete on public.suspensions to authenticated;
create policy "suspensions read" on public.suspensions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "suspensions insert" on public.suspensions for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "suspensions update" on public.suspensions for update to authenticated using ((select public.has_role((select auth.uid()), 'admin'))) with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "suspensions delete" on public.suspensions for delete to authenticated using ((select public.has_role((select auth.uid()), 'admin')));

create or replace function public.is_suspended(_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.suspensions where user_id = _user_id and until > now()) $$;

revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
revoke execute on function public.is_suspended(uuid) from public, anon;
grant execute on function public.is_suspended(uuid) to authenticated, service_role;

-- admins can edit/delete anything
drop policy "artists update" on public.artists;
drop policy "artists delete" on public.artists;
create policy "artists update" on public.artists for update to authenticated
  using (owner_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')))
  with check (owner_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "artists delete" on public.artists for delete to authenticated
  using (owner_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
drop policy "songs update" on public.songs;
drop policy "songs delete" on public.songs;
create policy "songs update" on public.songs for update to authenticated
  using (owner_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')))
  with check (owner_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "songs delete" on public.songs for delete to authenticated
  using (owner_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
drop policy "accounts update" on public.accounts;
drop policy "accounts delete" on public.accounts;
create policy "accounts update" on public.accounts for update to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')))
  with check (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "accounts delete" on public.accounts for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
drop policy "downloaders read" on public.song_downloaders;
drop policy "downloaders insert" on public.song_downloaders;
drop policy "downloaders delete" on public.song_downloaders;
create policy "downloaders read" on public.song_downloaders for select to authenticated
  using (user_id = (select auth.uid()) or song_id in (select id from public.songs where owner_id = (select auth.uid())) or (select public.has_role((select auth.uid()), 'admin')));
create policy "downloaders insert" on public.song_downloaders for insert to authenticated
  with check (song_id in (select id from public.songs where owner_id = (select auth.uid())) or (select public.has_role((select auth.uid()), 'admin')));
create policy "downloaders delete" on public.song_downloaders for delete to authenticated
  using (song_id in (select id from public.songs where owner_id = (select auth.uid())) or (select public.has_role((select auth.uid()), 'admin')));

-- suspended users cannot write (admins exempt)
create policy "not suspended" on public.artists as restrictive for insert to authenticated with check (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended upd" on public.artists as restrictive for update to authenticated using (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended" on public.songs as restrictive for insert to authenticated with check (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended upd" on public.songs as restrictive for update to authenticated using (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended" on public.likes as restrictive for insert to authenticated with check (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended" on public.playlists as restrictive for insert to authenticated with check (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended upd" on public.playlists as restrictive for update to authenticated using (not (select public.is_suspended((select auth.uid()))));
create policy "not suspended" on public.accounts as restrictive for update to authenticated using (not (select public.is_suspended((select auth.uid()))));
create policy "media not suspended" on storage.objects as restrictive for insert to authenticated with check (bucket_id <> 'media' or not (select public.is_suspended((select auth.uid()))));