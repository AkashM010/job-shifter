import type { Profile, ProfileSource, RemotePreference, StoredProfile } from "../profile/types";
import type { FormState } from "../form";
import type { Job } from "../types";

/**
 * What an account holds on the server, and — more importantly — what it does
 * not (PRD §07, §16).
 *
 * ON THE SERVER: the profile the AI is scored against, the resume body with the
 * contact block already removed, the job lists, and the search settings. All of
 * it either non-identifying or already stripped.
 *
 * IN THE BROWSER, ALWAYS: the contact block (name, email, phone, address,
 * links) and the Gemini key. Having a database is exactly the moment those two
 * quietly move server-side because some sync is easier that way, so the split
 * is enforced by `toAccountProfile` below rather than by remembering.
 */

export interface AccountProfile {
  summary: string;
  yearsExperience: number;
  seniority: string;
  jobTitles: string[];
  skills: string[];
  locations: string[];
  remotePreference: RemotePreference;
  source: ProfileSource;
  /** The stripped resume body — what was sent to the model, nothing more. */
  resumeText: string;
}

/** A user's own Adzuna application credentials. Absent means the shared pool. */
export interface AdzunaKeys {
  appId: string;
  appKey: string;
}

export interface AccountSettings {
  form: Partial<FormState>;
  /** Null when they have not added their own — the normal case. */
  adzuna: AdzunaKeys | null;
}

export interface AccountJob {
  jobId: string;
  job: Job;
  /** Epoch ms. Applied and hidden lists are ordered by it. */
  at: number;
}

/** One fit score as the account holds it, with what it was judged against. */
export interface AccountScore {
  jobId: string;
  result: unknown;
  fingerprint: string;
  at: number;
}

export interface Account {
  profile: AccountProfile | null;
  settings: AccountSettings;
  saved: AccountJob[];
  applied: AccountJob[];
  hidden: AccountJob[];
  /** Ids only. Enough to answer "seen this before", and a copy of nothing. */
  seen: string[];
  /**
   * Fit scores, keyed by posting. These follow the account where the search
   * results themselves do not: a listing is cheap to fetch again, a score is
   * two hundred Gemini requests and a quarter of an hour.
   */
  scores: AccountScore[];
  /**
   * The last search, whole: the postings, the rejected pile and the counts.
   *
   * The rejected pile travels with it deliberately. PRD §04 — without it a
   * short list reads as a broken tool rather than a strict one, so syncing the
   * kept postings alone would hand a second device a shorter list and no
   * explanation for it.
   *
   * Opaque here because its shape belongs to the client (`StoredRun`); this
   * layer only moves it.
   */
  lastRun: unknown | null;
}

/**
 * The one place a local profile becomes a server profile.
 *
 * Every field is named explicitly. Spreading the stored profile would carry
 * `contact` along with it, and the failure would be silent — the rows would
 * just quietly start holding somebody's phone number. Listing the fields makes
 * adding one a decision rather than an accident, and the test asserts no
 * contact field survives.
 */
export function toAccountProfile(stored: StoredProfile): AccountProfile {
  return {
    summary: stored.summary,
    yearsExperience: stored.yearsExperience,
    seniority: stored.seniority,
    jobTitles: stored.jobTitles,
    skills: stored.skills,
    locations: stored.locations,
    remotePreference: stored.remotePreference,
    source: stored.source,
    resumeText: stored.maskedResumeText,
  };
}

/**
 * The other direction, on a device that has the account but not the contact
 * block — a phone, a fresh browser.
 *
 * The contact block does not sync and never will, so it comes back empty. That
 * is not an incomplete profile and must not be presented as one: nothing in the
 * app reads those fields, they exist only to have been removed.
 */
export function fromAccountProfile(
  account: AccountProfile,
  contact: StoredProfile["contact"],
): StoredProfile {
  return {
    summary: account.summary,
    yearsExperience: account.yearsExperience,
    seniority: account.seniority,
    jobTitles: account.jobTitles,
    skills: account.skills,
    locations: account.locations,
    remotePreference: account.remotePreference,
    source: account.source,
    maskedResumeText: account.resumeText,
    contact,
  };
}

/** True when there is enough of a profile to be worth showing as "yours". */
export function hasProfile(profile: AccountProfile | null): boolean {
  if (!profile) return false;
  return (
    profile.summary.trim().length > 0 ||
    profile.skills.length > 0 ||
    profile.jobTitles.length > 0
  );
}

export type { Profile };
