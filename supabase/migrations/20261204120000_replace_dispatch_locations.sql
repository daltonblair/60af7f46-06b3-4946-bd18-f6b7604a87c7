begin;

insert into public.plow_locations (
  id, name, address, latitude, longitude, status, needs_salt, assigned_driver_id,
  notes, plow_started_at, plowed_at, plowed_by_driver_id
)
values
  ('loc-bomgaars', 'Bomgaars', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-eads-holding-dollar-tree', 'Eads Holding LLC (Dollar Tree)', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-tidal-wave-carwash', 'Tidal Wave Carwash', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
  ('loc-anytime-fitness', 'Anytime Fitness', 'Address needed - verify before dispatch', 39.0582, -84.9019, 'unassigned', false, null, 'Add the verified street address and map pin before dispatch.', null, null, null),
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
where location.id in (
    'loc-downtown',
    'loc-city-hall',
    'loc-riverfront',
    'loc-school',
    'loc-clinic',
    'loc-us50'
  )
  and location.status = 'plowed'
  and location.plowed_at is not null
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

commit;
