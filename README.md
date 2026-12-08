# Fehling Excavating - Plowing Services

A responsive snow-plow dispatch and completion tracker for Aurora, Indiana.
The regional service map covers Dearborn County, Indiana, Boone County,
Kentucky, and the Miami Fort power plant.

## Run locally

```sh
npm install
npm run dev
```

The app starts with sample drivers and service locations. Changes in local
demo mode are saved in the browser's local storage. Dispatcher View requires
the server-only `DISPATCHER_PASSWORD` in `.env`; Driver View and History remain
available without that password. The Vite server keeps the password out of the
browser bundle and issues a short-lived, HTTP-only session cookie.

With Supabase configured, authenticated dispatchers use Dispatcher View to
assign locations and manage the driver roster. In Driver View, select your
name (or use the driver account already signed in), clock in, then select
whether you are traveling, plowing, or salting, choose a job site, and select
the vehicle (Skid Steer, White Truck, Dump Truck, or Other). Other requires a
vehicle name. Changing activities, sites, or vehicles creates a new time-log
segment; ordinary clock-outs can be followed by another clock-in. At the end
of the day, **End shift & review** asks the driver to confirm today's entries
are accurate to their knowledge and records the confirmation. Clocked-in
drivers see their assigned stops and large completion controls; they can start a stop and
mark it plowed. Dispatcher View shows each employee's daily and weekly hours
plus the full clock-entry log. Select a week and download its Excel-compatible
CSV with filterable job, employee, equipment, and time columns. Move saved
weekly files into [`Weekly Reports/`](./Weekly%20Reports/) to archive them in
the repository. Each location records the start and completion timestamps;
completion also records the driver, with an Undo action for the latest
completion. Use **New Day** to keep all locations while unassigning every
driver and resetting the dispatch queue; completed-job history remains intact.
Completed stops also reset automatically at 11:59 PM Aurora time. In local
mode, the app performs this while open and catches up on the next launch if it
was closed at rollover. With Supabase, a scheduled database job performs the
reset even when nobody has the app open. The automatic rollover preserves
driver assignments and clears only the active completion status and timestamps.
The manual **New Day** action also clears all driver assignments and resets all
locations to unassigned; completed-job history is kept separately.

In Dispatcher View, use **Add location** to create a stop with its address,
site notes, and optional site image. Coordinates are looked up automatically
from the address using OpenStreetMap when you leave the address field, and can
still be adjusted manually. The address is sent to OpenStreetMap for lookup.
Select a location and choose **Edit location** to update those details or
replace its image.
Supported images are JPG, PNG, and WebP; they are resized and compressed before
being saved. Local mode keeps the compressed image in browser storage. With
Supabase, images are uploaded to the public `location-images` Storage bucket;
dispatcher-only policies control uploads, while bucket URLs are publicly
readable. Run the location-image migration on existing projects before using
cloud image uploads. Select **Remove location** to delete a stop after
confirmation. Dispatchers can assign drivers and edit locations; job progress,
including starting and completing stops, is controlled from Driver View. These
changes are saved locally and synced to Supabase when configured.

## Supabase setup

1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql)
   in its SQL editor. This creates/updates the dispatch, job-history, and
   driver-time tables,
   enables realtime, seeds the sample roster, applies role-based row-level
   security, and schedules the daily rollover. For an existing project, run
   [`supabase/migrations/20261124_dispatch_roles_job_history.sql`](./supabase/migrations/20261124_dispatch_roles_job_history.sql)
   followed by
   [`supabase/migrations/20261202_daily_plow_rollover.sql`](./supabase/migrations/20261202_daily_plow_rollover.sql)
   and
   [`supabase/migrations/20261202152400_driver_time_tracking.sql`](./supabase/migrations/20261202152400_driver_time_tracking.sql),
   then
   [`supabase/migrations/20261202153500_driver_vehicle_and_review.sql`](./supabase/migrations/20261202153500_driver_vehicle_and_review.sql).
   For an existing project, also run
   [`supabase/migrations/20261204120000_replace_dispatch_locations.sql`](./supabase/migrations/20261204120000_replace_dispatch_locations.sql)
   to replace the old sample stops while preserving completed-job history.
   Run
   [`supabase/migrations/20261207180000_location_images.sql`](./supabase/migrations/20261207180000_location_images.sql)
   to add the location image field, create the Storage bucket, and apply upload
   policies. Run
   [`supabase/migrations/20261207190000_update_anytime_fitness_address.sql`](./supabase/migrations/20261207190000_update_anytime_fitness_address.sql)
   to update the Anytime Fitness address.
   The earlier migrations apply security/history changes without resetting
   your driver roster or locations, install the daily rollover job, and add
   driver time, vehicle, and end-of-day review fields.
2. Create dispatcher and driver accounts in Supabase Authentication.
   Set the dispatcher account's password there; the password is handled by
   Supabase Auth and is never embedded in the frontend.
3. Assign roles using the Supabase SQL editor. Set the dispatcher email, or
   link each driver account to its roster ID:

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
     || jsonb_build_object('dispatch_role', 'dispatcher')
   where email = 'dispatcher@example.com';

   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
     || jsonb_build_object('dispatch_role', 'driver', 'driver_id', 'driver-maya')
   where email = 'chase@example.com';
   ```

   Use `driver-eli` or `driver-jordan` for the other seeded drivers. Sign out
   and back in after changing roles. Dispatcher accounts can access dispatch;
   driver accounts only receive their assigned stops, their own job history,
   and their own time entries.
4. Copy `.env.example` to `.env`, then set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` from the project's API settings. Set the private
   `DISPATCHER_PASSWORD` value in the same file; do not use a `VITE_` prefix.
5. Restart `npm run dev` and sign in with the appropriate Supabase account.
   Dispatcher accounts must also enter the dispatcher password. Driver accounts
   remain limited to their assigned stops, job history, and time entries.

The anon/publishable key is intended for browser use; table access is guarded
by row-level security. Never put a Supabase service-role key in a `VITE_`
variable. When cloud writes fail, changes remain in the browser's local queue
and can be retried from the sync notice.

The password endpoint runs in Vite development and preview servers. Vercel
deployments use the server-side function in `api/dispatcher-session.ts`; add
`DISPATCHER_PASSWORD` to the project's Environment Variables for every
deployment environment and redeploy. Optionally set a private
`DISPATCHER_SESSION_SECRET` to keep cookie signing independent from the
password. Never prefix either value with `VITE_`. Other static production hosts
must provide an equivalent server-side authentication endpoint and cookie; a
frontend-only password check is intentionally not used. Keep Supabase RLS
enabled for shared deployments.

## Data layer

`src/types.ts` defines the `Driver`, `PlowLocation`, `PlowJobHistory`, and
`DriverTimeEntry` entities, including activity, vehicle, and end-of-day review
details.
`src/data/mockData.ts` provides the sample records, and
`src/data/localData.ts` reads and writes the local dispatch cache.
`src/data/supabaseData.ts` maps and syncs those records with Supabase, including
realtime updates and a retryable outbox. Driver hours use Aurora local time and
the dispatcher totals use a Sunday-to-Saturday week. The History tab keeps a separate record
of each completed job, grouped by service date and location, newest dates first;
these records remain after **New Day** and automatic daily resets. The map
provider values in `.env.example` remain optional.

The weekly Excel-compatible CSV can also be exported automatically by the
Windows Task Scheduler task **Fehling Weekly Dispatch CSV**. It runs Mondays at
12:05 AM Eastern time and saves the previous Sunday-to-Saturday report as
`Fehling_Weekly_Report_<week-ending-date>.csv` in `D:\Fehling\CSV Reports`.
It does not overwrite an existing report. The task requires this Windows user
to be signed in, the computer to be on, and Supabase to be reachable; missed
runs are retried when the task becomes available. It reads Supabase using the
local `SUPABASE_SERVICE_ROLE_KEY` in `.env` for read-only report queries. Keep
that key private and out of the frontend bundle and source control. To run an
export manually:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\export-weekly-report.ps1
```

The sample locations have placeholder addresses and share an approximate
Aurora map-center pin until their actual addresses and coordinates are entered.
Verify each address and pin before dispatching drivers.

## Build

```sh
npm run build
npm run preview
```

Vercel Web Analytics is mounted from the React entry point. Enable Web Analytics
for the project in Vercel to view collected traffic.
