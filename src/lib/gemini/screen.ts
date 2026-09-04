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
  /**
   * Years of experience the posting demands, when it says so. null when the
   * visible text does not — which, on a 500-character snippet, is often.
   *
   * Separated from the fit score for the same reason the degree is: a number
   * the posting stated is a FACT, the score is a JUDGEMENT, and mixing them
   * hides which one is which.
   */
  yearsRequired: number | null;
  /**
   * What the score could actually be based on.
   *
   * Measured on a real posting: "Quality Automation Engineer Level 2b" at Costco
   * returned 500 characters of "About Costco Wholesale: a multi-billion-dollar
   * global retailer..." — company boilerplate, no requirements, nothing about
   * the work. It scored 85, on the title alone, while the real advert wanted 8+
   * years. Large employers open this way often, so this is a whole class of
   * posting, not one bad row.
   */
  judgedOn: "role_details" | "title_only";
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
    yearsRequired: {
      type: "integer",
      description:
        "Minimum years of experience the posting demands. Use 0 if the visible text does not state one — never guess.",
    },
    judgedOn: {
      type: "string",
      enum: ["role_details", "title_only"],
      description:
        "role_details if the text describes the actual work, duties or requirements. title_only if it is company boilerplate and the job title was all you had.",
    },
  },
  required: ["fit", "reason", "strengths", "gaps", "degree", "yearsRequired", "judgedOn"],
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
1. Report **yearsRequired**: the minimum years of experience this posting
   demands, if its text says so ("8+ years", "5-7 years", "minimum 4 years").
   Use 0 when the visible text does not state one. Never guess a number.
2. Score fit from 0-100: how well does this candidate's actual experience match
   what this role needs? Weigh the work they have done above job titles.
3. Give one plain sentence saying why, addressed to the candidate as "you".
4. List up to three genuine strengths for this role and up to three real gaps.
   A gap the posting does not mention is not a gap.
5. Report the degree requirement ONLY if this posting's text states one.

WHAT YOU ARE ACTUALLY LOOKING AT
Report **judgedOn**. Many large employers open with several paragraphs about the
company, so 500 characters can be entirely "About us" with nothing about the
job. If the text in front of you describes duties, requirements or the work
itself, answer "role_details". If it is company blurb and the job TITLE was all
you really had to go on, answer "title_only" — honestly, even when the title
matches the candidate well.

A title alone cannot support a confident score. Say so rather than scoring as if
you had read the advert.

HOW SENIORITY MUST AFFECT THE SCORE
The candidate's own years are given above. When the posting states a minimum and
the candidate is below it, that gap is the single biggest thing standing between
them and an interview, and the score must show it:

- Short by 1-2 years  -> cap the score at 65, and say so in gaps.
- Short by 3-5 years  -> cap the score at 45, and say so in gaps.
- Short by 6 or more  -> cap the score at 25, and say so in gaps.

Do not score a role 80+ that asks for years the candidate plainly does not have,
however well the skills line up. A high score on an application that will be
filtered out on experience wastes the person's afternoon.

If the posting states NO minimum, do not invent one and do not apply any cap —
score on the work alone.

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

/**
 * The ceiling a fit score may reach when the posting asks for more years than
 * the candidate has.
 *
 * The prompt asks for this too, but a prompt is a request and this is a rule.
 * The same reasoning as the tailoring citation guard in PRD §10: models drift,
 * a filter does not. A role wanting 8 years scored 85 for a 2-year candidate is
 * what prompted this — an afternoon spent on an application that gets filtered
 * on experience before anyone reads it.
 */
/**
 * The ceiling for a score formed from a job title and company boilerplate.
 *
 * Not a punishment — a statement of what is knowable. A title match is weak
 * evidence, and presenting it as 85 sends someone to an advert whose actual
 * requirements they have never seen.
 */
export const TITLE_ONLY_CAP = 50;

export function seniorityCap(yearsRequired: number | null, candidateYears: number): number {
  if (!yearsRequired || candidateYears <= 0) return 100;
  const short = yearsRequired - candidateYears;
  if (short <= 0) return 100;
  if (short <= 2) return 65;
  if (short <= 5) return 45;
  return 25;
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

export function parseScreenResponse(
  raw: string,
  jobId: string,
  model: string,
  candidateYears = 0,
): ScreenResult {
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

  // 0 and nonsense both mean "the text did not say", which is null here — a
  // stated requirement and a missing one must never look the same.
  const rawYears = Number(body.yearsRequired);
  const yearsRequired =
    Number.isFinite(rawYears) && rawYears > 0 && rawYears <= 50 ? Math.round(rawYears) : null;

  const judgedOn = body.judgedOn === "title_only" ? "title_only" : "role_details";

  const cap = Math.min(
    seniorityCap(yearsRequired, candidateYears),
    judgedOn === "title_only" ? TITLE_ONLY_CAP : 100,
  );
  const rawFit = clamp(body.fit, 0, 100, 0);
  const fit = Math.min(rawFit, cap);

  const gaps = stringList(body.gaps);
  // If the cap bit and the model did not mention why, say it ourselves — a
  // score that dropped without explanation is worse than one that never moved.
  if (judgedOn === "title_only") {
    gaps.unshift("the visible text was company blurb — nothing about the actual role");
  } else if (fit < rawFit && !gaps.some((g) => /year|experien|senior/i.test(g))) {
    gaps.unshift(`asks for ${yearsRequired}+ years, you have ${candidateYears}`);
  }

  return {
    jobId,
    fit,
    reason: typeof body.reason === "string" ? body.reason.trim() : "",
    strengths: stringList(body.strengths),
    gaps: gaps.slice(0, 3),
    degree,
    yearsRequired,
    judgedOn,
    model,
  };
}

export interface ScreenOptions {
  apiKey: string;
  maskedProfile: string;
  /** Used to enforce the seniority cap in code, not only in the prompt. */
  candidateYears: number;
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
      /**
       * Generous, because "slow" and "stuck" are not the same thing.
       *
       * This was 45 seconds, chosen on the assumption that a 500-character job
       * snippet answers in seconds. Measured on a real key: a ONE WORD prompt to
       * this model took 66.8 seconds and returned 200. At that speed a 45 second
       * cap would have failed every call in a run and turned a slow afternoon
       * into a broken feature — the timeout causing the outage it exists to
       * report.
       *
       * So the cap is only for a request that is never coming back, and the
       * pacing between calls is what keeps the run polite.
       */
      timeoutMs: 120_000,
    });

  try {
    const raw = await call(model);
    return { result: parseScreenResponse(raw, options.job.id, model, options.candidateYears) };
  } catch (error) {
    if (error instanceof GeminiError && error.kind === "model_missing" && model !== GEMINI.fallbackModel) {
      const raw = await call(GEMINI.fallbackModel);
      return {
        result: parseScreenResponse(
          raw,
          options.job.id,
          GEMINI.fallbackModel,
          options.candidateYears,
        ),
        switchedTo: GEMINI.fallbackModel,
      };
    }
    throw error;
  }
}
