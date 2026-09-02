import type { Contact, Profile } from "./types";
import { findLeaks } from "./contact";

/**
 * The profile as the job-screening step sends it (PRD §07).
 *
 * By construction this is already non-identifying: it is assembled from the
 * profile's own fields — summary, years, seniority, skills, titles — and never
 * from resume text. The leak check runs anyway, because the user can type
 * anything into those fields, and it would be easy to paste a name into the
 * summary while correcting it.
 */

export interface MaskedProfile {
  text: string;
  /** Empty unless something identifying got in. The caller must not send if not. */
  leaks: string[];
}

export function buildMaskedProfile(profile: Profile, contact: Contact): MaskedProfile {
  const parts: string[] = [];

  if (profile.yearsExperience > 0 || profile.seniority) {
    const span = profile.yearsExperience > 0 ? `${profile.yearsExperience} years` : "";
    parts.push(["Experience:", span, profile.seniority].filter(Boolean).join(" "));
  }
  if (profile.jobTitles.length > 0) parts.push(`Target roles: ${profile.jobTitles.join("; ")}`);
  if (profile.skills.length > 0) parts.push(`Skills: ${profile.skills.join(", ")}`);
  if (profile.locations.length > 0) parts.push(`Works in: ${profile.locations.join(", ")}`);
  if (profile.remotePreference !== "unstated") {
    parts.push(`Prefers: ${profile.remotePreference}`);
  }
  if (profile.summary) parts.push(profile.summary);

  const text = parts.join("\n");
  return { text, leaks: findLeaks(text, contact) };
}

/** True when there is enough here to judge a job against. */
export function isUsable(profile: Profile): boolean {
  return profile.summary.trim().length > 0 || profile.skills.length > 0;
}
