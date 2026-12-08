import type { DispatchData, Driver, PlowJobHistory, PlowLocation } from '../types';
import { getServiceDate } from './dailyReset';

export const SAMPLE_DRIVERS: Driver[] = [
  { id: 'driver-maya', name: 'Chase Fehling', phone: '', active: true },
  { id: 'driver-eli', name: 'Carrie Frazee', phone: '', active: true },
  { id: 'driver-jordan', name: 'Trapper Lewis', phone: '', active: true },
];

const LOCATION_ADDRESS_NEEDED = 'Address needed - verify before dispatch';
const LOCATION_NOTES_NEEDED = 'Add the verified street address and map pin before dispatch.';

const SAMPLE_LOCATION_DEFINITIONS = [
  { id: 'loc-bomgaars', name: 'Bomgaars' },
  { id: 'loc-eads-holding-dollar-tree', name: 'Eads Holding LLC (Dollar Tree)' },
  { id: 'loc-tidal-wave-carwash', name: 'Tidal Wave Carwash' },
  { id: 'loc-anytime-fitness', name: 'Anytime Fitness' },
  { id: 'loc-verizon-plaza', name: 'Verizon Plaza "Shiv Plaza LLC"' },
  { id: 'loc-dearborn-co-animal-clinic', name: 'Dearborn Co Animal Clinic' },
  { id: 'loc-fortis-security-products', name: 'Fortis Security Products' },
  { id: 'loc-indiana-treatment-center', name: 'Indiana Treatment Center' },
  { id: 'loc-church-of-christ', name: 'Church of Christ' },
  { id: 'loc-edward-jones-bank-tpra', name: 'Edward Jones Bank - TPRA LLC' },
  { id: 'loc-koma-precision', name: 'Koma Precision INC' },
  { id: 'loc-miami-fort-power-plant', name: 'Miami Fort Power Plant' },
  { id: 'loc-ridgewood', name: 'Ridgewood' },
] as const;

export const SAMPLE_LOCATIONS: PlowLocation[] = SAMPLE_LOCATION_DEFINITIONS.map(({ id, name }) => ({
  id,
  name,
  address: id === 'loc-anytime-fitness' ? '102 Sycamore Dr, Aurora IN 47001' : LOCATION_ADDRESS_NEEDED,
  imageUrl: null,
  latitude: 39.0582,
  longitude: -84.9019,
  status: 'unassigned',
  needsSalt: false,
  assignedDriverId: null,
  notes: LOCATION_NOTES_NEEDED,
  plowStartedAt: null,
  plowedAt: null,
  plowedByDriverId: null,
}));

function createSampleHistory(): PlowJobHistory[] {
  const plowStartedAt = new Date(Date.now() - 52 * 60 * 1000).toISOString();
  const plowedAt = new Date(Date.now() - 28 * 60 * 1000).toISOString();
  return [{
    id: 'job-sample-school',
    locationId: 'loc-school',
    locationName: 'South Dearborn Campus',
    address: '5770 Highlander Place, Aurora, IN',
    driverId: 'driver-jordan',
    driverName: SAMPLE_DRIVERS.find((driver) => driver.id === 'driver-jordan')?.name ?? 'Unknown driver',
    plowStartedAt,
    plowedAt,
    jobDate: getServiceDate(plowedAt),
  }];
}

export function createSampleData(): DispatchData {
  return {
    drivers: SAMPLE_DRIVERS.map((driver) => ({ ...driver })),
    locations: SAMPLE_LOCATIONS.map((location) => ({ ...location })),
    history: createSampleHistory(),
    timeEntries: [],
  };
}
