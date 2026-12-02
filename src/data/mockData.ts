import type { DispatchData, Driver, PlowLocation } from '../types';
import { getServiceDate } from './dailyReset';

export const SAMPLE_DRIVERS: Driver[] = [
  { id: 'driver-maya', name: 'Chase Fehling', phone: '', active: true },
  { id: 'driver-eli', name: 'Carrie Frazee', phone: '', active: true },
  { id: 'driver-jordan', name: 'Trapper Lewis', phone: '', active: true },
];

export const SAMPLE_LOCATIONS: PlowLocation[] = [
  {
    id: 'loc-downtown',
    name: 'Downtown Aurora',
    address: 'Main Street & 2nd Street, Aurora, IN',
    latitude: 39.0582,
    longitude: -84.9019,
    status: 'in_progress',
    needsSalt: false,
    assignedDriverId: 'driver-maya',
    notes: 'Prioritize sidewalks and the library entrance.',
    plowStartedAt: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
    plowedAt: null,
    plowedByDriverId: null,
  },
  {
    id: 'loc-city-hall',
    name: 'Aurora City Hall',
    address: '235 Main Street, Aurora, IN',
    latitude: 39.0572,
    longitude: -84.9012,
    status: 'assigned',
    needsSalt: false,
    assignedDriverId: 'driver-eli',
    notes: 'Clear front parking spaces before 7 AM.',
    plowStartedAt: null,
    plowedAt: null,
    plowedByDriverId: null,
  },
  {
    id: 'loc-riverfront',
    name: 'Riverfront Park',
    address: 'Westside Drive, Aurora, IN',
    latitude: 39.061,
    longitude: -84.9051,
    status: 'unassigned',
    needsSalt: false,
    assignedDriverId: null,
    notes: 'Watch for drifting near the river trail.',
    plowStartedAt: null,
    plowedAt: null,
    plowedByDriverId: null,
  },
  {
    id: 'loc-school',
    name: 'South Dearborn Campus',
    address: '5770 Highlander Place, Aurora, IN',
    latitude: 39.0761,
    longitude: -84.9175,
    status: 'plowed',
    needsSalt: false,
    assignedDriverId: 'driver-jordan',
    notes: 'Bus loop and north lot are clear.',
    plowStartedAt: new Date(Date.now() - 52 * 60 * 1000).toISOString(),
    plowedAt: new Date(Date.now() - 28 * 60 * 1000).toISOString(),
    plowedByDriverId: 'driver-jordan',
  },
  {
    id: 'loc-clinic',
    name: 'Community Health Center',
    address: '100 Industrial Drive, Aurora, IN',
    latitude: 39.0518,
    longitude: -84.8926,
    status: 'unassigned',
    needsSalt: false,
    assignedDriverId: null,
    notes: 'Keep the patient drop-off lane open.',
    plowStartedAt: null,
    plowedAt: null,
    plowedByDriverId: null,
  },
  {
    id: 'loc-us50',
    name: 'US-50 Service Corridor',
    address: 'US-50 & Sunnyside Avenue, Aurora, IN',
    latitude: 39.0448,
    longitude: -84.9086,
    status: 'assigned',
    needsSalt: false,
    assignedDriverId: 'driver-eli',
    notes: 'Check the west entrance for packed snow.',
    plowStartedAt: null,
    plowedAt: null,
    plowedByDriverId: null,
  },
];

export function createSampleData(): DispatchData {
  const completedLocation = SAMPLE_LOCATIONS.find(
    (location) => location.status === 'plowed' && location.plowedAt !== null,
  );
  const sampleDriver = SAMPLE_DRIVERS.find((driver) => driver.id === completedLocation?.plowedByDriverId);
  const history =
    completedLocation?.plowedAt
      ? [{
          id: 'job-sample-school',
          locationId: completedLocation.id,
          locationName: completedLocation.name,
          address: completedLocation.address,
          driverId: completedLocation.plowedByDriverId,
          driverName: sampleDriver?.name ?? 'Unknown driver',
          plowStartedAt: completedLocation.plowStartedAt,
          plowedAt: completedLocation.plowedAt,
          jobDate: getServiceDate(completedLocation.plowedAt),
        }]
      : [];

  return {
    drivers: SAMPLE_DRIVERS.map((driver) => ({ ...driver })),
    locations: SAMPLE_LOCATIONS.map((location) => ({ ...location })),
    history,
    timeEntries: [],
  };
}
