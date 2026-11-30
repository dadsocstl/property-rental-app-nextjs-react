'use client';

import { createBrowserClient } from '@supabase/ssr';
import { isSupabaseConfigured, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase/config';

let client = null;

/** Browser Supabase client (auth and storage uploads). Returns null when Supabase is not configured. */
export function getSupabaseBrowserClient() {
  if (!isSupabaseConfigured()) return null;
  client ??= createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return client;
}

export function requireSupabaseBrowserClient() {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new Error('Sign-in is not configured yet. The site owner needs to connect Supabase.');
  return supabase;
}
