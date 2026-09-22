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

/**
 * A name for the database this build talks to, shown as a banner.
 *
 * WHY THIS EXISTS. A run of 129 scored postings was destroyed by test searches
 * made against the live project, and the reason nobody noticed in time is that
 * a browser pointed at the development database and a browser pointed at the
 * real one look exactly alike. There was no way to tell by looking.
 *
 * SET IT ONLY IN `.env.local`, NEVER ON VERCEL. Unset means no banner, which
 * is the safe direction to fail: a missing banner makes you assume you are on
 * live and act carefully. A banner wrongly claiming "dev" would do the
 * opposite, which is why it has to be added deliberately rather than guessed.
 *
 * Deliberately not derived from `VERCEL_ENV`: that is only exposed to the
 * browser when "Enable access to System Environment Variables" is ticked in
 * the project dashboard, so it can silently be absent.
 */
export const DB_LABEL = process.env.NEXT_PUBLIC_DB_LABEL?.trim() ?? "";

/**
 * The Supabase project this build points at, e.g. `gneviatcfuclfankbozy`.
 *
 * Shown in the footer on every build, labelled or not, so which database is
 * being used is always answerable by looking rather than by remembering. It is
 * not a secret: it is the hostname every request from this browser already
 * goes to, and it grants nothing.
 *
 * Returns "" for anything that is not a Supabase URL — a local stack on
 * 127.0.0.1, or no database at all — rather than printing a misleading guess.
 */
export function projectRef(url: string = SUPABASE_URL): string {
  const match = /^https:\/\/([a-z0-9-]+)\.supabase\.(co|in)$/i.exec(url.trim());
  return match ? match[1] : "";
}

export const SUPABASE_MISSING_MESSAGE =
  "Job Sifter has no Supabase project configured, so nobody can sign in yet.";
