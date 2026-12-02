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
assign locations and manage the driver roster. Driver View filters active
stops by driver and provides large completion controls;
drivers can start a stop and mark it plowed. Each location records the start
and completion timestamps; completion also records the driver, with an Undo
action for the latest completion. Use **New Day** to keep all locations while
resetting completed stops and their timestamps for the next day's work.
Completed stops also reset automatically at 11:59 PM Aurora time. In local
mode, the app performs this while open and catches up on the next launch if it
was closed at rollover. With Supabase, a scheduled database job performs the
reset even when nobody has the app open. The reset preserves driver assignments
and clears only the active completion status and timestamps; job history is
kept separately.

In Dispatcher View, use **Add location** to create a stop with its address,
site notes, and map coordinates. Select a location and use **Remove location**
to delete it after confirmation. These changes are saved locally and synced to
Supabase when configured.

## Supabase setup

1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql)
   in its SQL editor. This creates/updates the dispatch and job-history tables,
   enables realtime, seeds the sample roster, applies role-based row-level
   security, and schedules the daily rollover. For an existing project, run
   [`supabase/migrations/20261124_dispatch_roles_job_history.sql`](./supabase/migrations/20261124_dispatch_roles_job_history.sql)
   followed by
   [`supabase/migrations/20261202_daily_plow_rollover.sql`](./supabase/migrations/20261202_daily_plow_rollover.sql).
   These migrations apply security/history changes without resetting your
   driver roster or locations, then install the daily rollover job.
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
   driver accounts only receive their assigned stops and their own job history.
4. Copy `.env.example` to `.env`, then set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` from the project's API settings. Set the private
   `DISPATCHER_PASSWORD` value in the same file; do not use a `VITE_` prefix.
5. Restart `npm run dev` and sign in with the appropriate Supabase account.
   Dispatcher accounts must also enter the dispatcher password. Driver accounts
   remain limited to their assigned stops and their own job history.

The anon/publishable key is intended for browser use; table access is guarded
by row-level security. Never put a Supabase service-role key in a `VITE_`
variable. When cloud writes fail, changes remain in the browser's local queue
and can be retried from the sync notice.

The password endpoint runs in Vite development and preview servers only. A
static production host must provide an equivalent server-side authentication
endpoint and cookie before the Dispatcher View is protected there; a frontend-
only password check is intentionally not used. Keep Supabase RLS enabled for
shared deployments.

## Data layer

`src/types.ts` defines the `Driver`, `PlowLocation`, and `PlowJobHistory` entities.
`src/data/mockData.ts` provides the sample records, and
`src/data/localData.ts` reads and writes the local dispatch cache.
`src/data/supabaseData.ts` maps and syncs those records with Supabase, including
realtime updates and a retryable outbox. The History tab keeps a separate record
of each completed job, grouped by service date and location, newest dates first;
these records remain after **New Day** and automatic daily resets. The map
provider values in `.env.example` remain optional.

## Build

```sh
npm run build
npm run preview
```

Vercel Web Analytics is mounted from the React entry point. Enable Web Analytics
for the project in Vercel to view collected traffic.
