import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://okeuqzkglnfuznpkwkgn.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_PnOiuFgRMUxlZ5MyCETBsw_ii69MvFC';

const rawSupabaseUrl = (
  import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
).trim();

const supabaseUrl = rawSupabaseUrl
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');

const supabaseAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY
).trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('PROJE_KODUNUZ')
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'batak_online_auth_v1',
      },
      realtime: {
        params: {
          eventsPerSecond: 15,
        },
      },
    })
  : null;

export const AVATAR_COLORS = [
  '#245c4a',
  '#2f5d7c',
  '#6b4453',
  '#4e5d3c',
  '#4f466e',
  '#7a4e3a',
  '#2f6668',
  '#3b4754',
];
