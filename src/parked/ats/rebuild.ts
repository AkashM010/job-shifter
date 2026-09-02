"use client";

import type { ResumeStructure } from "./types";

/**
 * Generates a clean single-column .docx from the structure (PRD §10 Part A).
 *
 * Same words, new container. Nothing is rewritten — dates, titles and company
 * names are copied through verbatim, because the tool has no code path that
 * edits them. What changes is only the shape: one column, no tables, no images,
 * contact details in the body rather than a header, and conventional section
 * names a parser will recognise.
 *
 * Building from structure rather than editing the original is what makes every
 * output parser-safe by construction instead of one file at a time.
 */

export async function buildCleanDocx(structure: ResumeStructure): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await import("docx");

  const children: InstanceType<typeof Paragraph>[] = [];

  /* --- contact, in the body where a parser will find it --- */
  if (structure.contact.name) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.LEFT,
        children: [new TextRun({ text: structure.contact.name, bold: true, size: 32 })],
      }),
    );
  }

  const contactBits = [
    structure.contact.email,
    structure.contact.phone,
    structure.contact.location,
    ...structure.contact.links,
  ].filter(Boolean);
  if (contactBits.length > 0) {
    children.push(new Paragraph({ children: [new TextRun({ text: contactBits.join(" | ") })] }));
  }

  const heading = (text: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 280, after: 120 },
      children: [new TextRun({ text: text.toUpperCase(), bold: true, size: 24 })],
    });

  if (structure.summary) {
    children.push(heading("Summary"));
    children.push(new Paragraph({ children: [new TextRun({ text: structure.summary })] }));
  }

  if (structure.experience.length > 0) {
    children.push(heading("Experience"));
    for (const entry of structure.experience) {
      const line = [entry.title, entry.company].filter(Boolean).join(" — ");
      children.push(
        new Paragraph({
          spacing: { before: 160 },
          children: [new TextRun({ text: line || "Role", bold: true })],
        }),
      );
      if (entry.dates) {
        children.push(
          new Paragraph({ children: [new TextRun({ text: entry.dates, italics: true })] }),
        );
      }
      for (const bullet of entry.bullets) {
        children.push(new Paragraph({ text: bullet, bullet: { level: 0 } }));
      }
    }
  }

  for (const section of structure.sections) {
    children.push(heading(section.heading));
    for (const line of section.lines) {
      children.push(new Paragraph({ children: [new TextRun({ text: line })] }));
    }
  }

  // Anything the parser could not file still ships, under a plain heading. A
  // line the user forgot to place is theirs to keep, not ours to delete.
  if (structure.unplaced.length > 0) {
    children.push(heading("Additional"));
    for (const line of structure.unplaced) {
      children.push(new Paragraph({ children: [new TextRun({ text: line })] }));
    }
  }

  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22 } },
      },
    },
    sections: [
      {
        // One column, ordinary margins. No headers, no footers — that is the
        // whole point.
        properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function cleanFileName(structure: ResumeStructure): string {
  const base = structure.contact.name.trim() || "resume";
  return `${base.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")}-ats.docx`;
}
