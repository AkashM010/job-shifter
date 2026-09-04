/**
 * Whether this deployment has a Supabase project behind it.
 *
 * Phase 2 ran with no server and no accounts, and a checkout with no Supabase
 * environment must still start and still explain itself — the same courtesy the
 * missing-Adzuna-credentials path already gets. So nothing here throws on a
 * missing variable; the UI shows setup instructions instead.
 */

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
/**
 * The publishable key. Safe in a browser by design: it grants nothing on its
 * own, because every table denies access until row level security matches a
 * row against the signed-in user (see the migration).
 */
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

export function supabaseConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;
}

export const SUPABASE_MISSING_MESSAGE =
  "Job Sifter has no Supabase project configured, so nobody can sign in yet.";
