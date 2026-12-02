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
  check (clocked_out_at is null or clocked_out_at >= clocked_in_at)
);

create index if not exists driver_time_entries_driver_clocked_in_at_idx
  on public.driver_time_entries (driver_id, clocked_in_at desc);
create unique index if not exists driver_time_entries_one_open_per_driver_idx
  on public.driver_time_entries (driver_id)
  where clocked_out_at is null;

alter table public.driver_time_entries enable row level security;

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

grant select, insert, update on public.driver_time_entries to authenticated;
revoke all on public.driver_time_entries from anon;

do $$
begin
  alter publication supabase_realtime add table public.driver_time_entries;
exception
  when duplicate_object then null;
end
$$;
