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
