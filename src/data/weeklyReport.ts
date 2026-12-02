import { getServiceDate } from './dailyReset';
import { getDriverActivityLabel, getServiceDayRange, getServiceWeekRange } from './driverTime';
import type { DispatchData, DriverTimeEntry } from '../types';

const COLUMNS = [
  'Week Start',
  'Week End',
  'Service Date',
  'Record Type',
  'Job Site',
  'Job Site ID',
  'Address',
  'Employee',
  'Activity / Service',
  'Equipment',
  'Clock In (Aurora)',
  'Clock Out (Aurora)',
  'Report Segment Start (Aurora)',
  'Report Segment End (Aurora)',
  'Employee Minutes',
  'Employee Hours',
  'Job Started At (Aurora)',
  'Job Completed At (Aurora)',
  'Job Minutes',
  'Job Hours',
  'Status',
  'Day Review Confirmed At (Aurora)',
  'Review Service Date',
  'Record ID',
];

interface ReportRow {
  serviceDate: string;
  employee: string;
  jobSite: string;
  values: Array<string | number>;
}

export function getWeeklyReportCsv(data: DispatchData, week: string | Date, now: Date = new Date()): string {
  const range = getServiceWeekRange(week);
  const rows: ReportRow[] = [];
  const locationsById = new Map(data.locations.map((location) => [location.id, location]));

  for (const entry of data.timeEntries) {
    addTimeEntryRows(rows, entry, range, locationsById, now);
  }

  for (const job of data.history) {
    if (job.jobDate < range.weekStartDate || job.jobDate > range.weekEndDate) continue;

    const startedAt = job.plowStartedAt ? Date.parse(job.plowStartedAt) : Number.NaN;
    const completedAt = Date.parse(job.plowedAt);
    const jobDuration = Number.isFinite(startedAt) && Number.isFinite(completedAt) && completedAt >= startedAt
      ? completedAt - startedAt
      : null;
    rows.push({
      serviceDate: job.jobDate,
      employee: job.driverName,
      jobSite: job.locationName,
      values: [
        range.weekStartDate,
        range.weekEndDate,
        job.jobDate,
        'Completed plow job',
        job.locationName,
        job.locationId,
        job.address,
        job.driverName,
        'Plowing',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        formatAuroraTime(startedAt),
        formatAuroraTime(completedAt),
        durationMinutes(jobDuration),
        durationHours(jobDuration),
        'Completed',
        '',
        '',
        job.id,
      ],
    });
  }

  rows.sort((a, b) =>
    a.serviceDate.localeCompare(b.serviceDate) ||
    a.employee.localeCompare(b.employee) ||
    a.jobSite.localeCompare(b.jobSite),
  );
  const body = rows.map((row) => row.values.map(toCsvCell).join(',')).join('\r\n');
  return `\uFEFF${COLUMNS.map(toCsvCell).join(',')}\r\n${body}\r\n`;
}

function addTimeEntryRows(
  rows: ReportRow[],
  entry: DriverTimeEntry,
  weekRange: ReturnType<typeof getServiceWeekRange>,
  locationsById: Map<string, DispatchData['locations'][number]>,
  now: Date,
): void {
  const clockedInAt = Date.parse(entry.clockedInAt);
  if (!Number.isFinite(clockedInAt)) return;
  const recordedEnd = entry.clockedOutAt ? Date.parse(entry.clockedOutAt) : now.getTime();
  if (!Number.isFinite(recordedEnd) || recordedEnd <= clockedInAt) return;

  let segmentStart = Math.max(clockedInAt, weekRange.startMs);
  const segmentEnd = Math.min(recordedEnd, now.getTime(), weekRange.endMs);
  const location = entry.locationId ? locationsById.get(entry.locationId) : undefined;

  while (segmentStart < segmentEnd) {
    const serviceDate = getServiceDate(new Date(segmentStart));
    const dayRange = getServiceDayRange(serviceDate);
    const nextSegmentEnd = Math.min(segmentEnd, dayRange.endMs);
    const segmentDuration = nextSegmentEnd - segmentStart;
    const reviewAppliesToThisDay = entry.reviewServiceDate === serviceDate;
    const vehicle = getVehicleName(entry);

    rows.push({
      serviceDate,
      employee: entry.driverName,
      jobSite: entry.locationName ?? location?.name ?? 'Travel / no assigned site',
      values: [
        weekRange.weekStartDate,
        weekRange.weekEndDate,
        serviceDate,
        'Employee time',
        entry.locationName ?? location?.name ?? 'Travel / no assigned site',
        entry.locationId ?? '',
        location?.address ?? '',
        entry.driverName,
        entry.activities.map(getDriverActivityLabel).join(', '),
        vehicle,
        formatAuroraTime(clockedInAt),
        entry.clockedOutAt ? formatAuroraTime(Date.parse(entry.clockedOutAt)) : '',
        formatAuroraTime(segmentStart),
        formatAuroraTime(nextSegmentEnd),
        durationMinutes(segmentDuration),
        durationHours(segmentDuration),
        '',
        '',
        '',
        '',
        entry.clockedOutAt ? 'Clocked out' : 'Clocked in',
        reviewAppliesToThisDay && entry.reviewConfirmedAt
          ? formatAuroraTime(Date.parse(entry.reviewConfirmedAt))
          : '',
        reviewAppliesToThisDay ? entry.reviewServiceDate ?? '' : '',
        entry.id,
      ],
    });
    segmentStart = nextSegmentEnd;
  }
}

function getVehicleName(entry: DriverTimeEntry): string {
  if (entry.vehicle === 'skid_steer') return 'Skid Steer';
  if (entry.vehicle === 'white_truck') return 'White Truck';
  if (entry.vehicle === 'dump_truck') return 'Dump Truck';
  if (entry.vehicle === 'other') return entry.vehicleOther?.trim() || 'Other';
  return '';
}

function formatAuroraTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')} ${value('hour')}:${value('minute')}`;
}

function durationMinutes(milliseconds: number | null): number | '' {
  return milliseconds === null ? '' : Math.round(milliseconds / 60_000 * 100) / 100;
}

function durationHours(milliseconds: number | null): number | '' {
  return milliseconds === null ? '' : Math.round(milliseconds / 3_600_000 * 10_000) / 10_000;
}

function toCsvCell(value: string | number): string {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}
