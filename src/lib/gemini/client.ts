import { GEMINI, type GeminiModel } from "./config";

/**
 * A direct REST client for Gemini, called from the browser with the user's own
 * key (PRD §08, §15 — "call the REST endpoint directly from the browser; no SDK
 * required").
 *
 * The key never reaches our server. This module is deliberately usable from a
 * plain function so it can be tested against a stubbed fetch.
 */

export type GeminiFailure =
  | "invalid_key"
  | "no_access"
  | "model_missing"
  | "rate_limited"
  | "quota_exhausted"
  | "blocked"
  | "network"
  | "bad_response"
  | "server"
  | "timeout";

export class GeminiError extends Error {
  constructor(
    readonly kind: GeminiFailure,
    message: string,
    /** Seconds to wait, when the API told us. */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

/** Written for a person, not a programmer (PRD §08). */
export const FAILURE_MESSAGES: Record<GeminiFailure, string> = {
  invalid_key:
    "That key wasn't recognised. Check you copied the whole thing, including the start.",
  no_access:
    "That key exists but isn't allowed to call this model. Check the key is from Google AI Studio and that the Generative Language API is enabled for its project.",
  model_missing:
    "The model this app asks for isn't available to your key. It will try the fallback model instead.",
  rate_limited: "Going a bit quick for the free tier. Pausing a few seconds.",
  quota_exhausted:
    "Your free allowance for today is used up. It resets on Google's clock — check the live quota in AI Studio for the exact figure.",
  blocked: "Google's safety filter refused to answer for this posting. It has been skipped.",
  network: "Could not reach Google. Check your connection and try again.",
  bad_response: "Google replied with something this app could not read.",
  server: "Google's API had a problem at their end. Trying again usually works.",
  timeout:
    "Google did not answer in time. Nothing was lost — try again, and if it keeps happening the model is likely busy rather than anything being wrong at your end.",
};

interface GeminiApiError {
  error?: { code?: number; message?: string; status?: string };
}

function classify(status: number, body: GeminiApiError): GeminiFailure {
  const message = body.error?.message ?? "";
  if (status === 400 && /api[_ ]?key/i.test(message)) return "invalid_key";
  if (status === 401) return "invalid_key";
  if (status === 403) return /api[_ ]?key/i.test(message) ? "invalid_key" : "no_access";
  if (status === 404) return "model_missing";
  if (status === 429) {
    // Google uses 429 for both "too fast" and "out of allowance". The quota
    // metric names the difference; per-day metrics mean the allowance is gone.
    return /per\s*day|daily|PerDay/i.test(message) ? "quota_exhausted" : "rate_limited";
  }
  if (status >= 500) return "server";
  return "bad_response";
}

/** Google returns a retry delay inside the error details on 429. */
function readRetryAfter(response: Response, body: GeminiApiError): number | undefined {
  const header = response.headers.get("retry-after");
  if (header && Number.isFinite(Number(header))) return Number(header);
  const match = body.error?.message?.match(/retry.{0,12}?(\d+(?:\.\d+)?)\s*s/i);
  return match ? Number(match[1]) : undefined;
}

/**
 * Long enough that a slow but real answer still lands, short enough that a
 * hung request does not look like work.
 *
 * Set high deliberately. Measured on a real key, this model took 66.8 seconds
 * to answer a ONE WORD prompt and returned 200 — so a cap tuned to how long the
 * work "should" take would reject perfectly good answers and manufacture an
 * outage. This is a limit on requests that will never return, nothing more.
 */
const DEFAULT_TIMEOUT_MS = 150_000;

export interface GenerateOptions {
  apiKey: string;
  model: GeminiModel;
  prompt: string;
  /** A JSON Schema. When set, the model is asked to reply as JSON. */
  responseSchema?: Record<string, unknown>;
  signal?: AbortSignal;
  /**
   * How long to wait for Google before giving up.
   *
   * There was no limit at all, which meant a request Google never answered
   * left the app spinning indefinitely — the upload button stuck on "Reading
   * your resume..." with no error and no way to tell whether it was working.
   * The Adzuna call has had a fifteen second cap since phase 1; this had none.
   *
   * Generous by default because a long prompt legitimately takes a while, and
   * cutting off a real answer wastes the request.
   */
  timeoutMs?: number;
  temperature?: number;
}

/** One call. Returns the model's text, which is JSON when a schema was given. */
export async function generate(options: GenerateOptions): Promise<string> {
  const url = `${GEMINI.apiBase}/models/${encodeURIComponent(options.model)}:generateContent`;

  const budget = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const deadline = AbortSignal.timeout(budget);
  // Either the caller cancelling or the deadline passing ends the request; the
  // two are told apart afterwards so a cancel is not reported as a timeout.
  const signal = options.signal
    ? AbortSignal.any([options.signal, deadline])
    : deadline;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      // Header rather than a query parameter, so the key cannot end up in a
      // proxy log or a browser history entry.
      headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
      signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: options.prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0,
          ...(options.responseSchema
            ? { responseMimeType: "application/json", responseSchema: options.responseSchema }
            : {}),
        },
      }),
    });
  } catch (cause) {
    // The deadline fired, not the caller: report it as a timeout so the message
    // says what actually happened rather than blaming the connection.
    if (deadline.aborted) {
      throw new GeminiError("timeout", FAILURE_MESSAGES.timeout);
    }
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    throw new GeminiError("network", FAILURE_MESSAGES.network);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new GeminiError("bad_response", FAILURE_MESSAGES.bad_response);
  }

  if (!response.ok) {
    const kind = classify(response.status, body as GeminiApiError);
    throw new GeminiError(kind, FAILURE_MESSAGES[kind], readRetryAfter(response, body as GeminiApiError));
  }

  const payload = body as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };

  if (payload.promptFeedback?.blockReason) {
    throw new GeminiError("blocked", FAILURE_MESSAGES.blocked);
  }
  const candidate = payload.candidates?.[0];
  if (candidate?.finishReason === "SAFETY") {
    throw new GeminiError("blocked", FAILURE_MESSAGES.blocked);
  }

  const text = candidate?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  if (!text.trim()) throw new GeminiError("bad_response", FAILURE_MESSAGES.bad_response);
  return text;
}

/**
 * Calls the exact model screening will use, so a retired or unavailable model
 * surfaces during setup rather than in the middle of someone's first search.
 */
export interface KeyTestResult {
  ok: boolean;
  /** The model that actually answered — may be the fallback. */
  model?: GeminiModel;
  usedFallback: boolean;
  message: string;
}

/**
 * Retries once on a fault that is Google's rather than the key's.
 *
 * A 503 "model overloaded" is routine on the free tier — especially minutes
 * after a scoring run has pushed a couple of hundred requests through the same
 * model. Landing that on the key setup screen tells somebody their brand new
 * key is broken when it is fine, and PRD §14 names that screen as the single
 * biggest place people give up. So the retry is here rather than in the
 * message.
 *
 * Only server faults and rate limits are retried. A rejected key is a real
 * answer and retrying it would only waste the person's time.
 */
const RETRYABLE: ReadonlySet<GeminiFailure> = new Set(["server", "rate_limited", "timeout"]);

export async function testKey(apiKey: string, signal?: AbortSignal): Promise<KeyTestResult> {
  const once = async (model: GeminiModel) =>
    generate({ apiKey, model, prompt: "Reply with the single word: ready", signal });

  const attempt = async (model: GeminiModel) => {
    try {
      return await once(model);
    } catch (error) {
      if (!(error instanceof GeminiError) || !RETRYABLE.has(error.kind)) throw error;
      await new Promise((resolve) => setTimeout(resolve, error.retryAfter ?? 2_000));
      return once(model);
    }
  };

  try {
    await attempt(GEMINI.screeningModel);
    return {
      ok: true,
      model: GEMINI.screeningModel,
      usedFallback: false,
      message: "Working — you're set.",
    };
  } catch (error) {
    if (!(error instanceof GeminiError)) throw error;

    if (error.kind === "model_missing") {
      try {
        await attempt(GEMINI.fallbackModel);
        return {
          ok: true,
          model: GEMINI.fallbackModel,
          usedFallback: true,
          message: `Working, using ${GEMINI.fallbackModel}. The usual screening model isn't available to your key, so searches will use this one instead.`,
        };
      } catch (fallbackError) {
        const kind = fallbackError instanceof GeminiError ? fallbackError.kind : "bad_response";
        return { ok: false, usedFallback: false, message: FAILURE_MESSAGES[kind] };
      }
    }

    return { ok: false, usedFallback: false, message: error.message };
  }
}
