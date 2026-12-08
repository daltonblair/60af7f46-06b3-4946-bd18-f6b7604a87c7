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
  imageUrl: string | null;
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

export type DriverActivity = 'traveling_to_site' | 'plowing' | 'salting';
export type DriverVehicle = 'skid_steer' | 'white_truck' | 'dump_truck' | 'other';

export interface DriverTimeEntry {
  id: string;
  driverId: string;
  driverName: string;
  clockedInAt: string;
  clockedOutAt: string | null;
  activities: DriverActivity[];
  locationId: string | null;
  locationName: string | null;
  vehicle: DriverVehicle | null;
  vehicleOther: string | null;
  reviewConfirmedAt: string | null;
  reviewServiceDate: string | null;
}

export interface DispatchData {
  drivers: Driver[];
  locations: PlowLocation[];
  history: PlowJobHistory[];
  timeEntries: DriverTimeEntry[];
}
