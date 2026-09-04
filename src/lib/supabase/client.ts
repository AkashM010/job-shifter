"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "./config";

/**
 * The browser's Supabase client, created once.
 *
 * Returns null rather than throwing when no project is configured, so a
 * checkout without Supabase environment variables still renders and still
 * explains itself instead of crashing on import.
 */

let client: SupabaseClient | null = null;

export function browserSupabase(): SupabaseClient | null {
  if (!supabaseConfigured()) return null;
  client ??= createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return client;
}
