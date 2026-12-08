import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  CloudSnow,
  Droplets,
  ImagePlus,
  MapPin,
  LockKeyhole,
  Navigation,
  Pencil,
  Phone,
  Plus,
  Search,
  Snowflake,
  Trash2,
  Truck,
  Undo2,
  Users,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import {
  formatDriverDuration,
  getDriverActivityLabel,
  getDriverTimeTotals,
  getServiceWeekRange,
} from './data/driverTime';
import { createSampleData } from './data/mockData';
import { loadDispatchData, saveDispatchData } from './data/localData';
import {
  getPreviousServiceDate,
  getServiceDate,
  isEndOfServiceDay,
  resetCompletedLocations,
  resetDispatchQueue,
} from './data/dailyReset';
import { getWeeklyReportCsv } from './data/weeklyReport';
import { removeLocationImage, saveLocationImage } from './data/locationImages';
import { getLocationImageUrl } from './data/locationImagePaths';
import { geocodeAddress, type GeoCoordinates } from './data/geocoding';
import {
  applyRealtimeChange,
  flushPendingChanges,
  getPendingChangeCount,
  getLocationImageSyncWarning,
  loadSupabaseDispatchData,
  saveDispatchChanges,
  subscribeToDispatchChanges,
} from './data/supabaseData';
import { isSupabaseConfigured, supabaseClient, supabaseConfigError } from './data/supabaseClient';
import type {
  DispatchData,
  Driver,
  DriverActivity,
  DriverTimeEntry,
  DriverVehicle,
  PlowJobHistory,
  PlowLocation,
  PlowStatus,
} from './types';

const STATUS_META: Record<PlowStatus, { label: string; className: string; dot: string }> = {
  unassigned: { label: 'Unassigned', className: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' },
  assigned: { label: 'Assigned', className: 'bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  in_progress: { label: 'In progress', className: 'bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  plowed: { label: 'Plowed', className: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
};

type LocationFilter = 'all' | 'needs_plowing' | 'assigned' | 'completed';
type ViewMode = 'dispatcher' | 'driver';
type MainTab = 'dispatch' | 'history';

interface LocationFormValues {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  notes: string;
  imageUrl: string | null;
  imageFile: File | null;
}

interface CompletionUndo {
  locationId: string;
  driverId: string;
  historyId: string;
  previousStatus: 'assigned' | 'in_progress';
  previousPlowStartedAt: string | null;
  previousPlowedAt: string | null;
  previousPlowedByDriverId: string | null;
}

const STATUS_FILTERS: Array<{ value: LocationFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'needs_plowing', label: 'Needs Plowing' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'completed', label: 'Completed' },
];

const DRIVER_ACTIVITY_OPTIONS: Array<{ value: DriverActivity; label: string }> = [
  { value: 'traveling_to_site', label: 'Traveling to site' },
  { value: 'plowing', label: 'Plowing' },
  { value: 'salting', label: 'Salting' },
];

const DRIVER_VEHICLE_OPTIONS: Array<{ value: DriverVehicle; label: string }> = [
  { value: 'skid_steer', label: 'Skid Steer' },
  { value: 'white_truck', label: 'White Truck' },
  { value: 'dump_truck', label: 'Dump Truck' },
  { value: 'other', label: 'Other' },
];

const DAILY_RESET_MARKER_KEY = 'aurora-snow-ops:last-daily-reset-date-v1';

interface MapBounds {
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
};

const SERVICE_AREA_BOUNDS: MapBounds = {
  minLatitude: 38.62,
  maxLatitude: 39.25,
  minLongitude: -85.25,
  maxLongitude: -84.38,
};

const MIAMI_FORT_PLANT = { latitude: 39.154, longitude: -84.787 };

const DEARBORN_COUNTY_OUTLINE: Array<[number, number]> = [
  [39.22, -85.2], [39.21, -84.94], [39.17, -84.88], [39.12, -84.82],
  [39.08, -84.83], [39.03, -84.87], [38.96, -84.86], [38.9, -84.89],
  [38.81, -84.96], [38.8, -85.16], [38.86, -85.22], [39.02, -85.22],
];

const BOONE_COUNTY_OUTLINE: Array<[number, number]> = [
  [39.13, -84.94], [39.09, -84.86], [39.06, -84.8], [39.04, -84.72],
  [39.05, -84.62], [39.1, -84.51], [39.12, -84.4], [38.78, -84.4],
  [38.73, -84.6], [38.75, -84.82], [38.8, -84.95],
];

const OHIO_RIVER_PATH: Array<[number, number]> = [
  [39.23, -84.7], [39.17, -84.75], [39.13, -84.8], [39.09, -84.86],
  [39.06, -84.91], [39.01, -84.91], [38.96, -84.88], [38.91, -84.84],
  [38.85, -84.8], [38.78, -84.77],
];

const REGIONAL_ROADS: Array<Array<[number, number]>> = [
  [[39.17, -85.22], [39.13, -85.04], [39.09, -84.95], [39.06, -84.9], [39.06, -84.83], [39.08, -84.74], [39.09, -84.6], [39.1, -84.4]],
  [[39.06, -84.9], [39, -84.96], [38.94, -85.03], [38.89, -85.16]],
  [[38.9, -84.94], [38.9, -84.82], [38.9, -84.7], [38.9, -84.51]],
];

function getMapBounds(locations: PlowLocation[]): MapBounds {
  return locations.reduce(
    (bounds, location) => ({
      minLatitude: Math.min(bounds.minLatitude, location.latitude - 0.015),
      maxLatitude: Math.max(bounds.maxLatitude, location.latitude + 0.015),
      minLongitude: Math.min(bounds.minLongitude, location.longitude - 0.015),
      maxLongitude: Math.max(bounds.maxLongitude, location.longitude + 0.015),
    }),
    { ...SERVICE_AREA_BOUNDS },
  );
}

function projectMapPoint(latitude: number, longitude: number, bounds: MapBounds) {
  return {
    x: ((longitude - bounds.minLongitude) / (bounds.maxLongitude - bounds.minLongitude)) * 800,
    y: ((bounds.maxLatitude - latitude) / (bounds.maxLatitude - bounds.minLatitude)) * 520,
    left: ((longitude - bounds.minLongitude) / (bounds.maxLongitude - bounds.minLongitude)) * 100,
    top: ((bounds.maxLatitude - latitude) / (bounds.maxLatitude - bounds.minLatitude)) * 100,
  };
}

function projectMapPath(points: Array<[number, number]>, bounds: MapBounds): string {
  return points.map(([latitude, longitude]) => {
    const point = projectMapPoint(latitude, longitude, bounds);
    return `${point.x},${point.y}`;
  }).join(' ');
}

function formatTime(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatShiftTime(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatShiftClock(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatShiftDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}

function getDriverVehicleLabel(entry: DriverTimeEntry): string {
  if (!entry.vehicle) return 'Vehicle not recorded';
  if (entry.vehicle === 'other') return entry.vehicleOther?.trim() || 'Other vehicle';
  return DRIVER_VEHICLE_OPTIONS.find((option) => option.value === entry.vehicle)?.label ?? entry.vehicle;
}

function createJobHistoryEntry(
  location: PlowLocation,
  drivers: Driver[],
  startedAt: string | null,
  completedAt: string,
): PlowJobHistory {
  const driver = drivers.find((item) => item.id === location.assignedDriverId);
  return {
    id: `job-${crypto.randomUUID()}`,
    locationId: location.id,
    locationName: location.name,
    address: location.address,
    driverId: location.assignedDriverId,
    driverName: driver?.name ?? 'Unassigned crew',
    plowStartedAt: startedAt,
    plowedAt: completedAt,
    jobDate: getServiceDate(completedAt),
  };
}

function scopeDataToDriver(data: DispatchData, driverId: string): DispatchData {
  return {
    drivers: data.drivers.filter((driver) => driver.id === driverId),
    locations: data.locations.filter((location) => location.assignedDriverId === driverId),
    history: data.history.filter((job) => job.driverId === driverId),
    timeEntries: data.timeEntries.filter((entry) => entry.driverId === driverId),
  };
}

function App() {
  const [data, setData] = useState<DispatchData>(() => createSampleData());
  const [selectedId, setSelectedId] = useState('loc-bomgaars');
  const [viewMode, setViewMode] = useState<ViewMode>('dispatcher');
  const [mainTab, setMainTab] = useState<MainTab>('dispatch');
  const [driverFilterId, setDriverFilterId] = useState('');
  const [completionUndo, setCompletionUndo] = useState<CompletionUndo | null>(null);
  const [showLocationForm, setShowLocationForm] = useState(false);
  const [filter, setFilter] = useState<LocationFilter>('all');
  const [query, setQuery] = useState('');
  const [storageError, setStorageError] = useState('');
  const [isReady, setIsReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabaseClient);
  const [authError, setAuthError] = useState('');
  const [dispatcherGateStatus, setDispatcherGateStatus] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [dispatcherPassword, setDispatcherPassword] = useState('');
  const [dispatcherGateError, setDispatcherGateError] = useState('');
  const [dispatcherGateBusy, setDispatcherGateBusy] = useState(false);
  const authUserId = useRef<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'queued'>(
    supabaseClient ? 'syncing' : 'local',
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [syncError, setSyncError] = useState(supabaseConfigError);
  const dispatchRole = session?.user.app_metadata.dispatch_role;
  const sessionDriverId =
    typeof session?.user.app_metadata.driver_id === 'string'
      ? session.user.app_metadata.driver_id
      : null;
  const isDispatcherAccount = dispatchRole === 'dispatcher';
  const isDriverAccount = dispatchRole === 'driver' && sessionDriverId !== null;
  const hasValidDispatchRole = isDispatcherAccount || isDriverAccount;

  useEffect(() => {
    let active = true;
    fetch('/api/dispatcher-session', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json() as { authenticated?: boolean; error?: string };
        if (!active) return;
        setDispatcherGateStatus(result.authenticated ? 'unlocked' : 'locked');
        if (!response.ok) setDispatcherGateError(result.error ?? 'Dispatcher access could not be checked.');
      })
      .catch(() => {
        if (!active) return;
        setDispatcherGateStatus('locked');
        setDispatcherGateError('Dispatcher password service is unavailable. Run the app with its configured server.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabaseClient) return;

    let active = true;
    const { data: { subscription } } = supabaseClient.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setAuthReady(true);
      setAuthError('');
      if (_event === 'INITIAL_SESSION') {
        authUserId.current = nextSession?.user.id ?? null;
        setIsReady(!nextSession);
      } else if (_event === 'SIGNED_IN' && authUserId.current !== nextSession?.user.id) {
        authUserId.current = nextSession?.user.id ?? null;
        setIsReady(false);
      } else if (_event === 'SIGNED_OUT') {
        authUserId.current = null;
        setIsReady(true);
      }
    });

    supabaseClient.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthError(error.message);
      setSession(data.session);
      setAuthReady(true);
      authUserId.current = data.session?.user.id ?? null;
      setIsReady(!data.session);
    }).catch((error: unknown) => {
      if (!active) return;
      setAuthError(error instanceof Error ? error.message : 'Could not check Supabase sign-in status.');
      setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (supabaseClient) {
      if (!authReady || !session) {
        if (authReady) setIsReady(true);
        return;
      }
      if (!hasValidDispatchRole) {
        setIsReady(true);
        return;
      }

      let active = true;
      let unsubscribe = () => {};
      setIsReady(false);

      const handleRemoteChange = (change: Parameters<typeof applyRealtimeChange>[1]) => {
        setData((current) => {
          const next = applyRealtimeChange(current, change);
          try {
            saveDispatchData(next);
          } catch (error) {
            setStorageError(error instanceof Error ? error.message : 'Could not cache a realtime update.');
          }
          return next;
        });
      };

      unsubscribe = subscribeToDispatchChanges(handleRemoteChange, (error) => {
        if (!active) return;
        setSyncStatus('queued');
        setSyncError(`Realtime connection failed: ${error.message}`);
      });

      const initialize = async () => {
        try {
          const loaded = await loadSupabaseDispatchData();
          if (!active) return;
          setData(loaded);
          if (loaded.locations.length > 0) setSelectedId(loaded.locations[0].id);
          setSyncError(getLocationImageSyncWarning());
          setIsReady(true);

          const pending = getPendingChangeCount();
          setPendingCount(pending);
          setSyncStatus(pending > 0 ? 'queued' : 'synced');
          if (pending > 0) void retryQueuedChanges();
        } catch (error) {
          if (!active) return;
          try {
            const cached = loadDispatchData();
            const sessionData = isDriverAccount && sessionDriverId
              ? scopeDataToDriver(cached, sessionDriverId)
              : cached;
            setData(sessionData);
            if (sessionData.locations.length > 0) setSelectedId(sessionData.locations[0].id);
            if (isDriverAccount) saveDispatchData(sessionData);
          } catch (cacheError) {
            setStorageError(cacheError instanceof Error ? cacheError.message : 'Could not load local dispatch data.');
          }
          try {
            setPendingCount(getPendingChangeCount());
          } catch (queueError) {
            setStorageError(queueError instanceof Error ? queueError.message : 'Could not read the pending sync queue.');
          }
          setSyncStatus('queued');
          setSyncError(error instanceof Error ? error.message : 'Could not load dispatch data from Supabase.');
          setIsReady(true);
        }
      };

      void initialize();
      return () => {
        active = false;
        unsubscribe();
      };
    }

    try {
      const saved = loadDispatchData();
      setData(saved);
      if (saved.locations.length > 0) setSelectedId(saved.locations[0].id);
      setSyncStatus('local');
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Could not load saved dispatch data.');
    } finally {
      setIsReady(true);
    }
  }, [authReady, session?.user.id, hasValidDispatchRole]);

  useEffect(() => {
    if (!supabaseClient || !session) return;
    const handleOnline = () => {
      void retryCloudConnection();
    };
    const retryInterval = window.setInterval(() => {
      try {
        if (getPendingChangeCount() > 0) void retryQueuedChanges();
      } catch (error) {
        setSyncStatus('queued');
        setSyncError(error instanceof Error ? error.message : 'Could not read the pending sync queue.');
      }
    }, 15000);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(retryInterval);
      window.removeEventListener('online', handleOnline);
    };
  }, [session?.user.id]);

  const viewData = isDriverAccount && sessionDriverId ? scopeDataToDriver(data, sessionDriverId) : data;
  const selectedLocation = viewData.locations.find((location) => location.id === selectedId) ?? null;
  const activeDrivers = viewData.drivers.filter((driver) => driver.active);
  const driverForView = isDriverAccount
    ? viewData.drivers.find((driver) => driver.id === sessionDriverId) ?? null
    : activeDrivers.find((driver) => driver.id === driverFilterId) ?? null;
  const activeTimeEntryForView = driverForView
    ? viewData.timeEntries.find(
        (entry) => entry.driverId === driverForView.id && entry.clockedOutAt === null,
      ) ?? null
    : null;
  const mapBounds = useMemo(() => getMapBounds(data.locations), [data.locations]);
  const counts = useMemo(
    () => ({
      unassigned: data.locations.filter((location) => location.status === 'unassigned').length,
      assigned: data.locations.filter((location) => location.status === 'assigned').length,
      in_progress: data.locations.filter((location) => location.status === 'in_progress').length,
      plowed: data.locations.filter((location) => location.status === 'plowed').length,
      queued: data.locations.filter((location) =>
        location.status !== 'unassigned' ||
        location.assignedDriverId !== null ||
        Boolean(location.plowStartedAt || location.plowedAt || location.plowedByDriverId),
      ).length,
    }),
    [data.locations],
  );
  const filteredLocations = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.locations.filter((location) => {
      const matchesStatus =
        filter === 'all' ||
        (filter === 'needs_plowing' && location.status === 'unassigned') ||
        (filter === 'assigned' && (location.status === 'assigned' || location.status === 'in_progress')) ||
        (filter === 'completed' && location.status === 'plowed');
      const matchesQuery =
        !needle ||
        location.name.toLowerCase().includes(needle) ||
        location.address.toLowerCase().includes(needle);
      return matchesStatus && matchesQuery;
    });
  }, [data.locations, filter, query]);

  function commit(next: DispatchData): boolean {
    const previous = data;
    setData(next);
    if (!supabaseClient || !session) {
      try {
        saveDispatchData(next);
        setStorageError('');
        setSyncStatus('local');
        return true;
      } catch (error) {
        setStorageError(error instanceof Error ? error.message : 'Could not save dispatch changes locally.');
        return false;
      }
    }

    setSyncStatus('syncing');
    void saveDispatchChanges(next, previous).then(() => {
      const pending = getPendingChangeCount();
      setPendingCount(pending);
      setSyncStatus(pending > 0 ? 'queued' : 'synced');
      if (pending === 0) setSyncError(getLocationImageSyncWarning());
      setStorageError('');
    }).catch((error: unknown) => {
      try {
        setPendingCount(getPendingChangeCount());
      } catch {
        setPendingCount(0);
      }
      setSyncStatus('queued');
      setSyncError(error instanceof Error ? error.message : 'The update is saved locally and waiting to sync.');
    });
    return true;
  }

  useEffect(() => {
    if (!isReady || supabaseClient) return;

    let lastResetDate: string | null;
    try {
      const savedDate = window.localStorage.getItem(DAILY_RESET_MARKER_KEY);
      const today = getServiceDate(new Date().toISOString());
      lastResetDate =
        savedDate && /^\d{4}-\d{2}-\d{2}$/.test(savedDate) && savedDate <= today
          ? savedDate
          : null;
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Could not read the daily reset date.');
      return;
    }

    const checkForDailyReset = () => {
      const now = new Date();
      const today = getServiceDate(now.toISOString());
      const yesterday = getPreviousServiceDate(today);
      const endOfDay = isEndOfServiceDay(now);
      const catchUpNeeded = lastResetDate === null || lastResetDate < yesterday;
      let nextResetDate = lastResetDate;
      let nextData = data;

      if (catchUpNeeded) {
        nextData = resetCompletedLocations(nextData, today);
        nextResetDate = yesterday;
      }
      if (endOfDay && (nextResetDate === null || nextResetDate < today)) {
        nextData = resetCompletedLocations(nextData);
        nextResetDate = today;
      }

      if (nextData !== data) {
        if (!commit(nextData)) return;
        setCompletionUndo(null);
      }
      if (!nextResetDate || nextResetDate === lastResetDate) return;

      try {
        window.localStorage.setItem(DAILY_RESET_MARKER_KEY, nextResetDate);
        lastResetDate = nextResetDate;
      } catch (error) {
        setStorageError(error instanceof Error ? error.message : 'Could not save the daily reset date.');
      }
    };

    checkForDailyReset();
    const timer = window.setInterval(checkForDailyReset, 15000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForDailyReset();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [data, isReady]);

  async function retryQueuedChanges() {
    if (!supabaseClient || !session) return;
    try {
      await flushPendingChanges();
      const pending = getPendingChangeCount();
      setPendingCount(pending);
      setSyncStatus(pending > 0 ? 'queued' : 'synced');
      if (pending === 0) setSyncError(getLocationImageSyncWarning());
    } catch (error) {
      setSyncStatus('queued');
      setSyncError(error instanceof Error ? error.message : 'Some changes are still waiting to sync.');
      try {
        setPendingCount(getPendingChangeCount());
      } catch {
        setPendingCount(0);
      }
    }
  }

  async function retryCloudConnection() {
    if (!supabaseClient || !session) return;
    setSyncStatus('syncing');
    try {
      const latest = await loadSupabaseDispatchData();
      setData(latest);
      await flushPendingChanges();
      const pending = getPendingChangeCount();
      setPendingCount(pending);
      setSyncStatus(pending > 0 ? 'queued' : 'synced');
      setSyncError(getLocationImageSyncWarning());
      setStorageError('');
    } catch (error) {
      setSyncStatus('queued');
      setSyncError(error instanceof Error ? error.message : 'Cloud sync is still unavailable.');
      try {
        setPendingCount(getPendingChangeCount());
      } catch {
        setPendingCount(0);
      }
    }
  }

  async function signIn(email: string, password: string) {
    if (!supabaseClient) return;
    setAuthError('');
    try {
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) setAuthError(error.message);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign-in request failed.');
    }
  }

  async function signOut() {
    if (!supabaseClient) return;
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) setAuthError(error.message);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign-out request failed.');
    }
  }

  function updateLocation(locationId: string, changes: Partial<PlowLocation>): boolean {
    const current = data.locations.find((location) => location.id === locationId);
    if (!current) return false;

    const nextLocation: PlowLocation = { ...current, ...changes };
    const changedAt = new Date().toISOString();
    if (changes.status === 'unassigned') nextLocation.assignedDriverId = null;
    if (changes.status === 'plowed') {
      nextLocation.plowStartedAt = nextLocation.plowStartedAt ?? changedAt;
      nextLocation.plowedAt = changedAt;
      nextLocation.plowedByDriverId = nextLocation.assignedDriverId;
    } else if (changes.status === 'in_progress') {
      if (current.status !== 'in_progress' || !nextLocation.plowStartedAt) {
        nextLocation.plowStartedAt = changedAt;
      }
      nextLocation.plowedAt = null;
      nextLocation.plowedByDriverId = null;
    } else if (changes.status) {
      nextLocation.plowStartedAt = null;
      nextLocation.plowedAt = null;
      nextLocation.plowedByDriverId = null;
    }

    const newHistoryEntry =
      changes.status === 'plowed' && current.status !== 'plowed'
        ? createJobHistoryEntry(nextLocation, data.drivers, nextLocation.plowStartedAt, nextLocation.plowedAt!)
        : null;
    return commit({
      ...data,
      locations: data.locations.map((location) => (location.id === locationId ? nextLocation : location)),
      history: newHistoryEntry ? [...data.history, newHistoryEntry] : data.history,
    });
    setCompletionUndo((undo) => (undo?.locationId === locationId ? null : undo));
  }

  function assignDriver(location: PlowLocation, driverId: string) {
    const assignedDriverId = driverId || null;
    let status = location.status;
    if (assignedDriverId && status === 'unassigned') status = 'assigned';
    if (!assignedDriverId && (status === 'assigned' || status === 'in_progress')) status = 'unassigned';
    const changes: Partial<PlowLocation> = { assignedDriverId };
    if (status !== location.status) changes.status = status;
    updateLocation(location.id, changes);
  }

  async function addLocation(details: LocationFormValues) {
    const id = `loc-${crypto.randomUUID()}`;
    const imageUrl = details.imageFile
      ? await saveLocationImage(id, details.imageFile)
      : details.imageUrl;
    const location: PlowLocation = {
      id,
      name: details.name,
      address: details.address,
      imageUrl,
      latitude: details.latitude,
      longitude: details.longitude,
      notes: details.notes,
      status: 'unassigned',
      needsSalt: false,
      assignedDriverId: null,
      plowStartedAt: null,
      plowedAt: null,
      plowedByDriverId: null,
    };
    const saved = commit({ ...data, locations: [...data.locations, location] });
    if (!saved) throw new Error('Could not save this location in this browser.');
    setSelectedId(location.id);
    setShowLocationForm(false);
  }

  async function editLocation(locationId: string, details: LocationFormValues) {
    const current = data.locations.find((location) => location.id === locationId);
    if (!current) throw new Error('This location is no longer available.');
    const imageUrl = details.imageFile
      ? await saveLocationImage(locationId, details.imageFile)
      : details.imageUrl;
    if (!details.imageFile && !details.imageUrl && current.imageUrl) {
      await removeLocationImage(locationId, current.imageUrl);
    }
    const saved = updateLocation(locationId, {
      name: details.name,
      address: details.address,
      imageUrl,
      latitude: details.latitude,
      longitude: details.longitude,
      notes: details.notes,
    });
    if (!saved) throw new Error('Could not save this location in this browser.');
  }

  function removeLocation(location: PlowLocation) {
    if (!window.confirm(`Remove "${location.name}" from the service locations? This cannot be undone.`)) {
      return;
    }

    const locations = data.locations.filter((item) => item.id !== location.id);
    commit({ ...data, locations });
    if (selectedId === location.id) setSelectedId(locations[0]?.id ?? '');
    setCompletionUndo((undo) => (undo?.locationId === location.id ? null : undo));
  }

  function startNewDay() {
    if (counts.queued === 0) return;
    const confirmed = window.confirm(
      `Start a new day? This keeps all locations, unassigns every driver, and resets the dispatch queue for ${counts.queued} ${counts.queued === 1 ? 'location' : 'locations'}. Job history will be kept.`,
    );
    if (!confirmed) return;

    commit(resetDispatchQueue(data));
    setCompletionUndo(null);
  }

  function markStopPlowed(locationId: string) {
    if (!driverForView || !activeTimeEntryForView) return;
    const location = data.locations.find((item) => item.id === locationId);
    if (
      !location ||
      location.assignedDriverId !== driverForView.id ||
      (location.status !== 'assigned' && location.status !== 'in_progress')
    ) {
      return;
    }

    const plowedAt = new Date().toISOString();
    const historyEntry = createJobHistoryEntry(
      location,
      data.drivers,
      location.plowStartedAt ?? plowedAt,
      plowedAt,
    );
    setCompletionUndo({
      locationId,
      driverId: driverForView.id,
      historyId: historyEntry.id,
      previousStatus: location.status,
      previousPlowStartedAt: location.plowStartedAt,
      previousPlowedAt: location.plowedAt,
      previousPlowedByDriverId: location.plowedByDriverId,
    });
    commit({
      ...data,
      history: [...data.history, historyEntry],
      locations: data.locations.map((item) =>
        item.id === locationId
          ? {
              ...item,
              status: 'plowed',
              plowStartedAt: item.plowStartedAt ?? plowedAt,
              plowedAt,
              plowedByDriverId: driverForView.id,
            }
          : item,
      ),
    });
  }

  function startStop(locationId: string) {
    if (!driverForView || !activeTimeEntryForView) return;
    const location = data.locations.find((item) => item.id === locationId);
    if (
      !location ||
      location.assignedDriverId !== driverForView.id ||
      location.status !== 'assigned'
    ) {
      return;
    }

    updateLocation(locationId, { status: 'in_progress' });
  }

  function clockInDriver(
    activities: DriverActivity[],
    locationId: string,
    vehicle: DriverVehicle,
    vehicleOther: string,
  ): boolean {
    if (!driverForView || data.timeEntries.some(
      (entry) => entry.driverId === driverForView.id && entry.clockedOutAt === null,
    )) {
      return false;
    }

    const location = locationId ? data.locations.find((item) => item.id === locationId) : null;
    if (
      (vehicle === 'other' && !vehicleOther.trim()) ||
      (locationId && !location) ||
      (!location && activities.some((activity) => activity === 'plowing' || activity === 'salting'))
    ) {
      return false;
    }

    const entry: DriverTimeEntry = {
      id: `time-${crypto.randomUUID()}`,
      driverId: driverForView.id,
      driverName: driverForView.name,
      clockedInAt: new Date().toISOString(),
      clockedOutAt: null,
      activities,
      locationId: location?.id ?? null,
      locationName: location?.name ?? null,
      vehicle,
      vehicleOther: vehicle === 'other' ? vehicleOther.trim() : null,
      reviewConfirmedAt: null,
      reviewServiceDate: null,
    };
    return commit({ ...data, timeEntries: [...data.timeEntries, entry] });
  }

  function clockOutDriver(entryId: string, confirmEndOfDay: boolean): boolean {
    const entry = data.timeEntries.find(
      (item) => item.id === entryId && item.driverId === driverForView?.id,
    );
    if (!entry || entry.clockedOutAt !== null) return false;

    const clockedOutAt = new Date(Math.max(Date.now(), Date.parse(entry.clockedInAt))).toISOString();
    const reviewConfirmedAt = confirmEndOfDay ? clockedOutAt : null;
    return commit({
      ...data,
      timeEntries: data.timeEntries.map((item) =>
        item.id === entry.id
          ? {
              ...item,
              clockedOutAt,
              reviewConfirmedAt,
              reviewServiceDate: reviewConfirmedAt ? getServiceDate(reviewConfirmedAt) : null,
            }
          : item,
      ),
    });
  }

  function changeDriverActivity(
    entryId: string,
    activities: DriverActivity[],
    locationId: string,
    vehicle: DriverVehicle,
    vehicleOther: string,
  ): boolean {
    const entry = data.timeEntries.find(
      (item) => item.id === entryId && item.driverId === driverForView?.id,
    );
    const location = locationId ? data.locations.find((item) => item.id === locationId) : null;
    if (
      !entry ||
      entry.clockedOutAt !== null ||
      (vehicle === 'other' && !vehicleOther.trim()) ||
      (locationId && !location) ||
      (!location && activities.some((activity) => activity === 'plowing' || activity === 'salting'))
    ) {
      return false;
    }

    const changedAt = new Date(Math.max(Date.now(), Date.parse(entry.clockedInAt))).toISOString();
    const nextEntry: DriverTimeEntry = {
      id: `time-${crypto.randomUUID()}`,
      driverId: entry.driverId,
      driverName: entry.driverName,
      clockedInAt: changedAt,
      clockedOutAt: null,
      activities,
      locationId: location?.id ?? null,
      locationName: location?.name ?? null,
      vehicle,
      vehicleOther: vehicle === 'other' ? vehicleOther.trim() : null,
      reviewConfirmedAt: null,
      reviewServiceDate: null,
    };
    return commit({
      ...data,
      timeEntries: [
        ...data.timeEntries.map((item) =>
          item.id === entry.id ? { ...item, clockedOutAt: changedAt } : item,
        ),
        nextEntry,
      ],
    });
  }

  function undoLastCompletion() {
    if (!completionUndo) return;
    const location = data.locations.find((item) => item.id === completionUndo.locationId);
    if (!location || location.status !== 'plowed' || location.plowedByDriverId !== completionUndo.driverId) {
      setCompletionUndo(null);
      return;
    }

    commit({
      ...data,
      history: data.history.filter((item) => item.id !== completionUndo.historyId),
      locations: data.locations.map((item) =>
        item.id === completionUndo.locationId
          ? {
              ...item,
              status: completionUndo.previousStatus,
              plowStartedAt: completionUndo.previousPlowStartedAt,
              plowedAt: completionUndo.previousPlowedAt,
              plowedByDriverId: completionUndo.previousPlowedByDriverId,
            }
          : item,
      ),
    });
    setCompletionUndo(null);
  }

  function addDriver(name: string, phone: string) {
    const driver: Driver = {
      id: `driver-${crypto.randomUUID()}`,
      name,
      phone,
      active: true,
    };
    commit({ ...data, drivers: [...data.drivers, driver] });
  }

  function toggleDriver(driverId: string) {
    commit({
      ...data,
      drivers: data.drivers.map((driver) =>
        driver.id === driverId ? { ...driver, active: !driver.active } : driver,
      ),
    });
  }

  async function unlockDispatcherView(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDispatcherGateBusy(true);
    setDispatcherGateError('');
    try {
      const response = await fetch('/api/dispatcher-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: dispatcherPassword }),
      });
      const result = await response.json() as { authenticated?: boolean; error?: string };
      if (!response.ok || !result.authenticated) {
        setDispatcherGateError(result.error ?? 'Dispatcher access could not be unlocked.');
        return;
      }
      setDispatcherPassword('');
      setDispatcherGateStatus('unlocked');
    } catch {
      setDispatcherGateError('Dispatcher password service is unavailable. Try again when the server is running.');
    } finally {
      setDispatcherGateBusy(false);
    }
  }

  async function lockDispatcherView() {
    setDispatcherGateBusy(true);
    setDispatcherGateError('');
    try {
      const response = await fetch('/api/dispatcher-session', { method: 'DELETE' });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        setDispatcherGateError(result.error ?? 'Dispatcher access could not be locked.');
        return;
      }
      setDispatcherGateStatus('locked');
    } catch {
      setDispatcherGateError('Dispatcher password service is unavailable. Try again when the server is running.');
    } finally {
      setDispatcherGateBusy(false);
    }
  }

  if (supabaseClient && !authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-5 text-sm font-semibold text-slate-500">
        Connecting to Supabase…
      </div>
    );
  }

  if (supabaseClient && !session) {
    return <SupabaseSignIn error={authError} onSignIn={signIn} />;
  }

  if (supabaseClient && session && !hasValidDispatchRole) {
    return <DispatchRoleRequired onSignOut={signOut} />;
  }

  if (supabaseClient && session && !isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-5 text-sm font-semibold text-slate-500">
        Loading shared dispatch data…
      </div>
    );
  }

  if (isDriverAccount && isReady && !driverForView) {
    return <DriverProfileRequired onSignOut={signOut} />;
  }

  const effectiveViewMode: ViewMode = isDriverAccount ? 'driver' : viewMode;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-5 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy text-white shadow-sm">
              <Snowflake size={22} strokeWidth={2.2} />
            </div>
            <div>
              <div className="text-[15px] font-extrabold tracking-tight text-navy">Fehling Excavating</div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-slate-400">PLOWING SERVICES</div>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-full bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 sm:flex">
            <MapPin size={14} className="text-teal" />
            Aurora, Indiana
            <ChevronDown size={14} className="text-slate-400" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs font-medium text-slate-600 md:flex">
              <CloudSnow size={17} className="text-blue-500" />
              24° <span className="text-slate-400">·</span> Light snow
            </div>
            <span className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
              effectiveViewMode === 'driver' && !activeTimeEntryForView
                ? 'bg-slate-100 text-slate-600'
                : 'bg-emerald-50 text-emerald-700'
            }`}>
              <span className={`h-1.5 w-1.5 rounded-full ${
                effectiveViewMode === 'driver' && !activeTimeEntryForView
                  ? 'bg-slate-400'
                  : 'animate-pulse bg-emerald-500'
              }`} />
              {effectiveViewMode === 'driver'
                ? !driverForView
                  ? 'Select driver'
                  : activeTimeEntryForView
                    ? 'Clocked in'
                    : 'Clocked out'
                : 'Shift live'}
            </span>
            {isSupabaseConfigured ? (
              <span className={`hidden rounded-full px-2.5 py-1.5 text-[10px] font-bold sm:inline ${
                syncStatus === 'queued' ? 'bg-amber-50 text-amber-800' :
                  syncStatus === 'syncing' ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'
              }`}>
                {syncStatus === 'queued'
                  ? `${pendingCount} queued`
                  : syncStatus === 'syncing' ? 'Syncing' : 'Synced'}
              </span>
            ) : (
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-1.5 text-[10px] font-bold text-slate-500 sm:inline">
                Local mode
              </span>
            )}
            {session && (
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex min-h-9 items-center rounded-lg border border-line px-2.5 py-2 text-[10px] font-bold text-slate-500 hover:bg-slate-50"
              >
                Sign out
              </button>
            )}
            <div className="hidden h-9 w-9 items-center justify-center rounded-full bg-[#dce9ef] text-xs font-bold text-navy sm:flex">
              AD
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-5 pb-12 pt-7 sm:px-8">
        <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-400">
              <span>OPERATIONS</span>
              <span className="text-slate-300">/</span>
              <span className="text-teal">SNOW RESPONSE</span>
            </div>
            <h1 className="text-[27px] font-extrabold tracking-tight text-navy sm:text-[32px]">
              {mainTab === 'history' ? 'Job history' : effectiveViewMode === 'driver' ? 'Driver stops' : 'Snow Dispatch'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {mainTab === 'history'
                ? 'Review completed plow jobs by service day.'
                : effectiveViewMode === 'driver'
                ? 'Your assigned stops, ready for the road.'
                : 'Track crews, assign service stops, and keep the roads moving.'}
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <div className="inline-flex flex-wrap rounded-xl border border-line bg-white p-1 shadow-sm" role="group" aria-label="App view">
              {(!supabaseClient || isDispatcherAccount) && (
                <button
                  type="button"
                  aria-pressed={mainTab === 'dispatch' && effectiveViewMode === 'dispatcher'}
                  onClick={() => { setViewMode('dispatcher'); setMainTab('dispatch'); }}
                  className={`min-h-10 rounded-lg px-3 text-xs font-bold transition sm:px-4 ${
                    mainTab === 'dispatch' && effectiveViewMode === 'dispatcher' ? 'bg-navy text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  Dispatcher View
                </button>
              )}
              {!isDriverAccount && (
                <button
                  type="button"
                  aria-pressed={mainTab === 'dispatch' && effectiveViewMode === 'driver'}
                  onClick={() => { setViewMode('driver'); setMainTab('dispatch'); }}
                  className={`min-h-10 rounded-lg px-3 text-xs font-bold transition sm:px-4 ${
                    mainTab === 'dispatch' && effectiveViewMode === 'driver' ? 'bg-navy text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  Driver View
                </button>
              )}
              <button
                type="button"
                aria-pressed={mainTab === 'history'}
                onClick={() => setMainTab('history')}
                className={`min-h-10 rounded-lg px-3 text-xs font-bold transition sm:px-4 ${
                  mainTab === 'history' ? 'bg-navy text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                History
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Clock3 size={15} />
              <span>{new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</span>
              <span className="ml-1 rounded-md bg-white px-2 py-1 font-bold text-slate-600 shadow-sm">DAY SHIFT</span>
              {mainTab === 'dispatch' && effectiveViewMode === 'dispatcher' && dispatcherGateStatus === 'unlocked' && (
                <button
                  type="button"
                  onClick={() => void lockDispatcherView()}
                  disabled={dispatcherGateBusy}
                  className="ml-1 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                >
                  <LockKeyhole size={13} />
                  Lock view
                </button>
              )}
            </div>
          </div>
        </div>

        {storageError && (
          <div className="mb-5 flex items-start justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
            <div>
              <strong className="mr-1">Local data notice:</strong>
              {storageError}
            </div>
            <button type="button" onClick={() => setStorageError('')} aria-label="Dismiss notice" className="shrink-0 rounded p-1 hover:bg-amber-100">
              <X size={16} />
            </button>
          </div>
        )}

        {(syncError || syncStatus === 'queued') && (
          <div className="mb-5 flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center" role="alert">
            <div>
              <strong className="mr-1">{pendingCount > 0 ? `${pendingCount} change${pendingCount === 1 ? '' : 's'} queued.` : 'Sync needs attention.'}</strong>
              {syncError || 'Changes are saved on this device and waiting to sync.'}
            </div>
            {isSupabaseConfigured && session && (
              <button
                type="button"
                onClick={() => void retryCloudConnection()}
                disabled={syncStatus === 'syncing'}
                className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-white px-4 text-xs font-extrabold text-amber-900 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-60"
              >
                {syncStatus === 'syncing' ? 'Retrying…' : 'Retry sync'}
              </button>
            )}
          </div>
        )}

        {mainTab === 'history' ? (
          <JobHistoryView history={viewData.history} />
        ) : effectiveViewMode === 'driver' ? (
          <DriverStopsView
            driver={driverForView}
            drivers={isDriverAccount ? (driverForView ? [driverForView] : []) : activeDrivers}
            allowDriverSelection={!isDriverAccount}
            locations={viewData.locations}
            timeEntries={viewData.timeEntries}
            undo={completionUndo?.driverId === driverForView?.id ? completionUndo : null}
            onSelectDriver={setDriverFilterId}
            onClockIn={clockInDriver}
            onClockOut={clockOutDriver}
            onChangeActivity={changeDriverActivity}
            onStart={startStop}
            onComplete={markStopPlowed}
            onUndo={undoLastCompletion}
          />
        ) : dispatcherGateStatus !== 'unlocked' ? (
          <DispatcherPasswordGate
            status={dispatcherGateStatus}
            password={dispatcherPassword}
            error={dispatcherGateError}
            busy={dispatcherGateBusy}
            onPasswordChange={setDispatcherPassword}
            onSubmit={unlockDispatcherView}
          />
        ) : (
          <>
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            onClick={startNewDay}
            disabled={counts.queued === 0}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-bold text-navy shadow-sm transition hover:border-teal/40 hover:text-teal disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Snowflake size={16} />
            New Day
          </button>
        </div>
        <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard title="Needs assignment" value={counts.unassigned} caption="Locations waiting" icon={<MapPin size={18} />} tone="orange" />
          <MetricCard title="In progress" value={counts.in_progress} caption="Crews on site" icon={<Activity size={18} />} tone="blue" trend="Live" />
          <MetricCard title="Completed" value={counts.plowed} caption="Stops cleared" icon={<CheckCircle2 size={18} />} tone="green" />
          <MetricCard title="Active drivers" value={activeDrivers.length} caption={`${data.drivers.length} drivers on roster`} icon={<Users size={18} />} tone="purple" />
        </section>

        <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-card">
          <div className="flex flex-col gap-4 border-b border-line px-5 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div>
              <h2 className="text-base font-bold text-navy">Service locations</h2>
              <p className="mt-0.5 text-xs text-slate-400">{data.locations.length} stops across the Aurora service area</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => setShowLocationForm((open) => !open)}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-navy px-3 text-xs font-bold text-white transition hover:bg-[#1a4268]"
              >
                <Plus size={15} />
                Add location
              </button>
              <label className="relative block sm:w-56">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search locations"
                  className="w-full rounded-lg border border-line bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none transition focus:border-teal focus:bg-white"
                />
              </label>
              <div className="scrollbar-thin flex items-center gap-1 overflow-x-auto pb-0.5">
                {STATUS_FILTERS.map(({ value, label }) => {
                  const selected = filter === value;
                  return (
                    <button
                      type="button"
                      key={value}
                      onClick={() => setFilter(value)}
                      className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-[11px] font-bold transition ${
                        selected ? 'bg-navy text-white' : 'text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {showLocationForm && (
            <div className="border-b border-line bg-slate-50/60 p-4 sm:p-5 lg:px-6">
              <LocationForm onSave={addLocation} onCancel={() => setShowLocationForm(false)} />
            </div>
          )}

          <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(340px,0.9fr)]">
            <div className="border-b border-line p-4 sm:p-5 lg:border-b-0 lg:border-r lg:p-6">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-navy">Service area map</h3>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Dearborn County, IN <span className="px-1">·</span> Boone County, KY <span className="px-1">·</span> Miami Fort
                  </p>
                </div>
                <span className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-500 shadow-sm">
                  <Navigation size={12} className="text-teal" />
                  REGIONAL VIEW
                </span>
              </div>
              <div className="map-grid relative h-[300px] overflow-hidden rounded-xl border border-[#dce7e4] sm:h-[390px]">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 800 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                  <polygon
                    points={projectMapPath(DEARBORN_COUNTY_OUTLINE, mapBounds)}
                    fill="rgba(21,155,145,.09)"
                    stroke="rgba(21,125,120,.58)"
                    strokeWidth="2"
                    strokeDasharray="7 6"
                  />
                  <polygon
                    points={projectMapPath(BOONE_COUNTY_OUTLINE, mapBounds)}
                    fill="rgba(68,111,179,.08)"
                    stroke="rgba(68,111,179,.54)"
                    strokeWidth="2"
                    strokeDasharray="7 6"
                  />
                  <polyline className="map-river" points={projectMapPath(OHIO_RIVER_PATH, mapBounds)} />
                  {REGIONAL_ROADS.map((road, index) => (
                    <polyline
                      key={index}
                      className={index === 0 ? 'map-road' : 'map-road-minor'}
                      points={projectMapPath(road, mapBounds)}
                    />
                  ))}
                  {[
                    { label: 'DEARBORN COUNTY', latitude: 39.035, longitude: -85.07, color: '#378780' },
                    { label: 'BOONE COUNTY, KY', latitude: 38.91, longitude: -84.67, color: '#5579a8' },
                  ].map((area) => {
                    const point = projectMapPoint(area.latitude, area.longitude, mapBounds);
                    return (
                      <text
                        key={area.label}
                        x={point.x}
                        y={point.y}
                        fill={area.color}
                        fontSize="13"
                        fontWeight="800"
                        letterSpacing="1.5"
                        textAnchor="middle"
                      >
                        {area.label}
                      </text>
                    );
                  })}
                  <text
                    x={projectMapPoint(39.045, -84.91, mapBounds).x}
                    y={projectMapPoint(39.045, -84.91, mapBounds).y}
                    fill="#496d64"
                    fontSize="11"
                    fontWeight="800"
                    letterSpacing="1.3"
                    textAnchor="middle"
                  >
                    AURORA
                  </text>
                  <text
                    x={projectMapPoint(39.085, -84.82, mapBounds).x}
                    y={projectMapPoint(39.085, -84.82, mapBounds).y}
                    fill="#72939a"
                    fontSize="10"
                    fontWeight="700"
                    letterSpacing="1.5"
                    textAnchor="middle"
                  >
                    OHIO RIVER
                  </text>
                </svg>
                <div className="absolute left-3 top-3 rounded-lg border border-white/80 bg-white/90 px-3 py-2 shadow-sm backdrop-blur sm:left-4 sm:top-4">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400">SERVICE COVERAGE</div>
                  <div className="mt-0.5 text-xs font-extrabold text-navy">Dearborn · Boone · Miami Fort</div>
                </div>
                {(() => {
                  const point = projectMapPoint(
                    MIAMI_FORT_PLANT.latitude,
                    MIAMI_FORT_PLANT.longitude,
                    mapBounds,
                  );
                  return (
                    <div
                      className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full border border-white bg-violet-700 px-2 py-1 text-[9px] font-extrabold text-white shadow-md sm:px-2.5 sm:text-[10px]"
                      style={{ left: `${point.left}%`, top: `${point.top}%` }}
                    >
                      <Zap size={12} fill="currentColor" />
                      MIAMI FORT
                    </div>
                  );
                })()}
                {filteredLocations.map((location) => {
                  const point = projectMapPoint(location.latitude, location.longitude, mapBounds);
                  const isSelected = selectedId === location.id;
                  const status = STATUS_META[location.status];
                  return (
                    <button
                      type="button"
                      key={location.id}
                      onClick={() => setSelectedId(location.id)}
                      aria-label={`${location.name}, ${status.label}${location.needsSalt ? ', needs salting' : ''}`}
                      className={`map-pin absolute z-10 flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-white shadow-lg transition hover:scale-110 ${
                        location.status === 'plowed' ? 'bg-emerald-500' :
                          location.status === 'in_progress' ? 'bg-amber-500' :
                            location.status === 'assigned' ? 'bg-blue-500' : 'bg-slate-500'
                      } ${isSelected ? 'scale-110 ring-4 ring-white/70' : ''}`}
                      style={{ left: `${point.left}%`, top: `${point.top}%` }}
                    >
                      {location.status === 'plowed' ? <Check size={15} className="text-white" strokeWidth={3} /> : <Truck size={15} className="text-white" />}
                      {location.needsSalt && (
                        <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-orange-500 text-white">
                          <Droplets size={9} />
                        </span>
                      )}
                    </button>
                  );
                })}
                {filteredLocations.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="rounded-lg bg-white/90 px-3 py-2 text-xs font-semibold text-slate-500 shadow-sm">
                      No locations match these filters
                    </span>
                  </div>
                )}
                <div className="absolute bottom-3 left-3 flex flex-wrap gap-x-3 gap-y-1.5 rounded-lg border border-white/70 bg-white/90 px-3 py-2 shadow-sm backdrop-blur">
                  {(['unassigned', 'assigned', 'in_progress', 'plowed'] as PlowStatus[]).map((status) => (
                    <span key={status} className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                      <span className={`h-2 w-2 rounded-full ${STATUS_META[status].dot}`} />
                      {STATUS_META[status].label}
                    </span>
                  ))}
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                    <Droplets size={12} className="text-orange-500" />
                    Needs salt
                  </span>
                </div>
              </div>

            </div>

            <aside className="min-w-0">
              <div className="border-b border-line p-4 sm:p-5">
                {selectedLocation ? (
                  <LocationDetails
                    key={selectedLocation.id}
                    location={selectedLocation}
                    drivers={data.drivers}
                    activeDrivers={activeDrivers}
                    onAssign={(driverId) => assignDriver(selectedLocation, driverId)}
                    onEdit={(details) => editLocation(selectedLocation.id, details)}
                    onRemove={() => removeLocation(selectedLocation)}
                    onToggleSalt={() => updateLocation(selectedLocation.id, { needsSalt: !selectedLocation.needsSalt })}
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-slate-500">
                    Select a map marker or dispatch location to view its details.
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <div>
                  <h3 className="text-sm font-bold text-navy">Dispatch queue</h3>
                  <p className="mt-0.5 text-[11px] text-slate-400">{filteredLocations.length} matching locations</p>
                </div>
                <button type="button" onClick={() => { setFilter('all'); setQuery(''); }} className="text-[11px] font-bold text-teal hover:text-teal/80">
                  Clear filters
                </button>
              </div>
              <div className="scrollbar-thin max-h-[690px] space-y-2 overflow-y-auto p-3 sm:p-4">
                {filteredLocations.map((location) => {
                  const driver = data.drivers.find((item) => item.id === location.assignedDriverId);
                  const isSelected = location.id === selectedId;
                  const status = STATUS_META[location.status];
                  return (
                    <button
                      type="button"
                      key={location.id}
                      onClick={() => setSelectedId(location.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition ${
                        isSelected ? 'border-teal/40 bg-teal/[0.04] shadow-sm' : 'border-transparent bg-slate-50/80 hover:border-line hover:bg-white'
                      }`}
                    >
                      <div className="mb-2.5 flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isSelected ? 'bg-teal/10 text-teal' : 'bg-white text-slate-500'}`}>
                            <MapPin size={16} />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-bold text-navy">{location.name}</div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-400">{location.address}</div>
                          </div>
                        </div>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${status.className}`}>
                            {status.label}
                          </span>
                          {location.needsSalt && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-1 text-[9px] font-bold text-orange-800">
                              <Droplets size={10} />
                              Salt
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-[11px]">
                        <span className="flex items-center gap-1.5 text-slate-500">
                          <Truck size={13} className="text-slate-400" />
                          {driver ? driver.name : 'No driver assigned'}
                        </span>
                        <span className="flex flex-col items-end gap-1 font-semibold">
                          {location.plowStartedAt && (
                            <span className="text-amber-700">Started {formatTime(location.plowStartedAt)}</span>
                          )}
                          {location.plowedAt && (
                            <span className="text-emerald-700">Completed {formatTime(location.plowedAt)}</span>
                          )}
                          {location.status === 'in_progress' && (
                            <span className="flex items-center gap-1 text-amber-700">
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" /> On site
                            </span>
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
                {filteredLocations.length === 0 && (
                  <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center">
                    <Search size={19} className="mx-auto text-slate-300" />
                    <p className="mt-2 text-sm font-semibold text-slate-600">No matching locations</p>
                    <p className="mt-1 text-xs text-slate-400">Try another search or status filter.</p>
                  </div>
                )}
                {!isReady && <p className="px-2 py-1 text-[10px] text-slate-400">Loading saved dispatch data…</p>}
              </div>
              <div className="border-t border-line bg-slate-50/70 px-5 py-3 text-[10px] text-slate-400">
                Local demo data <span className="px-1">·</span> Changes save in this browser
              </div>
            </aside>
          </div>
        </section>

        <DriverTimeLog data={data} />

        <DriverRoster
          drivers={data.drivers}
          activeCount={activeDrivers.length}
          onAdd={addDriver}
          onToggle={toggleDriver}
        />
          </>
        )}

        <div className="mt-4 flex flex-col justify-between gap-2 px-1 text-[11px] text-slate-400 sm:flex-row sm:items-center">
          <span className="flex items-center gap-1.5"><CloudSnow size={13} /> Aurora winter response <span className="px-0.5">·</span> Operations dashboard</span>
          <span>{isSupabaseConfigured ? 'Dispatch data synced with Supabase' : 'Dispatch data stored locally on this device'}</span>
        </div>
      </main>
    </div>
  );
}

function MetricCard({
  title,
  value,
  caption,
  icon,
  tone,
  trend,
}: {
  title: string;
  value: number;
  caption: string;
  icon: React.ReactNode;
  tone: 'orange' | 'blue' | 'green' | 'purple';
  trend?: string;
}) {
  const tones = {
    orange: 'bg-orange-50 text-orange-600',
    blue: 'bg-blue-50 text-blue-600',
    green: 'bg-emerald-50 text-emerald-600',
    purple: 'bg-violet-50 text-violet-600',
  };

  return (
    <div className="rounded-xl border border-line bg-white p-4 shadow-card sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 sm:text-xs">{title}</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[27px] font-extrabold leading-none tracking-tight text-navy">{value}</span>
            {trend && (
              <span className="flex items-center text-[10px] font-bold text-teal">
                <ArrowUpRight size={12} /> {trend}
              </span>
            )}
          </div>
        </div>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tones[tone]}`}>{icon}</span>
      </div>
      <p className="mt-2.5 flex items-center gap-1 text-[10px] text-slate-400 sm:text-[11px]">
        {tone === 'orange' && value > 0 ? <ArrowDownRight size={12} className="text-orange-500" /> : null}
        {caption}
      </p>
    </div>
  );
}

function LocationForm({
  initialLocation,
  onSave,
  onCancel,
}: {
  initialLocation?: PlowLocation;
  onSave: (location: LocationFormValues) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialLocation?.name ?? '');
  const [address, setAddress] = useState(initialLocation?.address ?? '');
  const [latitude, setLatitude] = useState(String(initialLocation?.latitude ?? 39.0582));
  const [longitude, setLongitude] = useState(String(initialLocation?.longitude ?? -84.9019));
  const [notes, setNotes] = useState(initialLocation?.notes ?? '');
  const [imageUrl, setImageUrl] = useState(initialLocation?.imageUrl ?? null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [geocodeStatus, setGeocodeStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [geocodeError, setGeocodeError] = useState('');
  const [isGeocoding, setIsGeocoding] = useState(false);
  const resolvedAddress = useRef(initialLocation?.address.trim() ?? '');
  const resolvedCoordinates = useRef({
    latitude: initialLocation?.latitude ?? 39.0582,
    longitude: initialLocation?.longitude ?? -84.9019,
  });
  const geocodeController = useRef<AbortController | null>(null);
  const pendingGeocode = useRef<{ address: string; promise: Promise<GeoCoordinates> } | null>(null);
  const imagePreviewUrl = filePreviewUrl ?? imageUrl;

  useEffect(() => {
    if (!imageFile) {
      setFilePreviewUrl(null);
      return;
    }

    const previewUrl = URL.createObjectURL(imageFile);
    setFilePreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile]);

  useEffect(() => () => geocodeController.current?.abort(), []);

  function resolveAddress(query: string): Promise<GeoCoordinates> {
    const normalizedAddress = query.trim();
    if (!normalizedAddress) {
      return Promise.reject(new Error('Enter an address before looking up coordinates.'));
    }
    if (normalizedAddress === resolvedAddress.current) {
      return Promise.resolve(resolvedCoordinates.current);
    }
    if (pendingGeocode.current?.address === normalizedAddress) {
      return pendingGeocode.current.promise;
    }

    geocodeController.current?.abort();
    const controller = new AbortController();
    geocodeController.current = controller;
    setIsGeocoding(true);
    setGeocodeStatus('loading');
    setGeocodeError('');

    const promise = geocodeAddress(normalizedAddress, controller.signal)
      .then((coordinates) => {
        if (geocodeController.current !== controller) {
          throw new DOMException('Address lookup canceled.', 'AbortError');
        }
        resolvedAddress.current = normalizedAddress;
        resolvedCoordinates.current = coordinates;
        setLatitude(String(coordinates.latitude));
        setLongitude(String(coordinates.longitude));
        setGeocodeStatus('success');
        return coordinates;
      })
      .catch((error: unknown) => {
        if (geocodeController.current === controller) {
          setGeocodeStatus('error');
          setGeocodeError(error instanceof Error ? error.message : 'Address lookup failed.');
        }
        throw error;
      })
      .finally(() => {
        if (geocodeController.current === controller) {
          geocodeController.current = null;
          pendingGeocode.current = null;
          setIsGeocoding(false);
        }
      });
    pendingGeocode.current = { address: normalizedAddress, promise };
    return promise;
  }

  function handleAddressBlur() {
    if (!address.trim() || address.trim() === resolvedAddress.current) return;
    void resolveAddress(address).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setGeocodeError(error instanceof Error ? error.message : 'Address lookup failed.');
      }
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    setIsSaving(true);
    try {
      const currentAddress = address.trim();
      const coordinates = currentAddress === resolvedAddress.current
        ? {
            latitude: Number(latitude),
            longitude: Number(longitude),
          }
        : await resolveAddress(currentAddress);
      await onSave({
        name: name.trim(),
        address: currentAddress,
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        notes: notes.trim(),
        imageUrl,
        imageFile,
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save this location.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-line bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4">
        <h3 className="text-sm font-bold text-navy">{initialLocation ? 'Edit service location' : 'Add a service location'}</h3>
        <p className="mt-1 text-xs text-slate-500">
          {initialLocation
            ? 'Update its address, map pin, site notes, or reference image.'
            : 'New locations start as unassigned. Set the address, map coordinates, and optional site image.'}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="block sm:col-span-1 lg:col-span-2">
          <span className="mb-1.5 block text-[11px] font-bold text-slate-600">Location name</span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. North parking lot"
            required
            className="min-h-11 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-teal"
          />
        </label>
        <label className="block sm:col-span-1 lg:col-span-4">
          <span className="mb-1.5 block text-[11px] font-bold text-slate-600">Address</span>
          <input
            type="text"
            value={address}
            onChange={(event) => {
              const nextAddress = event.target.value;
              setAddress(nextAddress);
              setFormError('');
              if (pendingGeocode.current && pendingGeocode.current.address !== nextAddress.trim()) {
                geocodeController.current?.abort();
                geocodeController.current = null;
                pendingGeocode.current = null;
                setIsGeocoding(false);
              }
              setGeocodeStatus(nextAddress.trim() === resolvedAddress.current ? 'success' : 'idle');
              setGeocodeError('');
            }}
            onBlur={handleAddressBlur}
            placeholder="Street address, Aurora, IN"
            required
            className="min-h-11 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-teal"
          />
          <span
            className={`mt-1 block text-[10px] ${geocodeError ? 'text-rose-700' : 'text-slate-500'}`}
            aria-live="polite"
            role={geocodeError ? 'alert' : undefined}
          >
            {isGeocoding
              ? 'Finding coordinates...'
              : geocodeError
                ? geocodeError
                : geocodeStatus === 'success'
                  ? 'Coordinates updated from the address.'
                  : 'Coordinates update when you leave this field. Address lookup uses OpenStreetMap.'}
          </span>
        </label>
        <div className="sm:col-span-2 lg:col-span-6">
          <span className="mb-1.5 block text-[11px] font-bold text-slate-600">Location image</span>
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-line bg-slate-50 p-3 sm:flex-row sm:items-center">
            {imagePreviewUrl ? (
              <img
                src={imagePreviewUrl}
                alt={`${name || 'Location'} site`}
                className="h-28 w-full rounded-md object-cover sm:w-40"
              />
            ) : (
              <div className="flex h-20 w-full items-center justify-center rounded-md bg-white text-slate-400 sm:w-40">
                <ImagePlus size={25} />
              </div>
            )}
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <label className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-line bg-white px-3 text-xs font-bold text-navy transition hover:bg-slate-100">
                <ImagePlus size={15} />
                {imagePreviewUrl ? 'Choose another image' : 'Choose image'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    setImageFile(event.target.files?.[0] ?? null);
                    setFormError('');
                    event.target.value = '';
                  }}
                />
              </label>
              {imagePreviewUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setImageFile(null);
                    setImageUrl(null);
                  }}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold text-rose-700 transition hover:bg-rose-50"
                >
                  <X size={14} />
                  Remove image
                </button>
              )}
              <p className="w-full text-[11px] text-slate-500">JPG, PNG, or WebP; images are optimized before saving.</p>
            </div>
          </div>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold text-slate-600">Latitude</span>
          <input
            type="number"
            min="-90"
            max="90"
            step="any"
            value={latitude}
            onChange={(event) => setLatitude(event.target.value)}
            required
            className="min-h-11 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-teal"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold text-slate-600">Longitude</span>
          <input
            type="number"
            min="-180"
            max="180"
            step="any"
            value={longitude}
            onChange={(event) => setLongitude(event.target.value)}
            required
            className="min-h-11 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-teal"
          />
        </label>
        <label className="block sm:col-span-2 lg:col-span-4">
          <span className="mb-1.5 block text-[11px] font-bold text-slate-600">Site notes</span>
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Access instructions or special priorities"
            className="min-h-11 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-teal"
          />
        </label>
      </div>
      {formError && <p className="mt-3 text-xs font-semibold text-rose-700" role="alert">{formError}</p>}
      <div className="mt-4 flex flex-col-reverse justify-end gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSaving}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-bold text-slate-600 transition hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal px-4 text-sm font-bold text-white transition hover:bg-teal/90 disabled:cursor-wait disabled:opacity-60"
        >
          {initialLocation ? <Pencil size={15} /> : <Plus size={16} />}
          {isSaving ? (isGeocoding ? 'Finding coordinates...' : 'Saving...') : initialLocation ? 'Save changes' : 'Save location'}
        </button>
      </div>
    </form>
  );
}

function SupabaseSignIn({
  error,
  onSignIn,
}: {
  error: string;
  onSignIn: (email: string, password: string) => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    try {
      await onSignIn(email.trim(), password);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy text-white">
          <Snowflake size={25} />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-navy">Sign in to Snow Dispatch</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          Use a Supabase account that an administrator configured as a dispatcher or linked to a driver roster entry.
        </p>
        {error && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-800" role="alert">{error}</p>}
        <label className="mt-5 block">
          <span className="mb-1.5 block text-xs font-bold text-slate-600">Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-12 w-full rounded-lg border border-line px-3 text-sm text-navy outline-none focus:border-teal"
          />
        </label>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-xs font-bold text-slate-600">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="min-h-12 w-full rounded-lg border border-line px-3 text-sm text-navy outline-none focus:border-teal"
          />
        </label>
        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-6 min-h-12 w-full rounded-lg bg-navy px-4 text-sm font-bold text-white transition hover:bg-[#1a4268] disabled:cursor-wait disabled:opacity-60"
        >
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}

function DispatcherPasswordGate({
  status,
  password,
  error,
  busy,
  onPasswordChange,
  onSubmit,
}: {
  status: 'checking' | 'locked' | 'unlocked';
  password: string;
  error: string;
  busy: boolean;
  onPasswordChange: (password: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <section className="mx-auto max-w-md rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy text-white">
        <LockKeyhole size={22} />
      </div>
      <h2 className="mt-5 text-xl font-extrabold tracking-tight text-navy">Dispatcher access</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">
        Enter the dispatcher password to open location assignments and roster controls. Driver View and History remain available.
      </p>
      {status === 'checking' ? (
        <p className="mt-5 text-sm font-semibold text-slate-500" role="status">Checking dispatcher access…</p>
      ) : (
        <form onSubmit={onSubmit} className="mt-5">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-600">Dispatcher password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => onPasswordChange(event.target.value)}
              className="min-h-12 w-full rounded-lg border border-line px-3 text-sm text-navy outline-none focus:border-teal"
            />
          </label>
          {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-800" role="alert">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="mt-5 min-h-12 w-full rounded-lg bg-navy px-4 text-sm font-bold text-white transition hover:bg-[#1a4268] disabled:cursor-wait disabled:opacity-60"
          >
            {busy ? 'Checking…' : 'Unlock Dispatcher View'}
          </button>
        </form>
      )}
    </section>
  );
}

function DispatchRoleRequired({ onSignOut }: { onSignOut: () => Promise<void> }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-line bg-white p-7 text-center shadow-card">
        <h1 className="text-xl font-extrabold text-navy">Dispatch role required</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          This account is not configured for Fehling dispatch. Ask an administrator to assign a dispatcher or driver role, then sign in again.
        </p>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="mt-5 min-h-11 rounded-lg bg-navy px-5 text-sm font-bold text-white hover:bg-[#1a4268]"
        >
          Sign out
        </button>
      </section>
    </main>
  );
}

function DriverProfileRequired({ onSignOut }: { onSignOut: () => Promise<void> }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-line bg-white p-7 text-center shadow-card">
        <h1 className="text-xl font-extrabold text-navy">Driver profile unavailable</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          This driver account is not linked to an active roster entry. Ask a dispatcher to check the account setup.
        </p>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="mt-5 min-h-11 rounded-lg bg-navy px-5 text-sm font-bold text-white hover:bg-[#1a4268]"
        >
          Sign out
        </button>
      </section>
    </main>
  );
}

function JobHistoryView({ history }: { history: PlowJobHistory[] }) {
  const groupedHistory = new Map<string, PlowJobHistory[]>();
  for (const job of history) {
    const jobsForDay = groupedHistory.get(job.jobDate) ?? [];
    jobsForDay.push(job);
    groupedHistory.set(job.jobDate, jobsForDay);
  }
  const days = [...groupedHistory.entries()].sort(([left], [right]) => right.localeCompare(left));

  function formatDay(value: string) {
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(year, month - 1, day, 12));
  }

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between rounded-xl border border-line bg-white px-5 py-4 shadow-sm">
        <div>
          <h2 className="text-base font-extrabold text-navy">Completed plow jobs</h2>
          <p className="mt-1 text-xs text-slate-500">Job records are grouped by service date and location; daily resets never remove them.</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800">
          {history.length} {history.length === 1 ? 'job' : 'jobs'}
        </span>
      </div>

      {days.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-line bg-white px-5 py-14 text-center">
          <Clock3 size={30} className="mx-auto text-slate-300" />
          <p className="mt-3 text-lg font-bold text-navy">No completed jobs yet</p>
          <p className="mt-1 text-sm text-slate-500">Finished locations will appear here, sorted by service date and location.</p>
        </div>
      ) : (
        days.map(([day, jobs]) => {
          const jobsByLocation = new Map<string, PlowJobHistory[]>();
          for (const job of jobs) {
            const locationJobs = jobsByLocation.get(job.locationId) ?? [];
            locationJobs.push(job);
            jobsByLocation.set(job.locationId, locationJobs);
          }
          const locations = [...jobsByLocation.entries()].sort(([, left], [, right]) =>
            left[0].locationName.localeCompare(right[0].locationName),
          );
          return (
            <section key={day} aria-label={`Jobs from ${formatDay(day)}`}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-sm font-extrabold text-navy">{formatDay(day)}</h3>
                <span className="text-xs font-semibold text-slate-500">
                  {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}
                </span>
              </div>
              <div className="space-y-3">
                {locations.map(([locationId, locationJobs]) => (
                  <section key={locationId} aria-label={`${locationJobs[0].locationName} jobs`}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <h4 className="text-xs font-extrabold text-slate-600">{locationJobs[0].locationName}</h4>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {locationJobs.length} {locationJobs.length === 1 ? 'job' : 'jobs'}
                      </span>
                    </div>
                    <div className="grid gap-3 lg:grid-cols-2">
                      {locationJobs
                        .slice()
                        .sort((left, right) => right.plowedAt.localeCompare(left.plowedAt))
                        .map((job) => (
                          <article key={job.id} className="rounded-xl border border-line bg-white p-4 shadow-sm">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h5 className="truncate text-sm font-extrabold text-navy">{job.locationName}</h5>
                                <p className="mt-1 text-xs leading-relaxed text-slate-500">{job.address}</p>
                              </div>
                              <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
                                Completed
                              </span>
                            </div>
                            <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 text-xs sm:grid-cols-3">
                              <p><span className="font-bold text-slate-500">Driver</span><br /><span className="font-semibold text-navy">{job.driverName}</span></p>
                              <p><span className="font-bold text-slate-500">Started</span><br /><span className="font-semibold text-navy">{formatTime(job.plowStartedAt)}</span></p>
                              <p><span className="font-bold text-slate-500">Finished</span><br /><span className="font-semibold text-emerald-800">{formatTime(job.plowedAt)}</span></p>
                            </div>
                          </article>
                        ))}
                    </div>
                  </section>
                ))}
              </div>
            </section>
          );
        })
      )}
    </section>
  );
}

function DriverStopsView({
  driver,
  drivers,
  allowDriverSelection,
  locations,
  timeEntries,
  undo,
  onSelectDriver,
  onClockIn,
  onClockOut,
  onChangeActivity,
  onStart,
  onComplete,
  onUndo,
}: {
  driver: Driver | null;
  drivers: Driver[];
  allowDriverSelection: boolean;
  locations: PlowLocation[];
  timeEntries: DriverTimeEntry[];
  undo: CompletionUndo | null;
  onSelectDriver: (driverId: string) => void;
  onClockIn: (
    activities: DriverActivity[],
    locationId: string,
    vehicle: DriverVehicle,
    vehicleOther: string,
  ) => boolean;
  onClockOut: (entryId: string, confirmEndOfDay: boolean) => boolean;
  onChangeActivity: (
    entryId: string,
    activities: DriverActivity[],
    locationId: string,
    vehicle: DriverVehicle,
    vehicleOther: string,
  ) => boolean;
  onStart: (locationId: string) => void;
  onComplete: (locationId: string) => void;
  onUndo: () => void;
}) {
  const activeStops = driver
    ? locations.filter(
        (location) =>
          location.assignedDriverId === driver.id &&
          (location.status === 'assigned' || location.status === 'in_progress'),
      )
    : [];
  const activeTimeEntry = driver
    ? timeEntries.find((entry) => entry.driverId === driver.id && entry.clockedOutAt === null) ?? null
    : null;
  const driverLocations = driver
    ? locations.filter((location) => location.assignedDriverId === driver.id)
    : [];
  const [activityFormMode, setActivityFormMode] = useState<'clock_in' | 'change' | null>(null);
  const [selectedActivities, setSelectedActivities] = useState<DriverActivity[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [selectedVehicle, setSelectedVehicle] = useState<DriverVehicle | ''>('');
  const [otherVehicleName, setOtherVehicleName] = useState('');
  const [clockError, setClockError] = useState('');
  const [showEndOfDayReview, setShowEndOfDayReview] = useState(false);
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
  const [reviewError, setReviewError] = useState('');
  useEffect(() => {
    setActivityFormMode(null);
    setClockError('');
    setShowEndOfDayReview(false);
    setReviewAcknowledged(false);
    setReviewError('');
  }, [driver?.id]);

  function openActivityForm(mode: 'clock_in' | 'change') {
    setSelectedActivities(mode === 'change' ? activeTimeEntry?.activities ?? [] : []);
    setSelectedLocationId(mode === 'change' ? activeTimeEntry?.locationId ?? '' : '');
    setSelectedVehicle(mode === 'change' ? activeTimeEntry?.vehicle ?? '' : '');
    setOtherVehicleName(mode === 'change' ? activeTimeEntry?.vehicleOther ?? '' : '');
    setClockError('');
    setActivityFormMode(mode);
  }

  function submitActivityForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedActivities.length === 0) {
      setClockError('Select at least one activity.');
      return;
    }
    if (selectedActivities.some((activity) => activity === 'plowing' || activity === 'salting') && !selectedLocationId) {
      setClockError('Select a job site for plowing or salting.');
      return;
    }
    if (!selectedVehicle) {
      setClockError('Select the vehicle you are using.');
      return;
    }
    if (selectedVehicle === 'other' && !otherVehicleName.trim()) {
      setClockError('Enter the name of the other vehicle.');
      return;
    }

    const saved = activityFormMode === 'clock_in'
      ? onClockIn(selectedActivities, selectedLocationId, selectedVehicle, otherVehicleName)
      : activeTimeEntry
        ? onChangeActivity(
            activeTimeEntry.id,
            selectedActivities,
            selectedLocationId,
            selectedVehicle,
            otherVehicleName,
          )
        : false;
    if (!saved) {
      setClockError('The time entry could not be saved. Check the sync notice and try again.');
      return;
    }
    setActivityFormMode(null);
  }

  function submitEndOfDayReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeTimeEntry || !reviewAcknowledged) return;
    if (!onClockOut(activeTimeEntry.id, true)) {
      setReviewError('Could not save your sign-off. Check the sync notice and try again.');
      return;
    }
    setShowEndOfDayReview(false);
    setReviewAcknowledged(false);
    setReviewError('');
    setClockError('');
  }

  const completedLocation = undo
    ? locations.find((location) => location.id === undo.locationId)
    : null;

  return (
    <section className="overflow-hidden rounded-2xl bg-navy text-white shadow-xl">
      <div className="flex flex-col justify-between gap-5 border-b border-white/10 px-5 py-5 sm:flex-row sm:items-center sm:px-7 sm:py-6">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-extrabold tracking-[0.16em] text-teal-200">
            <Truck size={15} />
            DRIVER MODE
          </div>
          <h2 className="mt-2 text-xl font-extrabold sm:text-2xl">
            {driver ? `On the route, ${driver.name.split(' ')[0]}` : 'Choose an active driver'}
          </h2>
          <p className="mt-1 text-sm text-blue-100/70">Large controls for quick, clear updates on the road.</p>
        </div>
        {allowDriverSelection ? (
          <label className="block w-full sm:w-72">
            <span className="mb-1.5 block text-xs font-bold text-blue-100">Select your name</span>
            <span className="relative block">
              <select
                value={driver?.id ?? ''}
                onChange={(event) => onSelectDriver(event.target.value)}
                disabled={drivers.length === 0}
                className="min-h-12 w-full appearance-none rounded-xl border border-white/20 bg-white px-4 py-3 pr-10 text-base font-bold text-navy outline-none focus:ring-4 focus:ring-teal-300/30 disabled:opacity-60"
              >
                {drivers.length === 0 ? (
                  <option value="">No active drivers</option>
                ) : (
                  <>
                    <option value="" disabled>Choose your name</option>
                    {drivers.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </>
                )}
              </select>
              <ChevronDown size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-500" />
            </span>
          </label>
        ) : (
          <div className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 sm:w-72">
            <p className="text-xs font-bold text-blue-100">Signed in as</p>
            <p className="mt-1 text-base font-extrabold">{driver?.name ?? 'Driver profile'}</p>
          </div>
        )}
      </div>

      <div className="bg-[#f1f5f8] p-4 sm:p-6 lg:p-8">
        {undo && completedLocation && (
          <div className="mb-5 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-white p-4 text-navy shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">Stop marked plowed</p>
                <p className="mt-0.5 text-sm text-slate-600">
                  {completedLocation.name} · Started {formatTime(completedLocation.plowStartedAt)} · Completed {formatTime(completedLocation.plowedAt)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg border-2 border-navy px-5 text-sm font-extrabold text-navy transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-300/50"
            >
              <Undo2 size={17} />
              Undo
            </button>
          </div>
        )}

        {driver && (
          <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 text-navy shadow-sm sm:p-5">
            {activeTimeEntry ? (
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-extrabold text-emerald-900">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-600" />
                      Clocked in
                    </span>
                    <span className="text-sm font-bold text-slate-500">Since {formatShiftTime(activeTimeEntry.clockedInAt)}</span>
                  </div>
                  <p className="mt-2 text-sm font-bold">
                    {activeTimeEntry.activities.map(getDriverActivityLabel).join(' · ')}
                    {activeTimeEntry.locationName ? ` · ${activeTimeEntry.locationName}` : ''}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">Vehicle: {getDriverVehicleLabel(activeTimeEntry)}</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => openActivityForm('change')}
                    disabled={showEndOfDayReview}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-navy px-4 text-sm font-extrabold text-navy hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Activity size={17} />
                    Change activity
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onClockOut(activeTimeEntry.id, false)) {
                        setClockError('');
                        setShowEndOfDayReview(false);
                        setReviewAcknowledged(false);
                      } else {
                        setClockError('Could not clock out. Check the sync notice and try again.');
                      }
                    }}
                    disabled={showEndOfDayReview || activityFormMode !== null}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-rose-700 px-5 text-sm font-extrabold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Clock3 size={17} />
                    Clock out
                  </button>
                  {!showEndOfDayReview && (
                    <button
                      type="button"
                      onClick={() => {
                        setActivityFormMode(null);
                        setShowEndOfDayReview(true);
                        setReviewAcknowledged(false);
                        setReviewError('');
                      }}
                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-rose-800 px-4 text-sm font-extrabold text-white hover:bg-rose-900"
                    >
                      <CheckCircle2 size={17} />
                      End shift & review
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <p className="text-base font-extrabold">You are not clocked in</p>
                  <p className="mt-1 text-sm text-slate-600">Start a time entry and choose what you are working on.</p>
                </div>
                {!activityFormMode && (
                  <button
                    type="button"
                    onClick={() => openActivityForm('clock_in')}
                    className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 text-base font-extrabold text-white shadow-sm hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300/50"
                  >
                    <Clock3 size={19} />
                    Clock in
                  </button>
                )}
              </div>
            )}

            {clockError && !activityFormMode && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800" role="alert">
                {clockError}
              </p>
            )}

            {activityFormMode && (
              <form onSubmit={submitActivityForm} className="mt-4 border-t border-slate-200 pt-4">
                <h3 className="text-base font-extrabold">
                  {activityFormMode === 'clock_in' ? 'Clock in and select activity' : 'Start a new activity entry'}
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Choose the work type, job site, and vehicle. Changes are saved as separate time-log entries.
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  {DRIVER_ACTIVITY_OPTIONS.map((activity) => (
                    <label
                      key={activity.value}
                      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold hover:bg-slate-100"
                    >
                      <input
                        type="checkbox"
                        checked={selectedActivities.includes(activity.value)}
                        onChange={(event) => {
                          setSelectedActivities((current) =>
                            event.target.checked
                              ? [...current, activity.value]
                              : current.filter((value) => value !== activity.value),
                          );
                        }}
                        className="h-5 w-5 accent-teal"
                      />
                      {activity.label}
                    </label>
                  ))}
                </div>
                <label className="mt-4 block max-w-xl">
                  <span className="mb-1.5 block text-sm font-bold text-slate-700">Select job site</span>
                  <select
                    value={selectedLocationId}
                    onChange={(event) => setSelectedLocationId(event.target.value)}
                    className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-navy outline-none focus:ring-4 focus:ring-teal-300/30"
                  >
                    <option value="">Travel / no assigned site</option>
                    {driverLocations.map((location) => (
                      <option key={location.id} value={location.id}>{location.name} — {location.address}</option>
                    ))}
                  </select>
                  <span className="mt-1.5 block text-xs text-slate-500">
                    Choose a site for plowing or salting; travel-only entries can leave this blank.
                  </span>
                </label>
                <div className="mt-4 max-w-xl">
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-bold text-slate-700">Vehicle</span>
                    <select
                      value={selectedVehicle}
                      required
                      onChange={(event) => setSelectedVehicle(event.target.value as DriverVehicle | '')}
                      className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-navy outline-none focus:ring-4 focus:ring-teal-300/30"
                    >
                      <option value="">Choose a vehicle</option>
                      {DRIVER_VEHICLE_OPTIONS.map((vehicle) => (
                        <option key={vehicle.value} value={vehicle.value}>{vehicle.label}</option>
                      ))}
                    </select>
                  </label>
                  {selectedVehicle === 'other' && (
                    <label className="mt-3 block">
                      <span className="mb-1.5 block text-sm font-bold text-slate-700">Other vehicle</span>
                      <input
                        type="text"
                        value={otherVehicleName}
                        required
                        maxLength={80}
                        onChange={(event) => setOtherVehicleName(event.target.value)}
                        placeholder="Enter vehicle or equipment name"
                        className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-navy outline-none focus:ring-4 focus:ring-teal-300/30"
                      />
                    </label>
                  )}
                </div>
                {clockError && (
                  <p className="mt-3 text-sm font-semibold text-rose-700" role="alert">{clockError}</p>
                )}
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => { setActivityFormMode(null); setClockError(''); }}
                    className="min-h-12 rounded-xl border-2 border-slate-300 px-5 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-12 rounded-xl bg-navy px-6 text-sm font-extrabold text-white hover:bg-[#1a4268]"
                  >
                    {activityFormMode === 'clock_in' ? 'Confirm clock in' : 'Save new activity'}
                  </button>
                </div>
              </form>
            )}

            {showEndOfDayReview && activeTimeEntry && (
              <form onSubmit={submitEndOfDayReview} className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
                <h3 className="text-base font-extrabold text-rose-950">End-of-day time review</h3>
                <p className="mt-1 text-sm leading-relaxed text-rose-900">
                  Review today's time and activity entries before ending your shift.
                </p>
                <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-lg bg-white p-3 text-sm font-semibold leading-relaxed text-slate-800">
                  <input
                    type="checkbox"
                    checked={reviewAcknowledged}
                    onChange={(event) => {
                      setReviewAcknowledged(event.target.checked);
                      setReviewError('');
                    }}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-rose-700"
                  />
                  <span>
                    I have reviewed today's time and activity entries and confirm they are accurate to the best of my knowledge.
                  </span>
                </label>
                {reviewError && (
                  <p className="mt-2 text-sm font-semibold text-rose-800" role="alert">{reviewError}</p>
                )}
                <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => { setShowEndOfDayReview(false); setReviewError(''); }}
                    className="min-h-11 rounded-xl border-2 border-rose-200 bg-white px-4 text-sm font-extrabold text-rose-900 hover:bg-rose-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!reviewAcknowledged}
                    className="min-h-11 rounded-xl bg-rose-800 px-5 text-sm font-extrabold text-white hover:bg-rose-900 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Agree & end shift
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {!driver ? (
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white px-5 py-12 text-center text-slate-600">
            <Users size={30} className="mx-auto text-slate-400" />
            <p className="mt-3 text-lg font-bold text-navy">
              {drivers.length === 0 ? 'No active drivers available' : 'Select your name to continue'}
            </p>
            <p className="mt-1 text-sm">
              {drivers.length === 0
                ? 'Activate a driver in Dispatcher View before opening a route.'
                : 'Your clock-in controls and assigned stops will appear after you choose your name.'}
            </p>
          </div>
        ) : !activeTimeEntry ? (
          <>
            <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white px-5 py-8 text-center text-slate-600">
              <Clock3 size={28} className="mx-auto text-slate-400" />
              <p className="mt-3 text-base font-bold text-navy">Clock in when you are ready to start work</p>
              <p className="mt-1 text-sm">Review your assigned stops and site photos below. Plow updates are available after clock-in.</p>
            </div>
            {activeStops.length > 0 && (
              <>
                <div className="mb-4 mt-5 flex items-center justify-between gap-3 text-navy">
                  <h3 className="text-base font-extrabold sm:text-lg">Assigned stops</h3>
                  <span className="rounded-full bg-white px-3 py-1.5 text-sm font-extrabold shadow-sm">
                    {activeStops.length} {activeStops.length === 1 ? 'stop' : 'stops'}
                  </span>
                </div>
                <div className="grid gap-4 xl:grid-cols-2">
                  {activeStops.map((location) => {
                    const imageUrl = getLocationImageUrl(location);
                    return (
                      <article key={location.id} className="rounded-2xl border border-slate-200 bg-white p-5 text-navy shadow-sm sm:p-6">
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                          <div>
                            <h4 className="text-xl font-extrabold leading-tight sm:text-2xl">{location.name}</h4>
                            <p className="mt-2 flex items-start gap-2 text-base font-semibold leading-relaxed text-slate-700 sm:text-lg">
                              <MapPin size={19} className="mt-1 shrink-0 text-teal" />
                              {location.address}
                            </p>
                          </div>
                          <span className={`inline-flex w-fit items-center gap-2 rounded-full px-3 py-2 text-xs font-extrabold ${STATUS_META[location.status].className}`}>
                            <span className={`h-2 w-2 rounded-full ${STATUS_META[location.status].dot}`} />
                            {STATUS_META[location.status].label}
                          </span>
                        </div>
                        {imageUrl ? (
                          <>
                            <a
                              href={imageUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open full-size site image for ${location.name}`}
                              className="mt-4 block overflow-hidden rounded-xl border border-slate-200"
                            >
                              <img
                                src={imageUrl}
                                alt={`${location.name} site plan`}
                                loading="lazy"
                                decoding="async"
                                className="max-h-96 w-full bg-slate-50 object-contain"
                              />
                            </a>
                            <p className="mt-1 text-right text-xs text-slate-500">Tap image to zoom</p>
                          </>
                        ) : (
                          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No site photo is available for this stop.</p>
                        )}
                        {location.notes && (
                          <p className="mt-4 rounded-xl bg-slate-50 p-4 text-base leading-relaxed text-slate-800">
                            <span className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-slate-500">Site notes</span>
                            {location.notes}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </>
        ) : activeStops.length > 0 ? (
          <>
            <div className="mb-4 flex items-center justify-between gap-3 text-navy">
              <h3 className="text-base font-extrabold sm:text-lg">Assigned stops</h3>
              <span className="rounded-full bg-white px-3 py-1.5 text-sm font-extrabold shadow-sm">
                {activeStops.length} {activeStops.length === 1 ? 'stop' : 'stops'}
              </span>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {activeStops.map((location) => {
                const imageUrl = getLocationImageUrl(location);
                return (
                  <article key={location.id} className="rounded-2xl border border-slate-200 bg-white p-5 text-navy shadow-sm sm:p-6">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0">
                        <h4 className="text-xl font-extrabold leading-tight sm:text-2xl">{location.name}</h4>
                        <p className="mt-2 flex items-start gap-2 text-base font-semibold leading-relaxed text-slate-700 sm:text-lg">
                          <MapPin size={19} className="mt-1 shrink-0 text-teal" />
                          {location.address}
                        </p>
                      </div>
                      <span className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                        <span className={`inline-flex w-fit items-center gap-2 rounded-full px-3 py-2 text-xs font-extrabold ${STATUS_META[location.status].className}`}>
                          <span className={`h-2 w-2 rounded-full ${STATUS_META[location.status].dot}`} />
                          {STATUS_META[location.status].label}
                        </span>
                        {location.needsSalt && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-2 text-xs font-extrabold text-orange-900">
                            <Droplets size={14} />
                            Needs salt
                          </span>
                        )}
                      </span>
                    </div>
                    {imageUrl && (
                      <>
                        <a
                          href={imageUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open full-size site image for ${location.name}`}
                          className="mt-4 block overflow-hidden rounded-xl border border-slate-200"
                        >
                          <img
                            src={imageUrl}
                            alt={`${location.name} site plan`}
                            loading="lazy"
                            decoding="async"
                            className="max-h-96 w-full bg-slate-50 object-contain"
                          />
                        </a>
                        <p className="mt-1 text-right text-xs text-slate-500">Tap image to zoom</p>
                      </>
                    )}
                    <div className="mt-5 min-h-20 rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Site notes</p>
                      <p className="mt-1.5 text-base leading-relaxed text-slate-800">
                        {location.notes || 'No special instructions for this stop.'}
                      </p>
                    </div>
                    {(location.plowStartedAt || location.plowedAt) && (
                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold text-slate-600">
                        {location.plowStartedAt && <span>Started: {formatTime(location.plowStartedAt)}</span>}
                        {location.plowedAt && <span>Completed: {formatTime(location.plowedAt)}</span>}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => location.status === 'assigned' ? onStart(location.id) : onComplete(location.id)}
                      aria-label={location.status === 'assigned' ? `Start plowing at ${location.name}` : `Mark ${location.name} as plowed`}
                      className={`mt-5 flex min-h-16 w-full items-center justify-center gap-3 rounded-xl px-5 py-4 text-lg font-extrabold text-white shadow-md transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 sm:text-xl ${
                        location.status === 'assigned'
                          ? 'bg-navy hover:bg-[#1a4268] focus-visible:ring-blue-400/50'
                          : 'bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-400/50'
                      }`}
                    >
                      {location.status === 'assigned'
                        ? <Truck size={24} strokeWidth={2.5} />
                        : <CheckCircle2 size={24} strokeWidth={2.5} />}
                      {location.status === 'assigned' ? 'Start Plowing' : 'Mark as Plowed'}
                    </button>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white px-5 py-12 text-center text-slate-600">
            <CheckCircle2 size={32} className="mx-auto text-emerald-600" />
            <p className="mt-3 text-lg font-bold text-navy">No assigned stops right now</p>
            <p className="mt-1 text-sm">New assignments for {driver.name} will appear here.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function DriverTimeLog({ data }: { data: DispatchData }) {
  const [now, setNow] = useState(() => new Date());
  const [selectedWeekStart, setSelectedWeekStart] = useState(
    () => getServiceWeekRange(new Date()).weekStartDate,
  );
  const [reportError, setReportError] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentWeekStart = getServiceWeekRange(now).weekStartDate;
  const availableWeeks = useMemo(() => {
    const weeks = new Set([currentWeekStart]);
    for (const entry of data.timeEntries) {
      weeks.add(getServiceWeekRange(entry.clockedInAt).weekStartDate);
      if (entry.clockedOutAt) weeks.add(getServiceWeekRange(entry.clockedOutAt).weekStartDate);
    }
    for (const job of data.history) {
      weeks.add(getServiceWeekRange(job.jobDate).weekStartDate);
    }
    return [...weeks].sort((a, b) => b.localeCompare(a));
  }, [currentWeekStart, data.history, data.timeEntries]);

  useEffect(() => {
    setSelectedWeekStart(currentWeekStart);
  }, [currentWeekStart]);

  const sortedDrivers = [...data.drivers].sort((a, b) => a.name.localeCompare(b.name));
  const sortedEntries = [...data.timeEntries].sort(
    (a, b) => Date.parse(b.clockedInAt) - Date.parse(a.clockedInAt),
  );
  const selectedWeek = getServiceWeekRange(selectedWeekStart);

  function downloadWeeklyReport() {
    try {
      const csv = getWeeklyReportCsv(data, selectedWeekStart, now);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `weekly-report-${selectedWeek.weekStartDate}-to-${selectedWeek.weekEndDate}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setReportError('');
    } catch (error) {
      setReportError(error instanceof Error ? error.message : 'Could not create the weekly CSV report.');
    }
  }

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-white shadow-card">
      <div className="border-b border-line px-5 py-4 sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal">
            <Clock3 size={19} />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-navy">Driver hours & time log</h2>
            <p className="mt-1 text-xs text-slate-500">
              Today and this week (Sunday–Saturday), calculated in Aurora time. Active entries update live.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <label className="block w-full sm:max-w-xs">
          <span className="mb-1.5 block text-xs font-bold text-slate-600">Report week (Aurora time)</span>
          <select
            value={selectedWeekStart}
            onChange={(event) => setSelectedWeekStart(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-navy outline-none focus:ring-4 focus:ring-teal-300/30"
          >
            {availableWeeks.map((weekStart) => {
              const week = getServiceWeekRange(weekStart);
              return (
                <option key={weekStart} value={weekStart}>
                  {formatShiftDate(`${week.weekStartDate}T12:00:00Z`)} – {formatShiftDate(`${week.weekEndDate}T12:00:00Z`)}
                </option>
              );
            })}
          </select>
        </label>
        <div className="flex flex-col gap-1 sm:items-end">
          <button
            type="button"
            onClick={downloadWeeklyReport}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-navy px-4 text-sm font-extrabold text-white hover:bg-[#1a4268]"
          >
            <ArrowDownRight size={16} />
            Download weekly CSV
          </button>
          <p className="text-[11px] text-slate-500">
            Excel-ready; move the downloaded file to the Weekly Reports folder.
          </p>
        </div>
        {reportError && <p className="text-sm font-semibold text-rose-700" role="alert">{reportError}</p>}
      </div>

      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {sortedDrivers.map((driver) => {
          const totals = getDriverTimeTotals(data.timeEntries, driver.id, now);
          const isClockedIn = data.timeEntries.some(
            (entry) => entry.driverId === driver.id && entry.clockedOutAt === null,
          );
          return (
            <article key={driver.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-extrabold text-navy">{driver.name}</h3>
                <span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${
                  isClockedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                }`}>
                  {isClockedIn ? 'Clocked in' : 'Clocked out'}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Today</p>
                  <p className="mt-1 text-lg font-extrabold text-navy">
                    {formatDriverDuration(totals.todayMs)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">This week</p>
                  <p className="mt-1 text-lg font-extrabold text-navy">
                    {formatDriverDuration(totals.weekMs)}
                  </p>
                </div>
              </div>
            </article>
          );
        })}
        {sortedDrivers.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 sm:col-span-2 lg:col-span-3">
            Add a driver to begin tracking employee hours.
          </p>
        )}
      </div>

      <div className="border-t border-line">
        <div className="flex items-center justify-between gap-3 px-5 py-3 sm:px-6">
          <h3 className="text-sm font-extrabold text-navy">Clock entries</h3>
          <span className="text-xs font-semibold text-slate-500">{sortedEntries.length} total</span>
        </div>
        {sortedEntries.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-slate-500 sm:px-6">No driver time entries yet.</p>
        ) : (
          <div className="max-h-[28rem] overflow-auto">
            <table className="min-w-[1040px] w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Driver</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Job site</th>
                  <th className="px-3 py-3">Activity</th>
                  <th className="px-3 py-3">Vehicle</th>
                  <th className="px-3 py-3">Clock in</th>
                  <th className="px-3 py-3">Clock out</th>
                  <th className="px-5 py-3 text-right">Duration</th>
                  <th className="px-5 py-3">Day review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedEntries.map((entry) => {
                  const end = entry.clockedOutAt ? Date.parse(entry.clockedOutAt) : now.getTime();
                  const elapsed = Math.max(0, Math.min(end, now.getTime()) - Date.parse(entry.clockedInAt));
                  return (
                    <tr key={entry.id} className="text-slate-700">
                      <td className="px-5 py-3 font-bold text-navy">{entry.driverName}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{formatShiftDate(entry.clockedInAt)}</td>
                      <td className="px-3 py-3">{entry.locationName ?? 'Travel / no assigned site'}</td>
                      <td className="px-3 py-3">{entry.activities.map(getDriverActivityLabel).join(', ') || '—'}</td>
                      <td className="px-3 py-3">{getDriverVehicleLabel(entry)}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{formatShiftClock(entry.clockedInAt)}</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {entry.clockedOutAt ? formatShiftClock(entry.clockedOutAt) : (
                          <span className="font-bold text-emerald-700">In progress</span>
                        )}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap text-right font-extrabold text-navy">
                        {formatDriverDuration(elapsed)}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        {entry.reviewConfirmedAt && entry.reviewServiceDate ? (
                          <span className="font-bold text-emerald-800">
                            Reviewed {formatShiftDate(`${entry.reviewServiceDate}T12:00:00Z`)}
                            {' · '}
                            {formatShiftClock(entry.reviewConfirmedAt)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Not reviewed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function DriverRoster({
  drivers,
  activeCount,
  onAdd,
  onToggle,
}: {
  drivers: Driver[];
  activeCount: number;
  onAdd: (name: string, phone: string) => void;
  onToggle: (driverId: string) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [formError, setFormError] = useState('');

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName || !trimmedPhone) {
      setFormError('Enter both a driver name and phone number.');
      return;
    }

    onAdd(trimmedName, trimmedPhone);
    setName('');
    setPhone('');
    setFormError('');
  }

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-white shadow-card">
      <div className="flex flex-col justify-between gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-navy">
            <Users size={17} className="text-teal" />
            Driver roster
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">{activeCount} active of {drivers.length} drivers</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-bold text-emerald-700">
          {activeCount} available for assignment
        </span>
      </div>
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)] lg:p-6">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {drivers.map((driver) => (
            <div key={driver.id} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-line bg-slate-50/70 p-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${driver.active ? 'bg-teal/10 text-teal' : 'bg-slate-200 text-slate-500'}`}>
                  {driver.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-navy">{driver.name}</div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-400">{driver.phone || 'Phone not provided'}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggle(driver.id)}
                aria-pressed={driver.active}
                aria-label={`Set ${driver.name} ${driver.active ? 'inactive' : 'active'}`}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] font-bold transition ${
                  driver.active
                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                }`}
              >
                {driver.active ? 'Active' : 'Inactive'}
              </button>
            </div>
          ))}
          {drivers.length === 0 && (
            <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-xs text-slate-400 sm:col-span-2 xl:col-span-3">
              No drivers yet. Add one to start assigning plow locations.
            </p>
          )}
        </div>
        <form onSubmit={handleSubmit} className="rounded-xl border border-line bg-[#fbfcfd] p-4">
          <h3 className="flex items-center gap-2 text-xs font-bold text-navy">
            <UserPlus size={15} className="text-teal" />
            Add a driver
          </h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-slate-500">Name</span>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Driver name"
                autoComplete="name"
                required
                className="w-full rounded-lg border border-line bg-white px-3 py-2 text-xs outline-none transition focus:border-teal"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-slate-500">Phone</span>
              <input
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="(812) 555-0100"
                autoComplete="tel"
                required
                className="w-full rounded-lg border border-line bg-white px-3 py-2 text-xs outline-none transition focus:border-teal"
              />
            </label>
          </div>
          {formError && <p className="mt-2 text-[10px] font-medium text-rose-600" role="alert">{formError}</p>}
          <button type="submit" className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-navy px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#1a4268]">
            <Plus size={14} />
            Add driver
          </button>
        </form>
      </div>
    </section>
  );
}

function LocationDetails({
  location,
  drivers,
  activeDrivers,
  onAssign,
  onEdit,
  onRemove,
  onToggleSalt,
}: {
  location: PlowLocation;
  drivers: DispatchData['drivers'];
  activeDrivers: DispatchData['drivers'];
  onAssign: (driverId: string) => void;
  onEdit: (details: LocationFormValues) => Promise<void>;
  onRemove: () => void;
  onToggleSalt: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const status = STATUS_META[location.status];
  const imageUrl = getLocationImageUrl(location);
  const driverToCall = drivers.find((driver) => driver.id === location.assignedDriverId);
  const driverOptions = [
    ...activeDrivers,
    ...drivers.filter((driver) => !driver.active && driver.id === location.assignedDriverId),
  ];

  if (isEditing) {
    return (
      <LocationForm
        initialLocation={location}
        onSave={async (details) => {
          await onEdit(details);
          setIsEditing(false);
        }}
        onCancel={() => setIsEditing(false)}
      />
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-[#fbfcfd] p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-extrabold text-navy">{location.name}</h3>
            <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${status.className}`}>{status.label}</span>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <MapPin size={13} className="shrink-0 text-slate-400" />
            {location.address}
          </p>
        </div>
        {(location.plowStartedAt || location.plowedAt) && (
          <div className="flex flex-col gap-1 rounded-lg bg-slate-50 px-3 py-2 text-[10px] font-semibold">
            {location.plowStartedAt && (
              <span className="text-amber-700">Plowing started {formatTime(location.plowStartedAt)}</span>
            )}
            {location.plowedAt && (
              <span className="text-emerald-700">Plowing completed {formatTime(location.plowedAt)}</span>
            )}
          </div>
        )}
      </div>
      {imageUrl && (
        <img
          src={imageUrl}
          alt={`${location.name} site plan`}
          loading="lazy"
          decoding="async"
          className="mt-4 max-h-72 w-full rounded-lg border border-slate-200 bg-slate-50 object-contain"
        />
      )}
      <button
        type="button"
        onClick={onToggleSalt}
        aria-pressed={location.needsSalt}
        className={`mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-extrabold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-300/50 ${
          location.needsSalt
            ? 'border-orange-300 bg-orange-100 text-orange-900 hover:bg-orange-200'
            : 'border-line bg-white text-slate-600 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-800'
        }`}
      >
        <Droplets size={16} />
        {location.needsSalt ? 'Needs salting · click to clear' : 'Mark as needing salt'}
      </button>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Assigned driver</span>
          <span className="relative block">
            <select
              value={location.assignedDriverId ?? ''}
              onChange={(event) => onAssign(event.target.value)}
              className="w-full appearance-none rounded-lg border border-line bg-white px-3 py-2.5 pr-9 text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-300 disabled:cursor-not-allowed disabled:bg-slate-100"
            >
              <option value="">No driver assigned</option>
              {driverOptions.map((driver) => (
                <option key={driver.id} value={driver.id} disabled={!driver.active}>
                  {driver.name}{driver.phone ? ` · ${driver.phone}` : ''}{driver.active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
          </span>
        </label>
        {location.status === 'in_progress' && driverToCall?.phone ? (
          <a href={`tel:${driverToCall.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-white px-3 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50">
            <Phone size={14} /> Call driver
          </a>
        ) : null}
      </div>
      <div className="mt-3 flex flex-col justify-between gap-3 border-t border-line pt-3 sm:flex-row sm:items-center">
        <p className="text-[11px] leading-relaxed text-slate-500">
          <span className="font-bold text-slate-600">Site note:</span> {location.notes || 'No site notes added.'}
        </p>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2.5 text-[11px] font-bold text-navy transition hover:bg-slate-50"
          >
            <Pencil size={14} />
            Edit location
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 py-2.5 text-[11px] font-bold text-rose-700 transition hover:bg-rose-50"
          >
            <Trash2 size={14} />
            Remove location
          </button>
        </div>
      </div>
      {location.status === 'plowed' && location.plowedByDriverId && (
        <p className="mt-2 text-[10px] text-slate-400">
          Completed by {drivers.find((driver) => driver.id === location.plowedByDriverId)?.name ?? 'assigned crew'}
        </p>
      )}
    </div>
  );
}

export default App;
