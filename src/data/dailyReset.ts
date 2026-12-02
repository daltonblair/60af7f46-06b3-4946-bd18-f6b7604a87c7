import type { DispatchData } from '../types';

const SERVICE_TIME_ZONE = 'America/Indiana/Indianapolis';

export function getServiceDate(value: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SERVICE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: 'year' | 'month' | 'day') => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function getPreviousServiceDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function isEndOfServiceDay(value: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SERVICE_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (type: 'hour' | 'minute') => parts.find((item) => item.type === type)?.value;
  return part('hour') === '23' && part('minute') === '59';
}

export function resetCompletedLocations(data: DispatchData, beforeServiceDate?: string): DispatchData {
  let changed = false;
  const locations = data.locations.map((location) => {
    if (location.status !== 'plowed') return location;
    if (
      beforeServiceDate &&
      location.plowedAt &&
      getServiceDate(location.plowedAt) >= beforeServiceDate
    ) {
      return location;
    }

    changed = true;
    return {
      ...location,
      status: location.assignedDriverId ? 'assigned' as const : 'unassigned' as const,
      plowStartedAt: null,
      plowedAt: null,
      plowedByDriverId: null,
    };
  });
  return changed ? { ...data, locations } : data;
}

export function resetDispatchQueue(data: DispatchData): DispatchData {
  let changed = false;
  const locations = data.locations.map((location) => {
    if (
      location.status === 'unassigned' &&
      location.assignedDriverId === null &&
      !location.plowStartedAt &&
      !location.plowedAt &&
      !location.plowedByDriverId
    ) {
      return location;
    }

    changed = true;
    return {
      ...location,
      status: 'unassigned' as const,
      assignedDriverId: null,
      plowStartedAt: null,
      plowedAt: null,
      plowedByDriverId: null,
    };
  });
  return changed ? { ...data, locations } : data;
}
