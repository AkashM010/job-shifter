import { generate, GeminiError } from "../gemini/client";
import { GEMINI } from "../gemini/config";
import { EMPTY_PROFILE, type Profile, type RemotePreference } from "./types";

/**
 * One request per resume: read the stripped text and propose a profile.
 *
 * PRD §16: "Most people don't know the full range of titles their experience
 * actually qualifies them for." So the model suggests, and every field it
 * returns is editable — a starting point, never a verdict.
 *
 * What it receives has already had the name, contact details and links removed
 * (see contact.ts), and the caller refuses to send if the leak check finds
 * anything. This is the only request made about the resume itself.
 */

/** Enough to characterise anyone; beyond this is diminishing returns on quota. */
const MAX_TEXT = 12_000;

export const PROFILE_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description:
        "Two or three sentences on what this person does and is good at, written in the second person as 'you'.",
    },
    yearsExperience: {
      type: "integer",
      description: "Total years of professional experience. 0 if it cannot be told.",
    },
    seniority: {
      type: "string",
      description: "One of: Intern, Junior, Mid-level, Senior, Lead, Principal.",
    },
    jobTitles: {
      type: "array",
      items: { type: "string" },
      description:
        "3 to 6 job titles worth searching for, as they appear on job boards. Include titles the experience qualifies them for, not only ones they have held.",
    },
    skills: {
      type: "array",
      items: { type: "string" },
      description: "Up to 12 concrete tools, technologies or practices.",
    },
    locations: {
      type: "array",
      items: { type: "string" },
      description: "Cities or countries mentioned as work locations. Empty if none.",
    },
    remotePreference: {
      type: "string",
      enum: ["remote", "hybrid", "onsite", "unstated"],
    },
  },
  required: ["summary", "yearsExperience", "seniority", "jobTitles", "skills", "remotePreference"],
} as const;

export function buildProfilePrompt(body: string): string {
  return `Read this resume and describe the person, so they can be matched to job postings.

The text has had the candidate's name, contact details and links removed on
their own device before being sent. Placeholders like [name] and [email] are
where those were. Do not try to guess them, and do not comment on them.

RESUME
${body.slice(0, MAX_TEXT)}

WHAT TO RETURN

- **summary**: two or three sentences on what they do and are good at, written to
  them as "you". This is what a job will later be matched against, so lead with
  the work they have actually done rather than adjectives.
- **yearsExperience**: total professional years. If dates are unclear, say 0
  rather than guessing high.
- **seniority**: Intern, Junior, Mid-level, Senior, Lead or Principal.
- **jobTitles**: 3 to 6 titles worth searching job boards for. Most people do not
  know the full range their experience qualifies them for, so include adjacent
  roles they could plausibly get, not only the ones they have held. Use the
  wording job boards use.
- **skills**: up to 12 concrete tools, technologies or practices. Named things,
  not qualities.
- **locations**: cities or countries mentioned as places they work. Empty if none.
- **remotePreference**: only if the resume says so; otherwise "unstated".

Answer as JSON matching the schema.`;
}

const SENIORITY = ["Intern", "Junior", "Mid-level", "Senior", "Lead", "Principal"];
const REMOTE: RemotePreference[] = ["remote", "hybrid", "onsite", "unstated"];

function stringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ].slice(0, limit);
}

export function parseProfileResponse(raw: string): Profile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new GeminiError("bad_response", "The model's answer was not JSON.");
    parsed = JSON.parse(match[0]);
  }
  const body = parsed as Record<string, unknown>;

  const years = Number(body.yearsExperience);
  const seniority = typeof body.seniority === "string" ? body.seniority.trim() : "";
  const remote = body.remotePreference;

  return {
    ...EMPTY_PROFILE,
    summary: typeof body.summary === "string" ? body.summary.trim() : "",
    // A wrong number here is worse than none: it would be sent as fact on
    // every subsequent job match.
    yearsExperience: Number.isFinite(years) ? Math.min(60, Math.max(0, Math.round(years))) : 0,
    seniority: SENIORITY.find((s) => s.toLowerCase() === seniority.toLowerCase()) ?? seniority,
    jobTitles: stringList(body.jobTitles, 6),
    skills: stringList(body.skills, 12),
    locations: stringList(body.locations, 5),
    remotePreference: REMOTE.includes(remote as RemotePreference)
      ? (remote as RemotePreference)
      : "unstated",
  };
}

export interface ExtractOptions {
  body: string;
  apiKey: string;
  signal?: AbortSignal;
  /** The model that answered when the key was tested, if any. */
  preferredModel?: string;
}

export interface ExtractOutcome {
  profile: Profile;
  model: string;
  switchedTo?: string;
}

/** One call, with the same fallback the screening path uses: a model retired
 *  between releases should degrade the request, not end it. */
export async function extractProfile(options: ExtractOptions): Promise<ExtractOutcome> {
  const prompt = buildProfilePrompt(options.body);
  const model = options.preferredModel ?? GEMINI.screeningModel;

  const call = (which: string) =>
    generate({
      apiKey: options.apiKey,
      model: which,
      prompt,
      responseSchema: PROFILE_SCHEMA as unknown as Record<string, unknown>,
      signal: options.signal,
      temperature: 0.2,
    });

  try {
    return { profile: parseProfileResponse(await call(model)), model };
  } catch (error) {
    if (
      error instanceof GeminiError &&
      error.kind === "model_missing" &&
      model !== GEMINI.fallbackModel
    ) {
      const raw = await call(GEMINI.fallbackModel);
      return {
        profile: parseProfileResponse(raw),
        model: GEMINI.fallbackModel,
        switchedTo: GEMINI.fallbackModel,
      };
    }
    throw error;
  }
}
