import { GEMINI } from "./config";
import { generate, GeminiError } from "./client";
import type { DegreeVerdict } from "../degree";
import type { Job } from "../types";

/**
 * Asks Gemini one question per posting: how well does this match the
 * candidate, and why.
 *
 * NARROWED ON PURPOSE. The AI's job here is fit ranking, not degree judgement.
 * Adzuna returns 500 characters — measured: min 499, median 500, max 500 — which
 * is plenty to score "does six years of support engineering match this role",
 * and nowhere near enough to settle education, which Indian postings state well
 * past that cut. So the model is asked for a degree verdict only where the text
 * in front of it actually says something, and told in as many words never to
 * infer a requirement's absence from text that simply stopped.
 *
 * Only the masked profile is sent (§07). The posting text is public already.
 */

export interface ScreenResult {
  jobId: string;
  fit: number;
  reason: string;
  strengths: string[];
  gaps: string[];
  /** "not_stated" whenever the visible text does not settle it. */
  degree: DegreeVerdict | "not_stated";
  /** The model that answered — may be the fallback. */
  model: string;
}

/** Below this there is not enough posting text to judge anything, so spending
 *  a request would buy a guaranteed "cannot tell". */
export const MIN_TEXT_FOR_SCREENING = 120;

export function isWorthScreening(job: Job): boolean {
  return job.description.trim().length >= MIN_TEXT_FOR_SCREENING;
}

export const SCREEN_SCHEMA = {
  type: "object",
  properties: {
    fit: {
      type: "integer",
      description: "0-100. How well the candidate's experience matches this role.",
    },
    reason: {
      type: "string",
      description: "One sentence, plain English, addressed to the candidate.",
    },
    strengths: { type: "array", items: { type: "string" }, description: "Up to 3 short phrases." },
    gaps: { type: "array", items: { type: "string" }, description: "Up to 3 short phrases." },
    degree: {
      type: "string",
      enum: ["required", "equivalent", "preferred", "not_required", "not_stated"],
    },
  },
  required: ["fit", "reason", "strengths", "gaps", "degree"],
} as const;

export function buildScreenPrompt(maskedProfile: string, job: Job): string {
  return `You are helping someone decide which jobs are worth applying to.

CANDIDATE (anonymised on purpose — you will not be given a name or employers):
${maskedProfile}

JOB POSTING
Title: ${job.title}
Location: ${job.location}
Text: ${job.description}

YOUR TASK
1. Score fit from 0-100: how well does this candidate's actual experience match
   what this role needs? Weigh the work they have done above job titles.
2. Give one plain sentence saying why, addressed to the candidate as "you".
3. List up to three genuine strengths for this role and up to three real gaps.
   A gap the posting does not mention is not a gap.
4. Report the degree requirement ONLY if this posting's text states one.

CRITICAL RULE ABOUT THE DEGREE FIELD
This posting text is truncated — it is roughly the first 500 characters of a
longer advert, and it stops mid-sentence. Education requirements are usually
stated further down than this.

So: answer "not_stated" unless the text in front of you actually mentions
education. Do NOT infer that no degree is needed from the absence of any
mention. Absence of evidence is not evidence of absence, and a wrong
"not_required" here sends someone to an application that will reject them.

Use "required" only for wording like "degree required/mandatory/must have", or
a labelled field such as "Eligibility: B.E / B.Tech". Use "equivalent" when
experience is offered in place of a degree. Use "preferred" for soft wording.
Use "not_required" only when the text says outright that no degree is needed.

Answer as JSON matching the schema.`;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
}

function stringList(value: unknown, limit = 3): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, limit);
}

const DEGREE_VALUES = new Set([
  "required",
  "equivalent",
  "preferred",
  "not_required",
  "not_stated",
]);

export function parseScreenResponse(raw: string, jobId: string, model: string): ScreenResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Occasionally a model wraps JSON in prose or a code fence despite the
    // schema. Recover the object rather than losing the request we paid for.
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new GeminiError("bad_response", "The model's answer was not JSON.");
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      throw new GeminiError("bad_response", "The model's answer was not JSON.");
    }
  }

  const body = parsed as Record<string, unknown>;
  const degree = typeof body.degree === "string" && DEGREE_VALUES.has(body.degree)
    ? (body.degree as ScreenResult["degree"])
    : "not_stated";

  return {
    jobId,
    fit: clamp(body.fit, 0, 100, 0),
    reason: typeof body.reason === "string" ? body.reason.trim() : "",
    strengths: stringList(body.strengths),
    gaps: stringList(body.gaps),
    degree,
    model,
  };
}

export interface ScreenOptions {
  apiKey: string;
  maskedProfile: string;
  job: Job;
  signal?: AbortSignal;
  /** Set once a fallback has been chosen, so every later job uses it too
   *  instead of re-discovering the missing model one 404 at a time. */
  preferredModel?: string;
}

export interface ScreenOutcome {
  result: ScreenResult;
  /** Set when this call had to fall back, so the caller can remember it. */
  switchedTo?: string;
}

/**
 * Screens one job. If the configured model is missing, this retries once on
 * the fallback and reports the switch — a model retired between releases
 * should degrade the search, not end it.
 */
export async function screenJob(options: ScreenOptions): Promise<ScreenOutcome> {
  const prompt = buildScreenPrompt(options.maskedProfile, options.job);
  const model = options.preferredModel ?? GEMINI.screeningModel;

  const call = async (which: string) =>
    generate({
      apiKey: options.apiKey,
      model: which,
      prompt,
      responseSchema: SCREEN_SCHEMA as unknown as Record<string, unknown>,
      signal: options.signal,
    });

  try {
    const raw = await call(model);
    return { result: parseScreenResponse(raw, options.job.id, model) };
  } catch (error) {
    if (error instanceof GeminiError && error.kind === "model_missing" && model !== GEMINI.fallbackModel) {
      const raw = await call(GEMINI.fallbackModel);
      return {
        result: parseScreenResponse(raw, options.job.id, GEMINI.fallbackModel),
        switchedTo: GEMINI.fallbackModel,
      };
    }
    throw error;
  }
}
