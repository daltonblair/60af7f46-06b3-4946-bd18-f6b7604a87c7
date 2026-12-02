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
