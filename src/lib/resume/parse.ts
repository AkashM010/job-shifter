"use client";

import type { ParsedResume, SourceFormat } from "./types";

/**
 * Reads a PDF or Word file into text.
 *
 * NON-NEGOTIABLE (PRD §07): this runs in the browser and nowhere else. The
 * file is read from a local ArrayBuffer and never uploaded. There is no server
 * route that accepts a resume, deliberately — the promise survives only as long
 * as that stays true.
 *
 * Column handling survives the shrink because it is about text QUALITY, not
 * about the parked format report: a sidebar read row-wise interleaves the two
 * columns and yields "EXPERIENCE SKILLS" as one line, which is worse input for
 * the profile step.
 */

export class ResumeParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeParseError";
  }
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function detectFormat(file: File): SourceFormat | null {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") return "pdf";
  if (
    name.endsWith(".docx") ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "docx";
  }
  return null;
}

/* ---------- PDF ---------- */

export interface TextPiece {
  text: string;
  x: number;
  xEnd: number;
  y: number;
}

/** Buckets across the page width, for finding a vertical gutter. */
const COLUMNS = 100;
/** A gutter must be at least this fraction of the page width. */
const MIN_GUTTER = 0.05;
/** Each side of the gutter must hold at least this share of the page's text,
 *  or it is a margin, not a column. */
const MIN_SIDE_SHARE = 0.15;
/** Rows with text on BOTH sides of the gutter. A sidebar runs beside the body
 *  for most of the page; a right-aligned date does it on a handful of lines. */
const MIN_PARALLEL_ROWS = 0.25;
/** Pieces grouped by their vertical position on the page. */
function groupRows(pieces: TextPiece[]): TextPiece[][] {
  const rows = new Map<number, TextPiece[]>();
  for (const piece of pieces) {
    const key = Math.round(piece.y / 4);
    const row = rows.get(key);
    if (row) row.push(piece);
    else rows.set(key, [piece]);
  }
  // Top of the page first — PDF y grows upward.
  return [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, row]) => row);
}

export interface ColumnSplit {
  /** Where the empty vertical band sits, in page units. */
  gutterStart: number;
  gutterEnd: number;
}

/**
 * Finds a true two-column layout — the thing that breaks Workday and Taleo,
 * which read strictly top-to-bottom (PRD §10).
 *
 * The hard part is telling a sidebar from a single column with right-aligned
 * dates, because both leave a gap in the middle of some lines. Two tests
 * together settle it:
 *
 * 1. A vertical band through the middle of the page that NO text crosses. In a
 *    single-column document ordinary sentences run straight through the middle,
 *    so no such band survives.
 * 2. Enough rows carrying text on both sides of that band. A sidebar runs
 *    beside the body down most of the page; "Job Title ......... Mar 2021" does
 *    it on a few header lines only.
 *
 * Returns the gutter when found, so the caller can read each column in turn
 * instead of interleaving them.
 */
export function findColumnSplit(pieces: TextPiece[], pageWidth: number): ColumnSplit | null {
  if (pieces.length < 25) return null;

  const occupied = new Array<boolean>(COLUMNS).fill(false);
  for (const piece of pieces) {
    const from = Math.max(0, Math.floor((piece.x / pageWidth) * COLUMNS));
    const to = Math.min(COLUMNS - 1, Math.ceil((piece.xEnd / pageWidth) * COLUMNS));
    for (let i = from; i <= to; i++) occupied[i] = true;
  }

  // Widest empty band inside the middle of the page.
  const searchFrom = Math.floor(COLUMNS * 0.2);
  const searchTo = Math.ceil(COLUMNS * 0.8);
  let best = { start: -1, length: 0 };
  let runStart = -1;
  for (let i = searchFrom; i <= searchTo; i++) {
    if (!occupied[i]) {
      if (runStart === -1) runStart = i;
      const length = i - runStart + 1;
      if (length > best.length) best = { start: runStart, length };
    } else {
      runStart = -1;
    }
  }
  if (best.length < COLUMNS * MIN_GUTTER) return null;

  const gutterStart = (best.start / COLUMNS) * pageWidth;
  const gutterEnd = ((best.start + best.length) / COLUMNS) * pageWidth;

  const left = pieces.filter((piece) => piece.xEnd <= gutterStart).length;
  const right = pieces.filter((piece) => piece.x >= gutterEnd).length;
  if (left < pieces.length * MIN_SIDE_SHARE || right < pieces.length * MIN_SIDE_SHARE) return null;

  const rows = groupRows(pieces);
  if (rows.length < 8) return null;

  let parallel = 0;
  for (const row of rows) {
    const hasLeft = row.some((piece) => piece.xEnd <= gutterStart);
    const hasRight = row.some((piece) => piece.x >= gutterEnd);
    if (hasLeft && hasRight) parallel += 1;
  }
  return parallel / rows.length >= MIN_PARALLEL_ROWS ? { gutterStart, gutterEnd } : null;
}

/**
 * Reading order for one page.
 *
 * When there are columns, each is read in full before the next — otherwise the
 * left column's headings interleave with the sidebar's and come out as
 * "EXPERIENCE SKILLS", which is precisely the scrambling this tool exists to
 * warn about. Getting the order right here is what makes the rebuilt copy
 * trustworthy rather than merely single-column.
 */
export function readInOrder(pieces: TextPiece[], split: ColumnSplit | null): string[] {
  const render = (group: TextPiece[]): string[] =>
    groupRows(group)
      .map((row) =>
        [...row]
          .sort((a, b) => a.x - b.x)
          .map((piece) => piece.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
      )
      .filter(Boolean);

  if (!split) return render(pieces);

  const left = pieces.filter((piece) => piece.xEnd <= split.gutterStart);
  const right = pieces.filter((piece) => piece.x >= split.gutterEnd);
  const straddling = pieces.filter(
    (piece) => piece.xEnd > split.gutterStart && piece.x < split.gutterEnd,
  );
  return [...render(left), ...render(right), ...render(straddling)];
}

async function parsePdf(buffer: ArrayBuffer): Promise<ParsedResume> {
  const pdfjs = await import("pdfjs-dist");
  // Bundled alongside the app rather than fetched from a CDN — a resume must
  // not depend on a third-party host being reachable, or watching.
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  } catch {
    throw new ResumeParseError(
      "That PDF could not be opened. If it is password-protected, remove the password and try again.",
    );
  }

  const lines: string[] = [];

  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();

    const pieces: TextPiece[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const x = item.transform[4] as number;
      const y = item.transform[5] as number;
      pieces.push({ text: item.str, x, xEnd: x + (item.width ?? 0), y });
    }

    lines.push(...readInOrder(pieces, findColumnSplit(pieces, viewport.width)));
  }

  return {
    text: lines.join("\n"),
    format: "pdf",
    pages: doc.numPages,
    parserWarnings: [],
  };
}

/* ---------- DOCX ---------- */

async function parseDocx(buffer: ArrayBuffer): Promise<ParsedResume> {
  const mammoth = (await import("mammoth/mammoth.browser")).default;

  let raw;
  try {
    raw = await mammoth.extractRawText({ arrayBuffer: buffer });
  } catch {
    throw new ResumeParseError(
      "That Word file could not be read. If it is an older .doc, open it in Word and save as .docx first.",
    );
  }

  const text = raw.value.replace(/\r\n/g, "\n").trim();
  return {
    text,
    format: "docx",
    // Word has no fixed pages until it is rendered; 500 words a page is the
    // usual rule of thumb, and only ever used for display.
    pages: Math.max(1, Math.round(text.split(/\s+/).length / 500)),
    parserWarnings: raw.messages.map((m) => m.message).filter(Boolean).slice(0, 5),
  };
}

/* ---------- entry point ---------- */

export async function parseResume(file: File): Promise<ParsedResume> {
  if (file.size > MAX_FILE_BYTES) {
    throw new ResumeParseError("That file is larger than 10 MB. A resume should be far smaller.");
  }
  const format = detectFormat(file);
  if (!format) {
    throw new ResumeParseError("Upload a PDF or a Word .docx file.");
  }

  const buffer = await file.arrayBuffer();
  const parsed = format === "pdf" ? await parsePdf(buffer) : await parseDocx(buffer);

  if (parsed.text.replace(/\s/g, "").length < 200) {
    throw new ResumeParseError(
      format === "pdf"
        ? "Almost no text came out of that PDF. It is probably a scan or an image — an ATS would read it as blank too. Upload a Word version if you have one."
        : "Almost no text came out of that file. Check it is the right document.",
    );
  }
  return parsed;
}
