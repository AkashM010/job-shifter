/**
 * The resume, as the tool understands it.
 *
 * PRD §10: the uploaded file is converted once into structured pieces and then
 * never modified again. Everything downstream — the clean rebuild, the masked
 * profile, and one day the per-job tailoring — is generated from this structure
 * rather than by editing the original. That is what makes every output
 * single-column and parser-safe by construction.
 *
 * All of this lives in the browser and never reaches our server (§07).
 */

export interface Contact {
  name: string;
  email: string;
  phone: string;
  location: string;
  /** LinkedIn, GitHub, portfolio — whatever the resume listed. */
  links: string[];
}

export interface ExperienceEntry {
  id: string;
  title: string;
  company: string;
  /** Kept as written. The tool has no code path that rewrites a date (§10). */
  dates: string;
  bullets: string[];
}

export interface ResumeSection {
  id: string;
  heading: string;
  lines: string[];
}

export interface ResumeStructure {
  contact: Contact;
  summary: string;
  experience: ExperienceEntry[];
  /** Education, skills, certifications, projects — anything not experience. */
  sections: ResumeSection[];
  /** Everything the parser could not place. Shown to the user, never dropped
   *  silently: a lost line is worse than an untidy one. */
  unplaced: string[];
}

/* ---------- what came out of the file ---------- */

export type SourceFormat = "pdf" | "docx";

/** Structural signals read off the file itself, used by the ATS checks. */
export interface DocumentSignals {
  format: SourceFormat;
  pages: number;
  characters: number;
  /** Text laid out in more than one column. Detected for PDF; unknowable for
   *  DOCX through mammoth, hence null. */
  multiColumn: boolean | null;
  /** Text sitting in the top or bottom margin of a PDF page. */
  textInMargins: boolean | null;
  /** What that margin text actually said — contact details up there are the
   *  case that matters, because parsers drop the region wholesale. */
  marginText: string;
  hasTables: boolean | null;
  imageCount: number | null;
  /** Warnings the parser itself raised, e.g. unsupported elements. */
  parserWarnings: string[];
}

export interface ParsedResume {
  text: string;
  signals: DocumentSignals;
}

/* ---------- the format check (§10 Part A) ---------- */

export type FindingSeverity = "breaks" | "risky" | "fine" | "unknown";

export interface AtsFinding {
  id: string;
  severity: FindingSeverity;
  title: string;
  /** Plain language: what this does to a parser, and what to do about it. */
  detail: string;
}
