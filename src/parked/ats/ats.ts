import type { AtsFinding, DocumentSignals, ResumeStructure } from "./types";

/**
 * The one-time format check of PRD §10 Part A.
 *
 * Pure code, no AI, no cost, runs in under a second. It answers one question:
 * can the software read your file into the right fields at all? Fail that and
 * keywords never get a chance, because your words never reach the database.
 *
 * The evidence for bothering, from §10: single-column .docx gave up 97.4% of
 * its content in parser testing, while a two-column PDF of the same resume gave
 * up 71.2%. A quarter of the document vanishing silently.
 *
 * Where a format makes a check impossible, this reports "unknown" rather than
 * "fine". Claiming a clean bill of health we cannot support would be the same
 * mistake as the degree filter reading silence as absence.
 */

/** Headings an ATS is built to recognise. */
const STANDARD_HEADINGS = new Set([
  "Experience",
  "Education",
  "Skills",
  "Projects",
  "Certifications",
  "Summary",
  "Achievements",
  "Languages",
  "Publications",
  "References",
  "Interests",
]);

const CONTACT_IN_TEXT = /[\w.+-]+@[\w-]+\.[\w.-]+|\+?\d[\d\s().-]{7,}\d/;

/**
 * Turns the reader's own complaints into something worth reading.
 *
 * mammoth reports every element it could not map, and a normal Word resume
 * produces a fistful of them — five identical `v:path` lines from one drawing,
 * plus a grumble about the built-in "Title" style. Listing those verbatim buried
 * the finding that mattered under repeated noise nobody can act on.
 *
 * So: styles are dropped entirely (harmless), drawing warnings are collapsed
 * into the one thing they actually mean for a job seeker, and anything left is
 * deduplicated with a count.
 */
function readWarnings(warnings: string[]): AtsFinding[] {
  /** A style mammoth cannot map changes nothing about what a parser reads. */
  const HARMLESS = /unrecognised (paragraph|character|table|numbering) style/i;
  /** VML and DrawingML: the file contains a shape, a logo or an icon. */
  const DRAWING = /\bv:\w+|w:drawing|w:pict|imagedata|shapetype/i;

  const findings: AtsFinding[] = [];
  const rest = new Map<string, number>();
  let drawings = 0;

  for (const warning of warnings) {
    if (HARMLESS.test(warning)) continue;
    if (DRAWING.test(warning)) {
      drawings += 1;
      continue;
    }
    rest.set(warning, (rest.get(warning) ?? 0) + 1);
  }

  if (drawings > 0) {
    findings.push({
      id: "warn-drawings",
      severity: "risky",
      title: "The file contains drawings or shapes",
      detail:
        "Word shapes, icons, logos and skill bars are pictures as far as a parser is concerned. Any words inside them are read as nothing at all. If a skill or a job title only appears inside a graphic, it is not being counted — rebuilding drops the graphics and keeps the text.",
    });
  }

  // Ids include the index because two different warnings can share a prefix —
  // React needs them unique, and duplicates were silently dropping findings.
  let index = 0;
  for (const [warning, count] of rest) {
    findings.push({
      id: `warn-${index++}`,
      severity: "risky",
      title:
        count > 1
          ? `The reader raised the same warning ${count} times`
          : "The reader raised a warning about this file",
      detail: warning,
    });
  }
  return findings.slice(0, 4);
}

export function checkAts(signals: DocumentSignals, structure: ResumeStructure): AtsFinding[] {
  const findings: AtsFinding[] = [];

  /* --- columns --- */
  if (signals.multiColumn === true) {
    findings.push({
      id: "columns",
      severity: "breaks",
      title: "Laid out in two columns",
      detail:
        "Workday and Taleo read strictly top-to-bottom, so a sidebar gets interleaved with the main column and your history comes out scrambled. Greenhouse and Lever usually cope, but it is not worth the gamble. Rebuilding fixes this.",
    });
  } else if (signals.multiColumn === false) {
    findings.push({
      id: "columns",
      severity: "fine",
      title: "Single column",
      detail: "Text runs in one column, which is what every parser expects.",
    });
  } else {
    findings.push({
      id: "columns",
      severity: "unknown",
      title: "Column layout could not be checked",
      detail:
        "Word stores columns as section settings that this reader flattens, so we cannot tell from the file. If your resume has a sidebar, rebuild it — the rebuilt copy is always single-column.",
    });
  }

  /* --- tables --- */
  if (signals.hasTables === true) {
    findings.push({
      id: "tables",
      severity: "breaks",
      title: "Uses tables for layout",
      detail:
        "Parsers read tables cell by cell, so a two-cell row holding a job title and its dates can arrive as two unrelated fragments. Nested tables are worse. Rebuilding removes them.",
    });
  } else if (signals.hasTables === false) {
    findings.push({
      id: "tables",
      severity: "fine",
      title: "No layout tables",
      detail: "Nothing is arranged inside a table.",
    });
  }

  /* --- contact details in the margins --- */
  if (signals.textInMargins && CONTACT_IN_TEXT.test(signals.marginText)) {
    findings.push({
      id: "margins",
      severity: "breaks",
      title: "Contact details sit in the page header or footer",
      detail:
        "Many parsers discard the header and footer region wholesale. Your email and phone number would go with it, and a resume the recruiter cannot reply to is worse than no resume. Rebuilding moves them into the body.",
    });
  } else if (signals.textInMargins) {
    findings.push({
      id: "margins",
      severity: "risky",
      title: "Some text sits in the page margins",
      detail:
        "Text in the header or footer area is frequently dropped. Nothing that looks like contact detail is up there, so this is a smaller risk — but whatever is there may not survive.",
    });
  }

  /* --- images --- */
  if (signals.imageCount && signals.imageCount > 0) {
    findings.push({
      id: "images",
      severity: "risky",
      title: `${signals.imageCount} image${signals.imageCount === 1 ? "" : "s"} in the document`,
      detail:
        "Text inside an image, icon, logo or skill bar is invisible to a parser — it reads nothing at all there. If any of your skills are shown as bars or graphics rather than words, they are not being counted.",
    });
  }

  /* --- section names --- */
  const odd = structure.sections
    .map((section) => section.heading)
    .filter((heading) => !STANDARD_HEADINGS.has(heading));
  if (odd.length > 0) {
    findings.push({
      id: "headings",
      severity: "risky",
      title: `Non-standard section name${odd.length === 1 ? "" : "s"}: ${odd.join(", ")}`,
      detail:
        'A parser looks for the names it knows — Experience, Education, Skills. "My Journey" is invisible to it, so everything underneath lands nowhere. Rename to the conventional heading; the words below can stay exactly as they are.',
    });
  }

  /* --- the file format itself --- */
  if (signals.format === "pdf") {
    findings.push({
      id: "format",
      severity: "risky",
      title: "PDF rather than Word",
      detail:
        "In parser testing a single-column .docx gave up 97.4% of its content, against 71.2% for a two-column PDF of the same resume. Where an application accepts either, .docx is the safer file. Rebuilding produces one.",
    });
  } else {
    findings.push({
      id: "format",
      severity: "fine",
      title: "Word .docx",
      detail: "The format parsers read most reliably.",
    });
  }

  /* --- can a recruiter actually reply? --- */
  if (!structure.contact.email) {
    findings.push({
      id: "email",
      severity: "breaks",
      title: "No email address found",
      detail:
        "We could not find an email address in the text. If a parser cannot find one either, the application may be filed with no way to contact you. Add it in the preview below.",
    });
  }

  /* --- did anything fail to find a home? --- */
  if (structure.unplaced.length > 0) {
    findings.push({
      id: "unplaced",
      severity: "risky",
      title: `${structure.unplaced.length} line${structure.unplaced.length === 1 ? "" : "s"} could not be filed`,
      detail:
        "These are shown at the bottom of the preview. Nothing has been thrown away, but a parser reading this document may be as confused as we were. Move them into a job, or delete them.",
    });
  }

  findings.push(...readWarnings(signals.parserWarnings));

  const order: Record<AtsFinding["severity"], number> = { breaks: 0, risky: 1, unknown: 2, fine: 3 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** One line for the top of the report. */
export function summariseAts(findings: AtsFinding[]): {
  headline: string;
  worst: AtsFinding["severity"];
} {
  const breaks = findings.filter((f) => f.severity === "breaks").length;
  const risky = findings.filter((f) => f.severity === "risky").length;

  if (breaks > 0) {
    return {
      worst: "breaks",
      headline: `${breaks} thing${breaks === 1 ? "" : "s"} here will scramble your resume in an applicant tracking system.`,
    };
  }
  if (risky > 0) {
    return {
      worst: "risky",
      headline: `Nothing is broken, but ${risky} thing${risky === 1 ? " is" : "s are"} worth tidying.`,
    };
  }
  return { worst: "fine", headline: "This file should parse cleanly." };
}
