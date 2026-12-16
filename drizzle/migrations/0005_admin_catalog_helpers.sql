create or replace function public.admin_albums(search_text text default '', page_offset integer default 0)
returns table(artist_id uuid, album text, song_count bigint) language plpgsql stable security invoker set search_path=public as $$ begin
 if not public.has_role(auth.uid(),'admin') then raise exception 'Admins only'; end if;
 return query select s.artist_id,s.album,count(*) from public.songs s where s.album<>'' and s.album ilike '%' || search_text || '%' group by s.artist_id,s.album order by s.album,s.artist_id limit 25 offset greatest(0,page_offset);
end $$;
revoke all on function public.admin_albums(text,integer) from public,anon;
grant execute on function public.admin_albums(text,integer) to authenticated;

create or replace function public.admin_delete_account_data(target uuid) returns void language plpgsql security invoker set search_path=public as $$ declare ids uuid[]; begin
 if not public.has_role(auth.uid(),'admin') then raise exception 'Admins only'; end if;
 if target=auth.uid() or public.has_role(target,'admin') then raise exception 'Admin accounts cannot be deleted here'; end if;
 select coalesce(array_agg(id),'{}'::uuid[]) into ids from public.songs where owner_id=target;
 perform public.admin_delete_music(ids);
 delete from public.artists where owner_id=target;
 delete from public.likes where user_id=target;
 delete from public.playlists where user_id=target;
 delete from public.song_downloaders where user_id=target;
 delete from public.accounts where user_id=target;
 delete from public.suspensions where user_id=target;
end $$;
revoke all on function public.admin_delete_account_data(uuid) from public,anon;
grant execute on function public.admin_delete_account_data(uuid) to authenticated;