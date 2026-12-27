import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://okeuqzkglnfuznpkwkgn.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_PnOiuFgRMUxlZ5MyCETBsw_ii69MvFC';

function resolveValidUrl(raw) {
  const s = (raw || '').trim();
  if (
    !s ||
    s.includes('PROJE_KODUNUZ') ||
    s.startsWith('sb_') ||
    !s.includes('supabase.co')
  ) {
    return DEFAULT_SUPABASE_URL;
  }
  const withProto = s.startsWith('http') ? s : `https://${s}`;
  return withProto.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

function resolveValidKey(raw) {
  const k = (raw || '').trim();
  if (!k || k.includes('...') || k.startsWith('http')) {
    return DEFAULT_SUPABASE_PUBLISHABLE_KEY;
  }
  return k;
}

const supabaseUrl = resolveValidUrl(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = resolveValidKey(import.meta.env.VITE_SUPABASE_ANON_KEY);

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'batak_online_auth_v1',
  },
  realtime: {
    params: {
      eventsPerSecond: 20,
    },
  },
});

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
