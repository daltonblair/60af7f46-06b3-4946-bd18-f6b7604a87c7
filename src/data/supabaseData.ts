import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { saveDispatchData } from './localData';
import { supabaseClient } from './supabaseClient';
import type { DispatchData, Driver, DriverTimeEntry, PlowJobHistory, PlowLocation } from '../types';

const QUEUE_KEY = 'aurora-snow-ops:sync-queue-v1';
const REPLACED_SAMPLE_LOCATION_IDS = new Set([
  'loc-downtown',
  'loc-city-hall',
  'loc-riverfront',
  'loc-school',
  'loc-clinic',
  'loc-us50',
]);

interface DriverRow {
  id: string;
  name: string;
  phone: string;
  active: boolean;
}

interface PlowLocationRow {
  id: string;
  name: string;
  address: string;
  image_url?: string | null;
  latitude: number;
  longitude: number;
  status: PlowLocation['status'];
  needs_salt: boolean;
  assigned_driver_id: string | null;
  notes: string;
  plow_started_at: string | null;
  plowed_at: string | null;
  plowed_by_driver_id: string | null;
}

interface PlowJobHistoryRow {
  id: string;
  location_id: string;
  location_name: string;
  address: string;
  driver_id: string | null;
  driver_name: string;
  plow_started_at: string | null;
  plowed_at: string;
  job_date: string;
}

interface DriverTimeEntryRow {
  id: string;
  driver_id: string;
  driver_name: string;
  clocked_in_at: string;
  clocked_out_at: string | null;
  activity_codes: DriverTimeEntry['activities'];
  location_id: string | null;
  location_name: string | null;
  vehicle: DriverTimeEntry['vehicle'];
  vehicle_other: string | null;
  review_confirmed_at: string | null;
  review_service_date: string | null;
}

type PendingChange =
  | { table: 'drivers'; row: DriverRow; version: string }
  | { table: 'plow_locations'; row: PlowLocationRow; version: string }
  | { table: 'plow_job_history'; row: PlowJobHistoryRow; version: string }
  | { table: 'driver_time_entries'; row: DriverTimeEntryRow; version: string }
  | { table: 'drivers' | 'plow_locations' | 'plow_job_history' | 'driver_time_entries'; deleted: true; id: string; version: string };

export type DispatchRealtimeChange =
  | { table: 'drivers'; event: 'INSERT' | 'UPDATE'; driver: Driver }
  | { table: 'drivers'; event: 'DELETE'; id: string }
  | { table: 'plow_locations'; event: 'INSERT' | 'UPDATE'; location: PlowLocation }
  | { table: 'plow_locations'; event: 'DELETE'; id: string }
  | { table: 'plow_job_history'; event: 'INSERT' | 'UPDATE'; history: PlowJobHistory }
  | { table: 'plow_job_history'; event: 'DELETE'; id: string }
  | { table: 'driver_time_entries'; event: 'INSERT' | 'UPDATE'; timeEntry: DriverTimeEntry }
  | { table: 'driver_time_entries'; event: 'DELETE'; id: string };

const LOCATION_SELECT_WITH_IMAGE =
  'id,name,address,image_url,latitude,longitude,status,needs_salt,assigned_driver_id,notes,plow_started_at,plowed_at,plowed_by_driver_id';
const LOCATION_SELECT_WITHOUT_IMAGE =
  'id,name,address,latitude,longitude,status,needs_salt,assigned_driver_id,notes,plow_started_at,plowed_at,plowed_by_driver_id';
let locationImageColumnAvailable: boolean | null = null;

export function getLocationImageSyncWarning(): string {
  return locationImageColumnAvailable === false
    ? 'Cloud data is syncing, but location images will not sync until the location-image migration is applied in Supabase.'
    : '';
}

function isMissingLocationImageColumn(error: { code?: string; message?: string; details?: string; hint?: string }): boolean {
  const message = [error.message, error.details, error.hint].filter(Boolean).join(' ').toLowerCase();
  return message.includes('image_url') && (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /does not exist|could not find|schema cache|not found/.test(message)
  );
}

function omitLocationImageUrl(row: PlowLocationRow): Omit<PlowLocationRow, 'image_url'> {
  const rowWithoutImage = { ...row };
  delete rowWithoutImage.image_url;
  return rowWithoutImage;
}

function toDriverRow(driver: Driver): DriverRow {
  return { ...driver };
}

function fromDriverRow(row: DriverRow): Driver {
  return { id: row.id, name: row.name, phone: row.phone, active: row.active };
}

function toLocationRow(location: PlowLocation): PlowLocationRow {
  const row: PlowLocationRow = {
    id: location.id,
    name: location.name,
    address: location.address,
    latitude: location.latitude,
    longitude: location.longitude,
    status: location.status,
    needs_salt: location.needsSalt,
    assigned_driver_id: location.assignedDriverId,
    notes: location.notes,
    plow_started_at: location.plowStartedAt,
    plowed_at: location.plowedAt,
    plowed_by_driver_id: location.plowedByDriverId,
  };
  if (locationImageColumnAvailable !== false) row.image_url = location.imageUrl;
  return row;
}

function fromLocationRow(row: PlowLocationRow): PlowLocation {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    imageUrl: row.image_url ?? null,
    latitude: row.latitude,
    longitude: row.longitude,
    status: row.status,
    needsSalt: row.needs_salt ?? false,
    assignedDriverId: row.assigned_driver_id,
    notes: row.notes,
    plowStartedAt: row.plow_started_at ?? null,
    plowedAt: row.plowed_at,
    plowedByDriverId: row.plowed_by_driver_id,
  };
}

function toHistoryRow(history: PlowJobHistory): PlowJobHistoryRow {
  return {
    id: history.id,
    location_id: history.locationId,
    location_name: history.locationName,
    address: history.address,
    driver_id: history.driverId,
    driver_name: history.driverName,
    plow_started_at: history.plowStartedAt,
    plowed_at: history.plowedAt,
    job_date: history.jobDate,
  };
}

function fromHistoryRow(row: PlowJobHistoryRow): PlowJobHistory {
  return {
    id: row.id,
    locationId: row.location_id,
    locationName: row.location_name,
    address: row.address,
    driverId: row.driver_id,
    driverName: row.driver_name,
    plowStartedAt: row.plow_started_at,
    plowedAt: row.plowed_at,
    jobDate: row.job_date,
  };
}

function toDriverTimeEntryRow(entry: DriverTimeEntry): DriverTimeEntryRow {
  return {
    id: entry.id,
    driver_id: entry.driverId,
    driver_name: entry.driverName,
    clocked_in_at: entry.clockedInAt,
    clocked_out_at: entry.clockedOutAt,
    activity_codes: entry.activities,
    location_id: entry.locationId,
    location_name: entry.locationName,
    vehicle: entry.vehicle,
    vehicle_other: entry.vehicleOther,
    review_confirmed_at: entry.reviewConfirmedAt,
    review_service_date: entry.reviewServiceDate,
  };
}

function fromDriverTimeEntryRow(row: DriverTimeEntryRow): DriverTimeEntry {
  return {
    id: row.id,
    driverId: row.driver_id,
    driverName: row.driver_name,
    clockedInAt: row.clocked_in_at,
    clockedOutAt: row.clocked_out_at,
    activities: row.activity_codes,
    locationId: row.location_id,
    locationName: row.location_name,
    vehicle: row.vehicle ?? null,
    vehicleOther: row.vehicle_other ?? null,
    reviewConfirmedAt: row.review_confirmed_at ?? null,
    reviewServiceDate: row.review_service_date ?? null,
  };
}

function createVersion(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function isPendingChange(value: unknown): value is PendingChange {
  if (!value || typeof value !== 'object') return false;
  const change = value as Record<string, unknown>;
  if (typeof change.version !== 'string') return false;
  if (change.deleted === true) {
    return (
      (change.table === 'drivers' || change.table === 'plow_locations' || change.table === 'plow_job_history' || change.table === 'driver_time_entries') &&
      typeof change.id === 'string'
    );
  }
  if (!change.row || typeof change.row !== 'object') return false;
  const row = change.row as Record<string, unknown>;
  if (typeof row.id !== 'string') return false;

  if (change.table === 'drivers') {
    return (
      typeof row.name === 'string' &&
      typeof row.phone === 'string' &&
      typeof row.active === 'boolean'
    );
  }
  if (change.table === 'plow_job_history') {
    return (
      typeof row.location_id === 'string' &&
      typeof row.location_name === 'string' &&
      typeof row.address === 'string' &&
      (typeof row.driver_id === 'string' || row.driver_id === null) &&
      typeof row.driver_name === 'string' &&
      (typeof row.plow_started_at === 'string' || row.plow_started_at === null) &&
      typeof row.plowed_at === 'string' &&
      typeof row.job_date === 'string'
    );
  }
  if (change.table === 'driver_time_entries') {
    if (
      typeof row.driver_id !== 'string' ||
      typeof row.driver_name !== 'string' ||
      typeof row.clocked_in_at !== 'string' ||
      (typeof row.clocked_out_at !== 'string' && row.clocked_out_at !== null) ||
      !Array.isArray(row.activity_codes) ||
      !row.activity_codes.every((activity) =>
        activity === 'traveling_to_site' || activity === 'plowing' || activity === 'salting',
      ) ||
      (typeof row.location_id !== 'string' && row.location_id !== null) ||
      (typeof row.location_name !== 'string' && row.location_name !== null) ||
      (row.vehicle !== undefined && row.vehicle !== null &&
        row.vehicle !== 'skid_steer' && row.vehicle !== 'white_truck' &&
        row.vehicle !== 'dump_truck' && row.vehicle !== 'other') ||
      (row.vehicle_other !== undefined && row.vehicle_other !== null && typeof row.vehicle_other !== 'string') ||
      (row.review_confirmed_at !== undefined && row.review_confirmed_at !== null &&
        (typeof row.review_confirmed_at !== 'string' || !Number.isFinite(Date.parse(row.review_confirmed_at)))) ||
      (row.review_service_date !== undefined && row.review_service_date !== null &&
        (typeof row.review_service_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.review_service_date)))
    ) {
      return false;
    }

    const clockedInAt = Date.parse(row.clocked_in_at);
    const clockedOutAt = row.clocked_out_at === null ? null : Date.parse(row.clocked_out_at);
    const hasReviewTime = typeof row.review_confirmed_at === 'string';
    const hasReviewDate = typeof row.review_service_date === 'string';
    return (
      Number.isFinite(clockedInAt) &&
      (clockedOutAt === null || (Number.isFinite(clockedOutAt) && clockedOutAt >= clockedInAt)) &&
      (row.vehicle !== 'other' ||
        typeof row.vehicle_other === 'string' && row.vehicle_other.trim().length > 0) &&
      (hasReviewTime === hasReviewDate) &&
      (!hasReviewTime || clockedOutAt !== null)
    );
  }
  return (
    change.table === 'plow_locations' &&
    typeof row.name === 'string' &&
    typeof row.address === 'string' &&
    (typeof row.image_url === 'string' || row.image_url === null || row.image_url === undefined) &&
    typeof row.latitude === 'number' &&
    typeof row.longitude === 'number' &&
    typeof row.status === 'string' &&
    (typeof row.needs_salt === 'boolean' || row.needs_salt === undefined) &&
    (typeof row.assigned_driver_id === 'string' || row.assigned_driver_id === null) &&
    typeof row.notes === 'string' &&
    (typeof row.plow_started_at === 'string' || row.plow_started_at === null || row.plow_started_at === undefined) &&
    (typeof row.plowed_at === 'string' || row.plowed_at === null) &&
    (typeof row.plowed_by_driver_id === 'string' || row.plowed_by_driver_id === null)
  );
}

function readQueue(): PendingChange[] {
  const saved = window.localStorage.getItem(QUEUE_KEY);
  if (!saved) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error('The saved sync queue is unreadable. Keep this browser data and contact your administrator.');
  }
  if (!Array.isArray(parsed) || !parsed.every(isPendingChange)) {
    throw new Error('The saved sync queue has an invalid shape. Keep this browser data and contact your administrator.');
  }
  const queue = parsed.map((change) => {
    if ('deleted' in change) {
      return change;
    }
    if (change.table === 'plow_locations') {
      return {
        ...change,
        row: {
          ...change.row,
          needs_salt: change.row.needs_salt ?? false,
          plow_started_at: change.row.plow_started_at ?? null,
        },
      };
    }
    if (change.table === 'driver_time_entries') {
      return {
        ...change,
        row: {
          ...change.row,
          vehicle: change.row.vehicle ?? null,
          vehicle_other: change.row.vehicle_other ?? null,
          review_confirmed_at: change.row.review_confirmed_at ?? null,
          review_service_date: change.row.review_service_date ?? null,
        },
      };
    }
    return change;
  });
  const currentQueue = queue.filter(
    (change) => change.table !== 'plow_locations' || !REPLACED_SAMPLE_LOCATION_IDS.has(getChangeId(change)),
  );
  if (currentQueue.length !== queue.length) writeQueue(currentQueue);
  return currentQueue;
}

function writeQueue(queue: PendingChange[]): void {
  if (queue.length === 0) {
    window.localStorage.removeItem(QUEUE_KEY);
  } else {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  }
}

export function getPendingChangeCount(): number {
  return readQueue().length;
}

function getChangeId(change: PendingChange): string {
  return 'deleted' in change ? change.id : change.row.id;
}

function hasPendingChange(table: PendingChange['table'], id: string): boolean {
  return readQueue().some((change) => change.table === table && getChangeId(change) === id);
}

function mergePendingChanges(data: DispatchData, queue: PendingChange[]): DispatchData {
  let drivers = data.drivers;
  let locations = data.locations;
  let history = data.history;
  let timeEntries = data.timeEntries;

  for (const change of queue) {
    if ('deleted' in change) {
      if (change.table === 'drivers') {
        drivers = drivers.filter((item) => item.id !== change.id);
      } else {
        if (change.table === 'plow_locations') {
          locations = locations.filter((item) => item.id !== change.id);
        } else if (change.table === 'plow_job_history') {
          history = history.filter((item) => item.id !== change.id);
        } else {
          timeEntries = timeEntries.filter((item) => item.id !== change.id);
        }
      }
      continue;
    }

    if (change.table === 'drivers') {
      const driver = fromDriverRow(change.row);
      drivers = [...drivers.filter((item) => item.id !== driver.id), driver];
    } else if (change.table === 'plow_locations') {
      const location = fromLocationRow(change.row);
      locations = [...locations.filter((item) => item.id !== location.id), location];
    } else if (change.table === 'plow_job_history') {
      const item = fromHistoryRow(change.row);
      history = [...history.filter((entry) => entry.id !== item.id), item];
    } else {
      const item = fromDriverTimeEntryRow(change.row);
      timeEntries = [...timeEntries.filter((entry) => entry.id !== item.id), item];
    }
  }

  return { drivers, locations, history, timeEntries };
}

export async function loadSupabaseDispatchData(): Promise<DispatchData> {
  if (!supabaseClient) throw new Error('Supabase is not configured.');

  const [driversResult, initialLocationsResult, historyResult, timeEntriesResult] = await Promise.all([
    supabaseClient.from('drivers').select('id,name,phone,active').order('name'),
    supabaseClient
      .from('plow_locations')
      .select(LOCATION_SELECT_WITH_IMAGE)
      .order('name'),
    supabaseClient
      .from('plow_job_history')
      .select('id,location_id,location_name,address,driver_id,driver_name,plow_started_at,plowed_at,job_date')
      .order('plowed_at', { ascending: false }),
    supabaseClient
      .from('driver_time_entries')
      .select('id,driver_id,driver_name,clocked_in_at,clocked_out_at,activity_codes,location_id,location_name,vehicle,vehicle_other,review_confirmed_at,review_service_date')
      .order('clocked_in_at'),
  ]);
  if (driversResult.error) throw driversResult.error;
  let locationRows: PlowLocationRow[];
  if (initialLocationsResult.error && isMissingLocationImageColumn(initialLocationsResult.error)) {
    locationImageColumnAvailable = false;
    const fallbackLocationsResult = await supabaseClient
      .from('plow_locations')
      .select(LOCATION_SELECT_WITHOUT_IMAGE)
      .order('name');
    if (fallbackLocationsResult.error) throw fallbackLocationsResult.error;
    locationRows = fallbackLocationsResult.data ?? [];
  } else if (initialLocationsResult.error) {
    throw initialLocationsResult.error;
  } else {
    locationImageColumnAvailable = true;
    locationRows = initialLocationsResult.data ?? [];
  }
  if (historyResult.error) throw historyResult.error;
  if (timeEntriesResult.error) throw timeEntriesResult.error;

  const remoteData: DispatchData = {
    drivers: (driversResult.data ?? []).map((row) => fromDriverRow(row as DriverRow)),
    locations: locationRows.map((row) => fromLocationRow(row as PlowLocationRow)),
    history: (historyResult.data ?? []).map((row) => fromHistoryRow(row as PlowJobHistoryRow)),
    timeEntries: (timeEntriesResult.data ?? []).map((row) => fromDriverTimeEntryRow(row as DriverTimeEntryRow)),
  };
  const mergedData = mergePendingChanges(remoteData, readQueue());
  saveDispatchData(mergedData);
  return mergedData;
}

let flushPromise: Promise<void> | null = null;

export function flushPendingChanges(): Promise<void> {
  if (!supabaseClient) return Promise.resolve();
  if (flushPromise) return flushPromise;

  flushPromise = (async () => {
    while (true) {
      const [change] = readQueue();
      if (!change) return;

      let result;
      if ('deleted' in change) {
        result = change.table === 'drivers'
          ? await supabaseClient.from('drivers').delete().eq('id', change.id)
          : change.table === 'plow_locations'
            ? await supabaseClient.from('plow_locations').delete().eq('id', change.id)
            : change.table === 'plow_job_history'
              ? await supabaseClient.from('plow_job_history').delete().eq('id', change.id)
              : await supabaseClient.from('driver_time_entries').delete().eq('id', change.id);
      } else if (change.table === 'drivers') {
        result = await supabaseClient.from('drivers').upsert(change.row);
      } else if (change.table === 'plow_locations') {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (session?.user.app_metadata.dispatch_role === 'driver') {
          const updateResult = await supabaseClient
            .from('plow_locations')
            .update({
              status: change.row.status,
              plow_started_at: change.row.plow_started_at,
              plowed_at: change.row.plowed_at,
              plowed_by_driver_id: change.row.plowed_by_driver_id,
            })
            .eq('id', change.row.id)
            .select('id');
          if (!updateResult.error && updateResult.data.length === 0) {
            throw new Error('You are no longer assigned to this stop; the update remains queued.');
          }
          result = updateResult;
        } else {
          const row = locationImageColumnAvailable === false
            ? omitLocationImageUrl(change.row)
            : change.row;
          result = await supabaseClient.from('plow_locations').upsert(row);
        }
      } else if (change.table === 'plow_job_history') {
        result = await supabaseClient.from('plow_job_history').upsert(change.row);
      } else {
        result = await supabaseClient.from('driver_time_entries').upsert(change.row);
      }
      if (result.error) throw result.error;

      const remaining = readQueue().filter(
        (pending) =>
          pending.table !== change.table ||
          getChangeId(pending) !== getChangeId(change) ||
          pending.version !== change.version,
      );
      writeQueue(remaining);
    }
  })().finally(() => {
    flushPromise = null;
  });

  return flushPromise;
}

export async function saveDispatchChanges(next: DispatchData, previous: DispatchData): Promise<void> {
  saveDispatchData(next);
  if (!supabaseClient) return;

  const queue = readQueue();
  const changes: PendingChange[] = [];

  for (const driver of next.drivers) {
    const previousDriver = previous.drivers.find((item) => item.id === driver.id);
    if (!previousDriver || JSON.stringify(previousDriver) !== JSON.stringify(driver)) {
      changes.push({ table: 'drivers', row: toDriverRow(driver), version: createVersion() });
    }
  }
  for (const location of next.locations) {
    const previousLocation = previous.locations.find((item) => item.id === location.id);
    if (!previousLocation || JSON.stringify(previousLocation) !== JSON.stringify(location)) {
      changes.push({ table: 'plow_locations', row: toLocationRow(location), version: createVersion() });
    }
  }
  for (const location of previous.locations) {
    if (!next.locations.some((item) => item.id === location.id)) {
      changes.push({
        table: 'plow_locations',
        deleted: true,
        id: location.id,
        version: createVersion(),
      });
    }
  }
  for (const item of next.history) {
    const previousItem = previous.history.find((entry) => entry.id === item.id);
    if (!previousItem || JSON.stringify(previousItem) !== JSON.stringify(item)) {
      changes.push({ table: 'plow_job_history', row: toHistoryRow(item), version: createVersion() });
    }
  }
  for (const item of previous.history) {
    if (!next.history.some((entry) => entry.id === item.id)) {
      changes.push({
        table: 'plow_job_history',
        deleted: true,
        id: item.id,
        version: createVersion(),
      });
    }
  }
  for (const entry of next.timeEntries) {
    const previousEntry = previous.timeEntries.find((item) => item.id === entry.id);
    if (!previousEntry || JSON.stringify(previousEntry) !== JSON.stringify(entry)) {
      changes.push({ table: 'driver_time_entries', row: toDriverTimeEntryRow(entry), version: createVersion() });
    }
  }

  const updatedQueue = [...queue];
  for (const change of changes) {
    const existingIndex = updatedQueue.findIndex(
      (pending) => pending.table === change.table && getChangeId(pending) === getChangeId(change),
    );
    if (existingIndex === -1) updatedQueue.push(change);
    else updatedQueue[existingIndex] = change;
  }
  writeQueue(updatedQueue);
  await flushPendingChanges();
}

function handleRealtimeChange(
  table: PendingChange['table'],
  payload: RealtimePostgresChangesPayload<Record<string, unknown>>,
  onChange: (change: DispatchRealtimeChange) => void,
): void {
  const row = (payload.eventType === 'DELETE' ? payload.old : payload.new) as Record<string, unknown>;
  if (typeof row.id !== 'string' || hasPendingChange(table, row.id)) return;

  if (table === 'drivers') {
    if (payload.eventType === 'DELETE') {
      onChange({ table, event: 'DELETE', id: row.id });
    } else {
      onChange({ table, event: payload.eventType, driver: fromDriverRow(row as unknown as DriverRow) });
    }
  } else if (payload.eventType === 'DELETE') {
    onChange({ table, event: 'DELETE', id: row.id });
  } else if (table === 'plow_locations') {
    onChange({ table, event: payload.eventType, location: fromLocationRow(row as unknown as PlowLocationRow) });
  } else if (table === 'plow_job_history') {
    onChange({ table, event: payload.eventType, history: fromHistoryRow(row as unknown as PlowJobHistoryRow) });
  } else {
    onChange({
      table,
      event: payload.eventType,
      timeEntry: fromDriverTimeEntryRow(row as unknown as DriverTimeEntryRow),
    });
  }
}

export function subscribeToDispatchChanges(
  onChange: (change: DispatchRealtimeChange) => void,
  onConnectionError: (error: Error) => void,
): () => void {
  if (!supabaseClient) return () => {};

  const client = supabaseClient;
  const channel = client
    .channel('aurora-dispatch-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'drivers' },
      (payload) => handleRealtimeChange('drivers', payload, onChange),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'plow_locations' },
      (payload) => handleRealtimeChange('plow_locations', payload, onChange),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'plow_job_history' },
      (payload) => handleRealtimeChange('plow_job_history', payload, onChange),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'driver_time_entries' },
      (payload) => handleRealtimeChange('driver_time_entries', payload, onChange),
    )
    .subscribe((status, error) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        onConnectionError(error ?? new Error(`Realtime connection ${status.toLowerCase()}.`));
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
}

export function applyRealtimeChange(data: DispatchData, change: DispatchRealtimeChange): DispatchData {
  if (change.table === 'drivers') {
    if (change.event === 'DELETE') {
      return { ...data, drivers: data.drivers.filter((driver) => driver.id !== change.id) };
    }
    return {
      ...data,
      drivers: [...data.drivers.filter((driver) => driver.id !== change.driver.id), change.driver],
    };
  }

  if (change.table === 'plow_job_history') {
    if (change.event === 'DELETE') {
      return { ...data, history: data.history.filter((item) => item.id !== change.id) };
    }
    return {
      ...data,
      history: [...data.history.filter((item) => item.id !== change.history.id), change.history],
    };
  }

  if (change.table === 'driver_time_entries') {
    if (change.event === 'DELETE') {
      return { ...data, timeEntries: data.timeEntries.filter((entry) => entry.id !== change.id) };
    }
    return {
      ...data,
      timeEntries: [...data.timeEntries.filter((entry) => entry.id !== change.timeEntry.id), change.timeEntry],
    };
  }

  if (change.event === 'DELETE') {
    return { ...data, locations: data.locations.filter((location) => location.id !== change.id) };
  }
  return {
    ...data,
    locations: [...data.locations.filter((location) => location.id !== change.location.id), change.location],
  };
}
