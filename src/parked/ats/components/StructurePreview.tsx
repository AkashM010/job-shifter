"use client";

import type { ResumeStructure } from "@/lib/resume/types";

/**
 * The labelled preview of PRD §10 — the answer to the one real risk the format
 * check carries: "rebuilding a badly-built original can file a bullet under the
 * wrong job. Show a labelled preview and let the user move a stray line before
 * downloading. This is the difference between a helpful tool and a resume that
 * quietly lies about dates."
 *
 * So every line the parser found is visible here, under the heading it was
 * filed against, and every bullet can be moved to another role or removed.
 * Nothing is generated until the user has looked at this.
 */

const UNPLACED = "__unplaced__";

interface Props {
  structure: ResumeStructure;
  onChange: (next: ResumeStructure) => void;
}

export default function StructurePreview({ structure, onChange }: Props) {
  const setContact = (field: keyof ResumeStructure["contact"], value: string) =>
    onChange({ ...structure, contact: { ...structure.contact, [field]: value } });

  const setEntry = (id: string, field: "title" | "company" | "dates", value: string) =>
    onChange({
      ...structure,
      experience: structure.experience.map((entry) =>
        entry.id === id ? { ...entry, [field]: value } : entry,
      ),
    });

  const setBullet = (entryId: string, index: number, value: string) =>
    onChange({
      ...structure,
      experience: structure.experience.map((entry) =>
        entry.id === entryId
          ? { ...entry, bullets: entry.bullets.map((b, i) => (i === index ? value : b)) }
          : entry,
      ),
    });

  /** Moves one line between roles, or in and out of the unfiled list. */
  function moveLine(from: string, index: number, to: string) {
    if (from === to) return;

    let text = "";
    const experience = structure.experience.map((entry) => {
      if (entry.id !== from) return entry;
      text = entry.bullets[index];
      return { ...entry, bullets: entry.bullets.filter((_, i) => i !== index) };
    });
    let unplaced = [...structure.unplaced];
    if (from === UNPLACED) {
      text = unplaced[index];
      unplaced = unplaced.filter((_, i) => i !== index);
    }
    if (!text) return;

    if (to === UNPLACED) unplaced = [...unplaced, text];

    onChange({
      ...structure,
      unplaced,
      experience: experience.map((entry) =>
        entry.id === to ? { ...entry, bullets: [...entry.bullets, text] } : entry,
      ),
    });
  }

  function removeLine(from: string, index: number) {
    if (from === UNPLACED) {
      onChange({ ...structure, unplaced: structure.unplaced.filter((_, i) => i !== index) });
      return;
    }
    onChange({
      ...structure,
      experience: structure.experience.map((entry) =>
        entry.id === from
          ? { ...entry, bullets: entry.bullets.filter((_, i) => i !== index) }
          : entry,
      ),
    });
  }

  const destinations = [
    ...structure.experience.map((entry) => ({
      value: entry.id,
      label: entry.title || entry.company || "Untitled role",
    })),
    { value: UNPLACED, label: "Not filed" },
  ];

  const LineRow = ({ from, index, text }: { from: string; index: number; text: string }) => (
    <li className="flex items-start gap-2">
      <span className="mt-2 text-faint">&bull;</span>
      <textarea
        className="field min-h-[2.4rem] flex-1 resize-y py-1.5 text-sm"
        rows={Math.min(4, Math.ceil(text.length / 90))}
        value={text}
        onChange={(e) =>
          from === UNPLACED
            ? onChange({
                ...structure,
                unplaced: structure.unplaced.map((l, i) => (i === index ? e.target.value : l)),
              })
            : setBullet(from, index, e.target.value)
        }
        aria-label="Bullet text"
      />
      <select
        className="field mt-0.5 w-32 shrink-0 py-1.5 text-xs"
        value={from}
        onChange={(e) => moveLine(from, index, e.target.value)}
        aria-label="Move this line to"
      >
        {destinations.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label.slice(0, 28)}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => removeLine(from, index)}
        className="mt-1.5 shrink-0 px-1 text-sm text-faint hover:text-bad"
        aria-label="Remove this line"
        title="Remove this line"
      >
        &times;
      </button>
    </li>
  );

  return (
    <div className="space-y-5">
      <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs leading-relaxed text-muted">
        This is everything the reader found, filed where it thinks it belongs. Check it before
        downloading &mdash; a bullet under the wrong job becomes a resume that misstates your
        history. Edit any text, use the dropdown to move a line to another role, and the{" "}
        <span className="font-mono">&times;</span> to drop it.
      </p>

      <section>
        <h4 className="label">Contact</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["name", "email", "phone", "location"] as const).map((field) => (
            <input
              key={field}
              className="field"
              value={structure.contact[field]}
              placeholder={field}
              aria-label={field}
              onChange={(e) => setContact(field, e.target.value)}
            />
          ))}
        </div>
        {structure.contact.links.length > 0 && (
          <p className="mt-1.5 text-xs text-faint">
            Links kept: {structure.contact.links.join(", ")}
          </p>
        )}
      </section>

      {structure.summary && (
        <section>
          <h4 className="label">Summary</h4>
          <textarea
            className="field min-h-20 resize-y text-sm"
            value={structure.summary}
            aria-label="Summary"
            onChange={(e) => onChange({ ...structure, summary: e.target.value })}
          />
        </section>
      )}

      <section>
        <h4 className="label">Experience</h4>
        {structure.experience.length === 0 ? (
          <p className="text-sm text-muted">
            No roles were recognised. Anything the reader found is in the unfiled list below &mdash;
            nothing was thrown away.
          </p>
        ) : (
          <div className="space-y-4">
            {structure.experience.map((entry) => (
              <div key={entry.id} className="rounded-lg border border-border p-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    className="field"
                    value={entry.title}
                    placeholder="Job title"
                    aria-label="Job title"
                    onChange={(e) => setEntry(entry.id, "title", e.target.value)}
                  />
                  <input
                    className="field"
                    value={entry.company}
                    placeholder="Company"
                    aria-label="Company"
                    onChange={(e) => setEntry(entry.id, "company", e.target.value)}
                  />
                  <input
                    className="field"
                    value={entry.dates}
                    placeholder="Dates"
                    aria-label="Dates"
                    onChange={(e) => setEntry(entry.id, "dates", e.target.value)}
                  />
                </div>
                {entry.bullets.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5">
                    {entry.bullets.map((bullet, index) => (
                      <LineRow key={`${entry.id}-${index}`} from={entry.id} index={index} text={bullet} />
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {structure.sections.length > 0 && (
        <section>
          <h4 className="label">Other sections</h4>
          <div className="space-y-2">
            {structure.sections.map((section) => (
              <div key={section.id} className="rounded-lg border border-border p-3">
                <p className="text-sm font-medium">{section.heading}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {section.lines.join(" · ")}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {structure.unplaced.length > 0 && (
        <section>
          <h4 className="label">Not filed &mdash; move these somewhere</h4>
          <p className="mb-2 text-xs text-muted">
            The reader could not tell where these belong. They will be included under
            &ldquo;Additional&rdquo; unless you move or remove them &mdash; nothing is dropped
            silently.
          </p>
          <ul className="space-y-1.5">
            {structure.unplaced.map((line, index) => (
              <LineRow key={`unplaced-${index}`} from={UNPLACED} index={index} text={line} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
