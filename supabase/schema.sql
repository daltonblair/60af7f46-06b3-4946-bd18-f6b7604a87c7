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

alter table public.plow_locations
  add column if not exists needs_salt boolean not null default false;

alter table public.plow_locations
  add column if not exists plow_started_at timestamptz;

create index if not exists plow_locations_assigned_driver_id_idx
  on public.plow_locations (assigned_driver_id);
create index if not exists plow_job_history_job_date_idx
  on public.plow_job_history (job_date desc, plowed_at desc);
create index if not exists plow_job_history_driver_id_idx
  on public.plow_job_history (driver_id);

alter table public.drivers enable row level security;
alter table public.plow_locations enable row level security;
alter table public.plow_job_history enable row level security;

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

grant select, insert, update, delete on public.drivers to authenticated;
grant select, insert, update, delete on public.plow_locations to authenticated;
grant select, insert, update, delete on public.plow_job_history to authenticated;
revoke all on public.drivers from anon;
revoke all on public.plow_locations from anon;
revoke all on public.plow_job_history from anon;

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
  id, name, address, latitude, longitude, status, assigned_driver_id,
  notes, plow_started_at, plowed_at, plowed_by_driver_id
)
values
  (
    'loc-downtown', 'Downtown Aurora', 'Main Street & 2nd Street, Aurora, IN',
    39.0582, -84.9019, 'in_progress', 'driver-maya',
    'Prioritize sidewalks and the library entrance.', now() - interval '16 minutes', null, null
  ),
  (
    'loc-city-hall', 'Aurora City Hall', '235 Main Street, Aurora, IN',
    39.0572, -84.9012, 'assigned', 'driver-eli',
    'Clear front parking spaces before 7 AM.', null, null, null
  ),
  (
    'loc-riverfront', 'Riverfront Park', 'Westside Drive, Aurora, IN',
    39.061, -84.9051, 'unassigned', null,
    'Watch for drifting near the river trail.', null, null, null
  ),
  (
    'loc-school', 'South Dearborn Campus', '5770 Highlander Place, Aurora, IN',
    39.0761, -84.9175, 'plowed', 'driver-jordan',
    'Bus loop and north lot are clear.', now() - interval '52 minutes',
    now() - interval '28 minutes', 'driver-jordan'
  ),
  (
    'loc-clinic', 'Community Health Center', '100 Industrial Drive, Aurora, IN',
    39.0518, -84.8926, 'unassigned', null,
    'Keep the patient drop-off lane open.', null, null, null
  ),
  (
    'loc-us50', 'US-50 Service Corridor', 'US-50 & Sunnyside Avenue, Aurora, IN',
    39.0448, -84.9086, 'assigned', 'driver-eli',
    'Check the west entrance for packed snow.', null, null, null
  )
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
