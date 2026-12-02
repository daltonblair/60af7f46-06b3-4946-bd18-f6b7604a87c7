import { getServiceDate } from './dailyReset';
import type { DriverActivity, DriverTimeEntry } from '../types';

const SERVICE_TIME_ZONE = 'America/Indiana/Indianapolis';

export interface DriverTimeTotals {
  todayMs: number;
  weekMs: number;
}

export interface ServiceDayRange {
  startMs: number;
  endMs: number;
}

export interface ServiceWeekRange extends ServiceDayRange {
  weekStartDate: string;
  weekEndDate: string;
}

function getServiceMidnight(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const target = Date.UTC(year, month - 1, day);
  let timestamp = target;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: SERVICE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = formatter.formatToParts(new Date(timestamp));
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value ?? 0);
    const localAsUtc = Date.UTC(
      value('year'),
      value('month') - 1,
      value('day'),
      value('hour'),
      value('minute'),
      value('second'),
    );
    timestamp += target - localAsUtc;
  }
  return timestamp;
}

export function getDriverTimeTotals(
  entries: DriverTimeEntry[],
  driverId: string,
  now: Date = new Date(),
): DriverTimeTotals {
  const nowMs = now.getTime();
  const today = getServiceDate(now);
  const todayStart = getServiceMidnight(today);
  const todayEnd = getServiceMidnight(addServiceDays(today, 1));
  const utcDate = new Date(`${today}T12:00:00Z`);
  const weekStart = addServiceDays(today, -utcDate.getUTCDay());
  const weekStartMs = getServiceMidnight(weekStart);
  let todayMs = 0;
  let weekMs = 0;

  for (const entry of entries) {
    if (entry.driverId !== driverId) continue;
    const start = Date.parse(entry.clockedInAt);
    const end = Math.min(entry.clockedOutAt ? Date.parse(entry.clockedOutAt) : nowMs, nowMs);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;

    todayMs += Math.max(0, Math.min(end, todayEnd, nowMs) - Math.max(start, todayStart));
    weekMs += Math.max(0, Math.min(end, nowMs) - Math.max(start, weekStartMs));
  }

  return { todayMs, weekMs };
}

export function getServiceDayRange(serviceDate: string): ServiceDayRange {
  return {
    startMs: getServiceMidnight(serviceDate),
    endMs: getServiceMidnight(addServiceDays(serviceDate, 1)),
  };
}

export function getServiceWeekRange(value: string | Date): ServiceWeekRange {
  const serviceDate =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? value
      : getServiceDate(value);
  const utcDate = new Date(`${serviceDate}T12:00:00Z`);
  const weekStartDate = addServiceDays(serviceDate, -utcDate.getUTCDay());
  const nextWeekStart = addServiceDays(weekStartDate, 7);
  return {
    weekStartDate,
    weekEndDate: addServiceDays(nextWeekStart, -1),
    startMs: getServiceMidnight(weekStartDate),
    endMs: getServiceMidnight(nextWeekStart),
  };
}

export function formatDriverDuration(milliseconds: number): string {
  const totalMinutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes}m`;
}

export function getDriverActivityLabel(activity: DriverActivity): string {
  if (activity === 'traveling_to_site') return 'Traveling to site';
  return activity === 'plowing' ? 'Plowing' : 'Salting';
}

function addServiceDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
