import { createSampleData, SAMPLE_DRIVERS } from './mockData';
import { getServiceDate } from './dailyReset';
import type { DispatchData, PlowJobHistory, PlowLocation, PlowStatus } from '../types';

const STORAGE_KEY = 'aurora-snow-ops:dispatch-v1';
const DRIVER_ROSTER_VERSION_KEY = 'aurora-snow-ops:driver-roster-version';
const DRIVER_ROSTER_VERSION = '2';
const STATUSES: PlowStatus[] = ['unassigned', 'assigned', 'in_progress', 'plowed'];

function isPlowJobHistory(value: unknown): value is PlowJobHistory {
  if (!value || typeof value !== 'object') return false;
  const history = value as Record<string, unknown>;
  return (
    typeof history.id === 'string' &&
    typeof history.locationId === 'string' &&
    typeof history.locationName === 'string' &&
    typeof history.address === 'string' &&
    (typeof history.driverId === 'string' || history.driverId === null) &&
    typeof history.driverName === 'string' &&
    (typeof history.plowStartedAt === 'string' || history.plowStartedAt === null) &&
    typeof history.plowedAt === 'string' &&
    typeof history.jobDate === 'string'
  );
}

function isPlowLocation(value: unknown): value is PlowLocation {
  if (!value || typeof value !== 'object') return false;
  const location = value as Record<string, unknown>;
  return (
    typeof location.id === 'string' &&
    typeof location.name === 'string' &&
    typeof location.address === 'string' &&
    typeof location.latitude === 'number' &&
    typeof location.longitude === 'number' &&
    typeof location.status === 'string' &&
    STATUSES.includes(location.status as PlowStatus) &&
    (typeof location.needsSalt === 'boolean' || location.needsSalt === undefined) &&
    (typeof location.assignedDriverId === 'string' || location.assignedDriverId === null) &&
    typeof location.notes === 'string' &&
    (typeof location.plowStartedAt === 'string' || location.plowStartedAt === null || location.plowStartedAt === undefined) &&
    (typeof location.plowedAt === 'string' || location.plowedAt === null) &&
    (typeof location.plowedByDriverId === 'string' || location.plowedByDriverId === null)
  );
}

function isDispatchData(value: unknown): value is DispatchData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return (
    Array.isArray(data.drivers) &&
    data.drivers.every(
      (driver: unknown) =>
        !!driver &&
        typeof driver === 'object' &&
        typeof (driver as Record<string, unknown>).id === 'string' &&
        typeof (driver as Record<string, unknown>).name === 'string' &&
        typeof (driver as Record<string, unknown>).phone === 'string' &&
        typeof (driver as Record<string, unknown>).active === 'boolean',
    ) &&
    Array.isArray(data.locations) &&
    data.locations.every(isPlowLocation) &&
    (data.history === undefined || (Array.isArray(data.history) && data.history.every(isPlowJobHistory)))
  );
}

function replaceSampleDrivers(data: DispatchData): DispatchData {
  const sampleDriverIds = new Set(SAMPLE_DRIVERS.map((driver) => driver.id));
  const locations = data.locations.map((location) => {
    const assignedDriverRemoved =
      location.assignedDriverId !== null && !sampleDriverIds.has(location.assignedDriverId);
    const completedByDriverRemoved =
      location.plowedByDriverId !== null && !sampleDriverIds.has(location.plowedByDriverId);
    if (!assignedDriverRemoved && !completedByDriverRemoved) {
      return location;
    }

    return {
      ...location,
      assignedDriverId: assignedDriverRemoved ? null : location.assignedDriverId,
      status:
        assignedDriverRemoved &&
        (location.status === 'assigned' || location.status === 'in_progress')
          ? 'unassigned'
          : location.status,
      plowedByDriverId: completedByDriverRemoved ? null : location.plowedByDriverId,
    };
  });

  return {
    drivers: SAMPLE_DRIVERS.map((driver) => ({ ...driver })),
    locations,
    history: data.history,
  };
}

export function loadDispatchData(): DispatchData {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === null) {
    window.localStorage.setItem(DRIVER_ROSTER_VERSION_KEY, DRIVER_ROSTER_VERSION);
    return createSampleData();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error('Saved dispatch data is unreadable. Clear this app’s local storage to reload sample data.');
  }

  if (!isDispatchData(parsed)) {
    throw new Error('Saved dispatch data has an invalid shape. Clear this app’s local storage to reload sample data.');
  }

  const normalized: DispatchData = {
    ...parsed,
    history: [...(parsed.history ?? [])],
    locations: parsed.locations.map((location) => ({
      ...location,
      needsSalt: location.needsSalt ?? false,
      plowStartedAt: location.plowStartedAt ?? null,
    })),
  };
  for (const location of normalized.locations) {
    if (
      location.status !== 'plowed' ||
      !location.plowedAt ||
      normalized.history.some((job) => job.locationId === location.id && job.plowedAt === location.plowedAt)
    ) {
      continue;
    }
    const driver = normalized.drivers.find((item) => item.id === location.plowedByDriverId);
    normalized.history.push({
      id: `job-legacy-${location.id}-${Date.parse(location.plowedAt)}`,
      locationId: location.id,
      locationName: location.name,
      address: location.address,
      driverId: location.plowedByDriverId,
      driverName: driver?.name ?? 'Unknown driver',
      plowStartedAt: location.plowStartedAt,
      plowedAt: location.plowedAt,
      jobDate: getServiceDate(location.plowedAt),
    });
  }
  const rosterMigrationPending =
    window.localStorage.getItem(DRIVER_ROSTER_VERSION_KEY) !== DRIVER_ROSTER_VERSION;
  const migrated = rosterMigrationPending ? replaceSampleDrivers(normalized) : normalized;
  if (JSON.stringify(parsed) !== JSON.stringify(migrated)) {
    saveDispatchData(migrated);
  }
  if (rosterMigrationPending) {
    window.localStorage.setItem(DRIVER_ROSTER_VERSION_KEY, DRIVER_ROSTER_VERSION);
  }
  return migrated;
}

export function saveDispatchData(data: DispatchData): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}
