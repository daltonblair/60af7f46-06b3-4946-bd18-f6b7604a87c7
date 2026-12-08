import { createClient } from '@supabase/supabase-js';

type DriverRow = {
  id: string;
  name: string;
  phone: string;
  active: boolean;
}

type PlowLocationRow = {
  id: string;
  name: string;
  address: string;
  image_url?: string | null;
  latitude: number;
  longitude: number;
  status: 'unassigned' | 'assigned' | 'in_progress' | 'plowed';
  needs_salt: boolean;
  assigned_driver_id: string | null;
  notes: string;
  plow_started_at: string | null;
  plowed_at: string | null;
  plowed_by_driver_id: string | null;
}

type PlowJobHistoryRow = {
  id: string;
  location_id: string;
  location_name: string;
  address: string;
  driver_id: string | null;
  driver_name: string;
  plow_started_at: string | null;
  plowed_at: string;
  job_date: string;
}

type DriverTimeEntryRow = {
  id: string;
  driver_id: string;
  driver_name: string;
  clocked_in_at: string;
  clocked_out_at: string | null;
  activity_codes: Array<'traveling_to_site' | 'plowing' | 'salting'>;
  location_id: string | null;
  location_name: string | null;
  vehicle: 'skid_steer' | 'white_truck' | 'dump_truck' | 'other' | null;
  vehicle_other: string | null;
  review_confirmed_at: string | null;
  review_service_date: string | null;
}

export interface Database {
  public: {
    Tables: {
      drivers: {
        Row: DriverRow;
        Insert: DriverRow;
        Update: Partial<DriverRow>;
        Relationships: [];
      };
      plow_locations: {
        Row: PlowLocationRow;
        Insert: PlowLocationRow;
        Update: Partial<PlowLocationRow>;
        Relationships: [];
      };
      plow_job_history: {
        Row: PlowJobHistoryRow;
        Insert: PlowJobHistoryRow;
        Update: Partial<PlowJobHistoryRow>;
        Relationships: [];
      };
      driver_time_entries: {
        Row: DriverTimeEntryRow;
        Insert: DriverTimeEntryRow;
        Update: Partial<DriverTimeEntryRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export let supabaseConfigError = '';
export let supabaseClient: ReturnType<typeof createClient<Database>> | null = null;

if (Boolean(supabaseUrl) !== Boolean(supabaseAnonKey)) {
  supabaseConfigError = 'Set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable Supabase sync.';
} else if (supabaseUrl && supabaseAnonKey) {
  try {
    supabaseClient = createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } catch {
    supabaseConfigError = 'Supabase configuration is invalid. Check the URL and publishable anon key in .env.';
  }
}

export const isSupabaseConfigured = supabaseClient !== null;
