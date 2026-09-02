/**
 * What comes out of a resume file.
 *
 * Deliberately thin. An earlier version modelled roles, dates and individual
 * bullets, plus a set of structural signals for an ATS format report — that
 * work is parked under `src/parked/ats`. The parser's job now is text, because
 * text is all the profile step needs.
 */

export type SourceFormat = "pdf" | "docx";

export interface ParsedResume {
  text: string;
  format: SourceFormat;
  pages: number;
  /** Warnings the reader raised. Surfaced only if the text looks unusable. */
  parserWarnings: string[];
}
