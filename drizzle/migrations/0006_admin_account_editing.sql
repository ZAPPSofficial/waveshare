drop policy "accounts insert" on public.accounts;
create policy "accounts insert" on public.accounts for insert to authenticated with check (user_id=(select auth.uid()) or (select public.has_role((select auth.uid()),'admin')));
alter table public.suspensions drop constraint suspensions_user_id_fkey;