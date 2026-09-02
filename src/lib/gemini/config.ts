/**
 * Everything about Gemini that is likely to change.
 *
 * PRD §14 names this as a certainty rather than a risk: Google cut quotas once
 * already, no longer publishes a fixed limits table, and ships a new model
 * generation every few months. So the model name lives here — and can be
 * overridden by environment without a code change — and NO daily ceiling is
 * encoded anywhere in the app. Running out is handled when the API says so,
 * not predicted from a number in a document.
 *
 * The key is not tied to a model. The model is chosen per request, in the URL
 * path, so one key calls any of these.
 */

export const GEMINI = {
  apiBase: "https://generativelanguage.googleapis.com/v1beta",

  /** Screening every posting in a search. Cheapest per call. */
  screeningModel: process.env.NEXT_PUBLIC_GEMINI_SCREENING_MODEL ?? "gemini-3.5-flash-lite",

  /**
   * Used only when the screening model comes back "not found" — a model being
   * retired mid-search should degrade to the next one up, not fail the search.
   */
  fallbackModel: process.env.NEXT_PUBLIC_GEMINI_FALLBACK_MODEL ?? "gemini-3.6-flash",

  /** Per-job resume tailoring. Phase 4; declared here so it is never hardcoded
   *  at the call site when that arrives. */
  tailoringModel: process.env.NEXT_PUBLIC_GEMINI_TAILORING_MODEL ?? "gemini-3.6-flash",

  /**
   * Kept below the free tier's ~15 requests/minute. This is a pace, not a
   * budget: it stops us tripping the limit, and says nothing about how many
   * requests a day are available.
   */
  requestsPerMinute: 12,

  /** Where the user can see their real, current quota. The only source of
   *  truth — see the note above. */
  studioUrl: "https://aistudio.google.com/app/apikey",
} as const;

export type GeminiModel = string;
