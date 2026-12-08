begin;

alter table public.plow_locations
  add column if not exists image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('location-images', 'location-images', true, 262144, array['image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Dispatch users can read location images" on storage.objects;
drop policy if exists "Dispatchers can upload location images" on storage.objects;
drop policy if exists "Dispatchers can update location images" on storage.objects;
drop policy if exists "Dispatchers can delete location images" on storage.objects;

create policy "Dispatch users can read location images"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'location-images'
    and (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') in ('dispatcher', 'driver')
  );

create policy "Dispatchers can upload location images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'location-images'
    and (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher'
  );

create policy "Dispatchers can update location images"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'location-images'
    and (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher'
  )
  with check (
    bucket_id = 'location-images'
    and (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher'
  );

create policy "Dispatchers can delete location images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'location-images'
    and (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher'
  );

commit;
