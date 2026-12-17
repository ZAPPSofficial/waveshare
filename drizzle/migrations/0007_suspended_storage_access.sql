drop policy "admin media delete" on storage.objects;
drop policy "media delete own" on storage.objects;
create policy "media delete own or admin" on storage.objects for delete to authenticated using (bucket_id='media' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select public.has_role((select auth.uid()),'admin'))));
create policy "media active delete" on storage.objects as restrictive for delete to authenticated using (bucket_id<>'media' or not (select public.is_suspended((select auth.uid()))) or (select public.has_role((select auth.uid()),'admin')));