create table if not exists public.drivers (
  id text primary key,
  name text not null,
  phone text not null,
  active boolean not null default true
);

create table if not exists public.plow_locations (
  id text primary key,
  name text not null,
  address text not null,
  image_url text,
  latitude double precision not null,
  longitude double precision not null,
  status text not null check (status in ('unassigned', 'assigned', 'in_progress', 'plowed')),
  needs_salt boolean not null default false,
  assigned_driver_id text references public.drivers (id) on delete set null,
  notes text not null default '',
  plow_started_at timestamptz,
  plowed_at timestamptz,
  plowed_by_driver_id text references public.drivers (id) on delete set null
);

create table if not exists public.plow_job_history (
  id text primary key,
  location_id text not null,
  location_name text not null,
  address text not null,
  driver_id text,
  driver_name text not null,
  plow_started_at timestamptz,
  plowed_at timestamptz not null,
  job_date date not null
);

create table if not exists public.driver_time_entries (
  id text primary key,
  driver_id text not null,
  driver_name text not null,
  clocked_in_at timestamptz not null,
  clocked_out_at timestamptz,
  activity_codes text[] not null default '{}'
    check (activity_codes <@ array['traveling_to_site', 'plowing', 'salting']::text[]),
  location_id text references public.plow_locations (id) on delete set null,
  location_name text,
  vehicle text,
  vehicle_other text,
  review_confirmed_at timestamptz,
  review_service_date date,
  constraint driver_time_entries_vehicle_valid_check
    check (vehicle is null or vehicle in ('skid_steer', 'white_truck', 'dump_truck', 'other')),
  constraint driver_time_entries_other_vehicle_check
    check (vehicle is distinct from 'other' or nullif(btrim(vehicle_other), '') is not null),
  constraint driver_time_entries_review_pair_check
    check ((review_confirmed_at is null) = (review_service_date is null)),
  constraint driver_time_entries_review_clock_out_check
    check (review_confirmed_at is null or clocked_out_at is not null),
  check (clocked_out_at is null or clocked_out_at >= clocked_in_at)
);

alter table public.driver_time_entries
  add column if not exists vehicle text,
  add column if not exists vehicle_other text,
  add column if not exists review_confirmed_at timestamptz,
  add column if not exists review_service_date date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'driver_time_entries_vehicle_valid_check'
      and conrelid = 'public.driver_time_entries'::regclass
  ) then
    alter table public.driver_time_entries
      add constraint driver_time_entries_vehicle_valid_check
      check (vehicle is null or vehicle in ('skid_steer', 'white_truck', 'dump_truck', 'other'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'driver_time_entries_other_vehicle_check'
      and conrelid = 'public.driver_time_entries'::regclass
  ) then
    alter table public.driver_time_entries
      add constraint driver_time_entries_other_vehicle_check
      check (vehicle is distinct from 'other' or nullif(btrim(vehicle_other), '') is not null);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'driver_time_entries_review_pair_check'
      and conrelid = 'public.driver_time_entries'::regclass
  ) then
    alter table public.driver_time_entries
      add constraint driver_time_entries_review_pair_check
      check ((review_confirmed_at is null) = (review_service_date is null));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'driver_time_entries_review_clock_out_check'
      and conrelid = 'public.driver_time_entries'::regclass
  ) then
    alter table public.driver_time_entries
      add constraint driver_time_entries_review_clock_out_check
      check (review_confirmed_at is null or clocked_out_at is not null);
  end if;
end
$$;

alter table public.plow_locations
  add column if not exists needs_salt boolean not null default false,
  add column if not exists image_url text;

alter table public.plow_locations
  add column if not exists plow_started_at timestamptz;

create index if not exists plow_locations_assigned_driver_id_idx
  on public.plow_locations (assigned_driver_id);
create index if not exists plow_job_history_job_date_idx
  on public.plow_job_history (job_date desc, plowed_at desc);
create index if not exists plow_job_history_driver_id_idx
  on public.plow_job_history (driver_id);
create index if not exists driver_time_entries_driver_clocked_in_at_idx
  on public.driver_time_entries (driver_id, clocked_in_at desc);
create unique index if not exists driver_time_entries_one_open_per_driver_idx
  on public.driver_time_entries (driver_id)
  where clocked_out_at is null;

alter table public.drivers enable row level security;
alter table public.plow_locations enable row level security;
alter table public.plow_job_history enable row level security;
alter table public.driver_time_entries enable row level security;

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

drop policy if exists "Authenticated dispatch users can manage drivers" on public.drivers;
drop policy if exists "Dispatchers can manage driver roster" on public.drivers;
drop policy if exists "Drivers can read their own roster entry" on public.drivers;
create policy "Dispatchers can manage driver roster"
  on public.drivers
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher')
  with check ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher');
create policy "Drivers can read their own roster entry"
  on public.drivers
  for select
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );

drop policy if exists "Authenticated dispatch users can manage plow locations" on public.plow_locations;
drop policy if exists "Dispatchers can manage plow locations" on public.plow_locations;
drop policy if exists "Drivers can read assigned plow locations" on public.plow_locations;
drop policy if exists "Drivers can update assigned plow locations" on public.plow_locations;
create policy "Dispatchers can manage plow locations"
  on public.plow_locations
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher')
  with check ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher');
create policy "Drivers can read assigned plow locations"
  on public.plow_locations
  for select
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and assigned_driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );
create policy "Drivers can update assigned plow locations"
  on public.plow_locations
  for update
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and assigned_driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  )
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and assigned_driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
    and (
      (status = 'plowed' and plowed_by_driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id'))
      or (status <> 'plowed' and plowed_by_driver_id is null)
    )
  );

drop policy if exists "Dispatchers can manage plow job history" on public.plow_job_history;
drop policy if exists "Users can read their own plow job history" on public.plow_job_history;
drop policy if exists "Users can add their own plow job history" on public.plow_job_history;
drop policy if exists "Users can update their own plow job history" on public.plow_job_history;
drop policy if exists "Users can undo their own plow job history" on public.plow_job_history;
create policy "Dispatchers can manage plow job history"
  on public.plow_job_history
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher')
  with check ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher');
create policy "Users can read their own plow job history"
  on public.plow_job_history
  for select
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );
create policy "Users can add their own plow job history"
  on public.plow_job_history
  for insert
  to authenticated
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );
create policy "Users can update their own plow job history"
  on public.plow_job_history
  for update
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  )
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );
create policy "Users can undo their own plow job history"
  on public.plow_job_history
  for delete
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );

drop policy if exists "Dispatchers can manage driver time entries" on public.driver_time_entries;
drop policy if exists "Drivers can read their own time entries" on public.driver_time_entries;
drop policy if exists "Drivers can add their own time entries" on public.driver_time_entries;
drop policy if exists "Drivers can update their own time entries" on public.driver_time_entries;
create policy "Dispatchers can manage driver time entries"
  on public.driver_time_entries
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher')
  with check ((auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'dispatcher');
create policy "Drivers can read their own time entries"
  on public.driver_time_entries
  for select
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );
create policy "Drivers can add their own time entries"
  on public.driver_time_entries
  for insert
  to authenticated
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );
create policy "Drivers can update their own time entries"
  on public.driver_time_entries
  for update
  to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  )
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'dispatch_role') = 'driver'
    and driver_id = (auth.jwt() -> 'app_metadata' ->> 'driver_id')
  );

grant select, insert, update, delete on public.drivers to authenticated;
grant select, insert, update, delete on public.plow_locations to authenticated;
grant select, insert, update, delete on public.plow_job_history to authenticated;
grant select, insert, update on public.driver_time_entries to authenticated;
revoke all on public.drivers from anon;
revoke all on public.plow_locations from anon;
revoke all on public.plow_job_history from anon;
revoke all on public.driver_time_entries from anon;

update public.plow_locations
set
  assigned_driver_id = null,
  status = case
    when assigned_driver_id not in ('driver-maya', 'driver-eli', 'driver-jordan')
      and status in ('assigned', 'in_progress') then 'unassigned'
    else status
  end,
  plowed_by_driver_id = case
    when plowed_by_driver_id not in ('driver-maya', 'driver-eli', 'driver-jordan') then null
    else plowed_by_driver_id
  end
where
  (assigned_driver_id is not null and assigned_driver_id not in ('driver-maya', 'driver-eli', 'driver-jordan'))
  or (plowed_by_driver_id is not null and plowed_by_driver_id not in ('driver-maya', 'driver-eli', 'driver-jordan'));

delete from public.drivers
where id not in ('driver-maya', 'driver-eli', 'driver-jordan');

insert into public.drivers (id, name, phone, active)
values
  ('driver-maya', 'Chase Fehling', '', true),
  ('driver-eli', 'Carrie Frazee', '', true),
  ('driver-jordan', 'Trapper Lewis', '', true)
on conflict (id) do update
set name = excluded.name, phone = excluded.phone, active = excluded.active;

insert into public.plow_locations (
  id, name, address, latitude, longitude, status, needs_salt, assigned_driver_id,
  notes, plow_started_at, plowed_at, plowed_by_driver_id
)
values
  ('loc-bomgaars', 'Bomgaars', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-eads-holding-dollar-tree', 'Eads Holding LLC (Dollar Tree)', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-tidal-wave-carwash', 'Tidal Wave Carwash', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-anytime-fitness', 'Anytime Fitness', '102 Sycamore Dr, Aurora IN 47001', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-verizon-plaza', 'Verizon Plaza "Shiv Plaza LLC"', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-dearborn-co-animal-clinic', 'Dearborn Co Animal Clinic', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-fortis-security-products', 'Fortis Security Products', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-indiana-treatment-center', 'Indiana Treatment Center', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-church-of-christ', 'Church of Christ', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-edward-jones-bank-tpra', 'Edward Jones Bank - TPRA LLC', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-koma-precision', 'Koma Precision INC', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-miami-fort-power-plant', 'Miami Fort Power Plant', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-ridgewood', 'Ridgewood', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null)
on conflict (id) do nothing;

insert into public.plow_job_history (
  id, location_id, location_name, address, driver_id, driver_name,
  plow_started_at, plowed_at, job_date
)
select
  'job-legacy-' || location.id || '-' || extract(epoch from location.plowed_at)::bigint::text,
  location.id,
  location.name,
  location.address,
  location.plowed_by_driver_id,
  coalesce(driver.name, 'Unassigned crew'),
  location.plow_started_at,
  location.plowed_at,
  (location.plowed_at at time zone 'America/Indiana/Indianapolis')::date
from public.plow_locations as location
left join public.drivers as driver on driver.id = location.plowed_by_driver_id
where location.status = 'plowed' and location.plowed_at is not null
on conflict (id) do nothing;

delete from public.plow_locations
where id in (
  'loc-downtown',
  'loc-city-hall',
  'loc-riverfront',
  'loc-school',
  'loc-clinic',
  'loc-us50'
);

do $$
begin
  alter publication supabase_realtime add table public.drivers;
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.plow_locations;
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.plow_job_history;
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.driver_time_entries;
exception
  when duplicate_object then null;
end
$$;

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.reset_completed_plow_jobs_daily()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  service_now timestamp without time zone;
begin
  service_now := timezone('America/Indiana/Indianapolis', clock_timestamp());

  if service_now::time >= time '23:59' then
    update public.plow_locations
    set
      status = case when assigned_driver_id is null then 'unassigned' else 'assigned' end,
      plow_started_at = null,
      plowed_at = null,
      plowed_by_driver_id = null
    where status = 'plowed';
  else
    update public.plow_locations
    set
      status = case when assigned_driver_id is null then 'unassigned' else 'assigned' end,
      plow_started_at = null,
      plowed_at = null,
      plowed_by_driver_id = null
    where status = 'plowed'
      and (
        plowed_at is null
        or (plowed_at at time zone 'America/Indiana/Indianapolis')::date < service_now::date
      );
  end if;
end;
$$;

revoke all on function public.reset_completed_plow_jobs_daily() from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname = 'plow-daily-rollover';

select cron.schedule(
  'plow-daily-rollover',
  '* * * * *',
  'select public.reset_completed_plow_jobs_daily();'
);
