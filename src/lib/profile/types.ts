/**
 * What the tool knows about you, and what it does with it.
 *
 * This is deliberately shallow. An earlier version modelled roles, dates and
 * individual bullets, which forced the parser to be accurate at bullet level
 * and pushed the tool towards "your resume must be formatted our way" — wrong
 * for people who are not developers.
 *
 * The parser's only job now is producing a profile for the AI, and the AI reads
 * words. Whether an achievement arrives as one bullet or three fragments makes
 * no difference to it.
 */

/** Never leaves the browser. Stripped from the text before anything is sent. */
export interface Contact {
  name: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
}

export type RemotePreference = "remote" | "hybrid" | "onsite" | "unstated";

export const REMOTE_LABELS: Record<RemotePreference, string> = {
  remote: "Remote only",
  hybrid: "Hybrid",
  onsite: "On-site",
  unstated: "Not stated",
};

/**
 * The editable profile. Every field is the user's to correct — the AI proposes,
 * it never decides (PRD §16).
 */
export interface Profile {
  /** A few sentences on skills and experience. Sent to the AI when screening. */
  summary: string;
  yearsExperience: number;
  /** "Junior", "Mid-level", "Senior" — free text, because titles vary. */
  seniority: string;
  /** What to search for. These feed the search box. */
  jobTitles: string[];
  skills: string[];
  locations: string[];
  remotePreference: RemotePreference;
}

export const EMPTY_PROFILE: Profile = {
  summary: "",
  yearsExperience: 0,
  seniority: "",
  jobTitles: [],
  skills: [],
  locations: [],
  remotePreference: "unstated",
};

/** How a profile came to exist, so the UI can be honest about it. */
export type ProfileSource = "ai" | "manual";

export interface StoredProfile extends Profile {
  source: ProfileSource;
  /** Kept in this browser only, never sent anywhere (PRD §07). */
  contact: Contact;
  /**
   * The resume text exactly as it was sent on upload — identifiers already
   * replaced by placeholders.
   *
   * Kept so the user can SEE it. The disclosure previously described this
   * request in a sentence and showed only the profile, which meant the panel
   * headed "exactly what the AI is sent" displayed the least sensitive payload
   * and hid the most sensitive one. Evidence beats assurance.
   *
   * Empty when the profile was typed by hand: nothing was sent.
   */
  maskedResumeText: string;
}
