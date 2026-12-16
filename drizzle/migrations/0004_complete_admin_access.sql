grant all on public.suspensions, public.song_downloaders to service_role;
drop policy "own playlists" on public.playlists;
drop policy "own likes" on public.likes;
DO $$ declare t text; c text; cond text; begin
 foreach t in array array['playlists','likes'] loop
  cond := 'user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), ''admin''))';
  execute format('create policy %I on public.%I for select to authenticated using (%s)', t || ' read', t, cond);
  execute format('create policy %I on public.%I for insert to authenticated with check (%s)', t || ' insert', t, cond);
  execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', t || ' update', t, cond, cond);
  execute format('create policy %I on public.%I for delete to authenticated using (%s)', t || ' delete', t, cond);
 end loop;
 foreach t in array array['artists','songs','likes','playlists','accounts','song_downloaders'] loop
  execute format('drop policy if exists "not suspended" on public.%I', t);
  execute format('drop policy if exists "not suspended upd" on public.%I', t);
  cond := 'not (select public.is_suspended((select auth.uid()))) or (select public.has_role((select auth.uid()), ''admin''))';
  execute format('create policy "active insert" on public.%I as restrictive for insert to authenticated with check (%s)', t, cond);
  execute format('create policy "active update" on public.%I as restrictive for update to authenticated using (%s) with check (%s)', t, cond, cond);
  execute format('create policy "active delete" on public.%I as restrictive for delete to authenticated using (%s)', t, cond);
 end loop;
end $$;

create or replace function public.validate_suspension() returns trigger language plpgsql security definer set search_path=public as $$ begin
 if exists(select 1 from public.user_roles where user_id=new.user_id and role='admin') then raise exception 'Admin accounts cannot be suspended'; end if;
 if new.until > now() + interval '100 years' then raise exception 'Suspension exceeds 100 years'; end if;
 return new;
end $$;
create trigger validate_suspension before insert or update on public.suspensions for each row execute function public.validate_suspension();
revoke all on function public.validate_suspension() from public,anon,authenticated;

create policy "admin media delete" on storage.objects for delete to authenticated using (bucket_id='media' and (select public.has_role((select auth.uid()), 'admin')));

create or replace function public.admin_delete_music(song_ids uuid[]) returns void language plpgsql security invoker set search_path=public as $$ begin
 if not public.has_role(auth.uid(),'admin') then raise exception 'Admins only'; end if;
 update public.playlists set song_ids=array(select unnest(public.playlists.song_ids) except select unnest(admin_delete_music.song_ids)) where public.playlists.song_ids && admin_delete_music.song_ids;
 delete from public.likes where song_id=any(admin_delete_music.song_ids);
 delete from public.song_downloaders where song_id=any(admin_delete_music.song_ids);
 delete from public.songs where id=any(admin_delete_music.song_ids);
end $$;
revoke all on function public.admin_delete_music(uuid[]) from public,anon;
grant execute on function public.admin_delete_music(uuid[]) to authenticated;