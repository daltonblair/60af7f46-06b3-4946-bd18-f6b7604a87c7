alter table public.plow_locations
  add column if not exists needs_salt boolean not null default false;

alter table public.plow_locations
  add column if not exists plow_started_at timestamptz;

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
  alter publication supabase_realtime add table public.plow_job_history;
exception
  when duplicate_object then null;
end
$$;
