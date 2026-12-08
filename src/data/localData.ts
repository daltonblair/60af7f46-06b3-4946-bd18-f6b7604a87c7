import { createSampleData, SAMPLE_DRIVERS, SAMPLE_LOCATIONS } from './mockData';
import { getServiceDate } from './dailyReset';
import type {
  DispatchData,
  DriverActivity,
  DriverTimeEntry,
  DriverVehicle,
  PlowJobHistory,
  PlowLocation,
  PlowStatus,
} from '../types';

const STORAGE_KEY = 'aurora-snow-ops:dispatch-v1';
const DRIVER_ROSTER_VERSION_KEY = 'aurora-snow-ops:driver-roster-version';
const DRIVER_ROSTER_VERSION = '2';
const LOCATION_ROSTER_VERSION_KEY = 'aurora-snow-ops:location-roster-version';
const LOCATION_ROSTER_VERSION = '2';
const ANYTIME_FITNESS_ADDRESS_VERSION_KEY = 'aurora-snow-ops:anytime-fitness-address-version';
const ANYTIME_FITNESS_ADDRESS_VERSION = '1';
const ANYTIME_FITNESS_ADDRESS = '102 Sycamore Dr, Aurora IN 47001';
const STATUSES: PlowStatus[] = ['unassigned', 'assigned', 'in_progress', 'plowed'];
const DRIVER_ACTIVITIES: DriverActivity[] = ['traveling_to_site', 'plowing', 'salting'];
const DRIVER_VEHICLES: DriverVehicle[] = ['skid_steer', 'white_truck', 'dump_truck', 'other'];

function isDriverTimeEntry(value: unknown): value is DriverTimeEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.driverId === 'string' &&
    typeof entry.driverName === 'string' &&
    typeof entry.clockedInAt === 'string' &&
    Number.isFinite(Date.parse(entry.clockedInAt)) &&
    (typeof entry.clockedOutAt === 'string' || entry.clockedOutAt === null) &&
    (entry.clockedOutAt === null ||
      (Number.isFinite(Date.parse(entry.clockedOutAt)) &&
        Date.parse(entry.clockedOutAt) >= Date.parse(entry.clockedInAt))) &&
    Array.isArray(entry.activities) &&
    entry.activities.every((activity) => DRIVER_ACTIVITIES.includes(activity as DriverActivity)) &&
    (typeof entry.locationId === 'string' || entry.locationId === null) &&
    (typeof entry.locationName === 'string' || entry.locationName === null) &&
    (entry.vehicle === undefined || entry.vehicle === null || DRIVER_VEHICLES.includes(entry.vehicle as DriverVehicle)) &&
    (entry.vehicleOther === undefined || entry.vehicleOther === null || typeof entry.vehicleOther === 'string') &&
    (entry.vehicle !== 'other' ||
      typeof entry.vehicleOther === 'string' && entry.vehicleOther.trim().length > 0) &&
    (entry.reviewConfirmedAt === undefined || entry.reviewConfirmedAt === null ||
      (typeof entry.reviewConfirmedAt === 'string' && Number.isFinite(Date.parse(entry.reviewConfirmedAt)))) &&
    (entry.reviewServiceDate === undefined || entry.reviewServiceDate === null ||
      (typeof entry.reviewServiceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.reviewServiceDate))) &&
    ((entry.reviewConfirmedAt === undefined || entry.reviewConfirmedAt === null) ===
      (entry.reviewServiceDate === undefined || entry.reviewServiceDate === null)) &&
    ((entry.reviewConfirmedAt === undefined || entry.reviewConfirmedAt === null) ||
      entry.clockedOutAt !== null)
  );
}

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
    (typeof location.imageUrl === 'string' || location.imageUrl === null || location.imageUrl === undefined) &&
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
    (data.history === undefined || (Array.isArray(data.history) && data.history.every(isPlowJobHistory))) &&
    (data.timeEntries === undefined || (Array.isArray(data.timeEntries) && data.timeEntries.every(isDriverTimeEntry)))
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
    timeEntries: data.timeEntries ?? [],
  };
}

export function loadDispatchData(): DispatchData {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === null) {
    window.localStorage.setItem(DRIVER_ROSTER_VERSION_KEY, DRIVER_ROSTER_VERSION);
    window.localStorage.setItem(LOCATION_ROSTER_VERSION_KEY, LOCATION_ROSTER_VERSION);
    window.localStorage.setItem(ANYTIME_FITNESS_ADDRESS_VERSION_KEY, ANYTIME_FITNESS_ADDRESS_VERSION);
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
    timeEntries: (parsed.timeEntries ?? []).map((entry) => ({
      ...entry,
      vehicle: entry.vehicle ?? null,
      vehicleOther: entry.vehicleOther ?? null,
      reviewConfirmedAt: entry.reviewConfirmedAt ?? null,
      reviewServiceDate: entry.reviewServiceDate ?? null,
    })),
    locations: parsed.locations.map((location) => ({
      ...location,
      imageUrl: location.imageUrl ?? null,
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
  const locationsMigrationPending =
    window.localStorage.getItem(LOCATION_ROSTER_VERSION_KEY) !== LOCATION_ROSTER_VERSION;
  const anytimeFitnessAddressMigrationPending =
    window.localStorage.getItem(ANYTIME_FITNESS_ADDRESS_VERSION_KEY) !== ANYTIME_FITNESS_ADDRESS_VERSION;
  const driversMigrated = rosterMigrationPending ? replaceSampleDrivers(normalized) : normalized;
  const locationsMigrated = locationsMigrationPending
    ? SAMPLE_LOCATIONS.map((location) => ({ ...location }))
    : anytimeFitnessAddressMigrationPending
      ? driversMigrated.locations.map((location) =>
          location.id === 'loc-anytime-fitness'
            ? { ...location, address: ANYTIME_FITNESS_ADDRESS }
            : location,
        )
      : driversMigrated.locations;
  const migrated = { ...driversMigrated, locations: locationsMigrated };
  if (JSON.stringify(parsed) !== JSON.stringify(migrated)) {
    saveDispatchData(migrated);
  }
  if (rosterMigrationPending) {
    window.localStorage.setItem(DRIVER_ROSTER_VERSION_KEY, DRIVER_ROSTER_VERSION);
  }
  if (locationsMigrationPending) {
    window.localStorage.setItem(LOCATION_ROSTER_VERSION_KEY, LOCATION_ROSTER_VERSION);
  }
  if (anytimeFitnessAddressMigrationPending) {
    window.localStorage.setItem(ANYTIME_FITNESS_ADDRESS_VERSION_KEY, ANYTIME_FITNESS_ADDRESS_VERSION);
  }
  return migrated;
}

export function saveDispatchData(data: DispatchData): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}
