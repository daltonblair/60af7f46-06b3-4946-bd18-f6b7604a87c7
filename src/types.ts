export type PlowStatus = 'unassigned' | 'assigned' | 'in_progress' | 'plowed';

export interface Driver {
  id: string;
  name: string;
  phone: string;
  active: boolean;
}

export interface PlowLocation {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  status: PlowStatus;
  needsSalt: boolean;
  assignedDriverId: string | null;
  notes: string;
  plowStartedAt: string | null;
  plowedAt: string | null;
  plowedByDriverId: string | null;
}

export interface PlowJobHistory {
  id: string;
  locationId: string;
  locationName: string;
  address: string;
  driverId: string | null;
  driverName: string;
  plowStartedAt: string | null;
  plowedAt: string;
  jobDate: string;
}

export interface DispatchData {
  drivers: Driver[];
  locations: PlowLocation[];
  history: PlowJobHistory[];
}
