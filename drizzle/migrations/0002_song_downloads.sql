alter table public.songs add column download_mode text not null default 'off';
alter table public.songs add constraint songs_download_mode_chk check (download_mode in ('off','everyone','signed_in','selected'));

create table public.song_downloaders (
  song_id uuid not null references public.songs(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (song_id, user_id)
);
create index song_downloaders_user_idx on public.song_downloaders (user_id, song_id);
alter table public.song_downloaders enable row level security;
create policy "downloaders read" on public.song_downloaders for select to authenticated
  using (user_id = (select auth.uid()) or song_id in (select id from public.songs where owner_id = (select auth.uid())));
create policy "downloaders insert" on public.song_downloaders for insert to authenticated
  with check (song_id in (select id from public.songs where owner_id = (select auth.uid())));
create policy "downloaders delete" on public.song_downloaders for delete to authenticated
  using (song_id in (select id from public.songs where owner_id = (select auth.uid())));
grant select, insert, delete on public.song_downloaders to authenticated;

drop policy "own account" on public.accounts;
create policy "accounts read" on public.accounts for select to authenticated using (true);
create policy "accounts insert" on public.accounts for insert to authenticated with check (user_id = (select auth.uid()));
create policy "accounts update" on public.accounts for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "accounts delete" on public.accounts for delete to authenticated using (user_id = (select auth.uid()));