/**
 * A free, no-AI reading of whether a posting demands a degree — the constraint
 * the whole tool exists for (PRD §09).
 *
 * This is mainly a LABEL. It reads only the text Adzuna returns, which is
 * capped at 500 characters — measured across a live India search: min 499,
 * median 500, max 500, every one truncated mid-sentence. Indian postings state
 * B.E./B.Tech well past that, so 98% of a real search is genuinely unjudgeable.
 *
 * The one verdict worth acting on is "required", because it is a positive
 * finding: the text says the thing. Everything else is a softer signal or an
 * absence, and an absence here is a fact about the snippet, not about the job.
 * See FILTERABLE_VERDICT.
 */

export type DegreeVerdict =
  | "not_required"
  | "equivalent"
  | "preferred"
  | "required"
  | "unclear"
  | "unmentioned";

/**
 * Badge text.
 *
 * "unmentioned" deliberately does NOT say "no degree mentioned". Adzuna caps
 * descriptions at 500 characters and Indian postings state B.E./B.Tech well
 * past that, so silence in the text we have is not silence in the posting.
 * Absence of evidence must never render as evidence of absence.
 */
export const DEGREE_LABELS: Record<DegreeVerdict, string> = {
  not_required: "No degree needed",
  equivalent: "Experience accepted",
  preferred: "Degree preferred",
  required: "Degree required",
  unclear: "Education mentioned",
  unmentioned: "Not stated — check posting",
};

/** Shorter forms, for use after a count: "44 not stated". */
export const DEGREE_SHORT: Record<DegreeVerdict, string> = {
  not_required: "no degree needed",
  equivalent: "experience accepted",
  preferred: "degree preferred",
  required: "degree required",
  unclear: "education mentioned, unclear",
  unmentioned: "not stated in the text we have",
};

/**
 * Only one verdict is safe to filter on. "required" is a positive finding —
 * the text says the thing — so it is trustworthy when it fires. Every other
 * verdict is either a softer signal or an absence, and filtering on an absence
 * would hide jobs on the strength of text nobody fetched.
 */
export const FILTERABLE_VERDICT: DegreeVerdict = "required";

export const DEGREE_NOTES: Record<DegreeVerdict, string> = {
  not_required: "The text says outright that no degree is needed.",
  equivalent: "A degree is named, but experience is offered instead. Worth applying to.",
  preferred: "A soft mention — wanted, not demanded.",
  required: "The text ties a degree to words like required, mandatory or must have.",
  unclear: "Education comes up, but not in a way this pattern match can judge. Read the posting.",
  unmentioned:
    "No education wording in the text we have — but Adzuna returns only the first 500 characters, and education is normally stated further down. This means not stated in the snippet, not no degree needed.",
};

/**
 * Words naming a qualification.
 *
 * Two-letter abbreviations need care. Bare "BE" is absent because it is far
 * more often the verb; bare "BS"/"MS"/"BA"/"MA" are absent because of MS SQL,
 * MS Teams and Business Analyst. They are matched only in the forms that can
 * only mean a degree: dotted (B.S.), slashed (BS/MS — the phrasing §09 itself
 * cites), or followed by "degree" or "in <field>".
 */
const DEGREE_NOUN = new RegExp(
  [
    "bachelor'?s?",
    "master'?s?",
    "ph\\.?\\s?d",
    "doctorate",
    "degree",
    "b\\.?tech|btech",
    "b\\.?e\\.",
    "b\\.?sc|bsc",
    "m\\.?tech|mtech",
    "m\\.?sc|msc",
    "bca|mca|mba",
    "undergraduate",
    "post\\s?graduate",
    "graduation",
    "b\\.s\\.|m\\.s\\.|b\\.a\\.|m\\.a\\.",
    "\\b(?:bs|ba|ms|ma)\\s*/\\s*(?:bs|ba|ms|ma|phd)\\b",
    "\\b(?:bs|ba|ms|ma)\\s+(?:degree|in\\s)",
  ].join("|"),
  "gi",
);

/** Read this far either side of a qualification word when looking for what
 *  qualifies it. Wide enough for "Bachelor's degree in Computer Science or
 *  equivalent practical experience". */
const WINDOW = 90;

const EXPLICITLY_NOT = [
  /no\s+degree/,
  /degree\s+(is\s+)?not\s+(required|needed|necessary)/,
  /(don'?t|do\s+not|does\s+not)\s+require\s+a\s+degree/,
  /without\s+a\s+degree/,
  /no\s+formal\s+(education|qualification)/,
  /degree[-\s]free/,
];

const EQUIVALENT = [
  /or\s+equivalent/,
  /equivalent\s+(practical\s+|work\s+|professional\s+)?experience/,
  /or\s+(relevant|comparable|commensurate)\s+experience/,
  /in\s+lieu\s+of\s+a?\s*degree/,
];

/**
 * Each guarded against a preceding "not", because "desirable but not
 * essential" is the opposite of a requirement and reading it as one would hide
 * a job the user could have had.
 */
const NOT = "(?<!\\bnot\\s)";
const REQUIRED = [
  new RegExp(`${NOT}required`),
  new RegExp(`${NOT}mandatory`),
  new RegExp(`${NOT}essential`),
  /must\s+(have|possess|hold)/,
  /is\s+a\s+must/,
  /minimum\s+(qualification|education)/,
  // Indian postings routinely state the gate as a labelled field —
  // "Eligibility: B.E / B.Tech (Graduate)" — with no verb at all. Found by
  // reading a real Adzuna India response, where it was the only true degree
  // statement in fifty listings and the label was the only thing marking it.
  /(eligibility|qualification|educational?\s+qualification)\s*[:\-]/,
];

const PREFERRED = [
  /preferred/,
  /preferably/,
  /desirable/,
  /desired/,
  /is\s+a\s+plus/,
  /an?\s+advantage/,
  /nice\s+to\s+have/,
  /beneficial/,
  /ideally/,
];

function anyMatch(patterns: RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/**
 * Reads title and description together and returns one verdict.
 *
 * Precedence is deliberate. "Equivalent accepted" beats "required", because
 * "Bachelor's degree required, or equivalent experience" is a job you can
 * apply for. "Required" beats "preferred", because "Bachelor's required,
 * Master's preferred" is a hard gate.
 */
export function readDegreeRequirement(title: string, description: string): DegreeVerdict {
  const text = `${title}. ${description}`.toLowerCase().replace(/\s+/g, " ");

  if (anyMatch(EXPLICITLY_NOT, text)) return "not_required";

  // Collect the neighbourhood of every qualification word, then judge those
  // windows rather than the whole document — otherwise a "required" anywhere
  // in a long posting would attach itself to an unrelated degree mention.
  const windows: string[] = [];
  for (const match of text.matchAll(DEGREE_NOUN)) {
    const at = match.index ?? 0;
    windows.push(text.slice(Math.max(0, at - WINDOW), at + match[0].length + WINDOW));
  }

  if (windows.length === 0) return "unmentioned";
  if (windows.some((w) => anyMatch(EQUIVALENT, w))) return "equivalent";
  if (windows.some((w) => anyMatch(REQUIRED, w))) return "required";
  if (windows.some((w) => anyMatch(PREFERRED, w))) return "preferred";
  return "unclear";
}
