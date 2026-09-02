"use client";

import { useState } from "react";

/**
 * A list of short values as removable chips plus one input.
 *
 * Job titles and skills are lists, and a comma-separated text box makes people
 * guess at the format. Chips make what the tool holds unambiguous, and removing
 * a wrong AI suggestion is one click rather than careful text surgery.
 */
export default function ListField({
  label,
  hint,
  values,
  placeholder,
  onChange,
}: {
  label: string;
  hint?: string;
  values: string[];
  placeholder: string;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function add() {
    // Pasting "QA Engineer, Software Tester" should add two, not one.
    const additions = draft
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .filter((value) => !values.some((existing) => existing.toLowerCase() === value.toLowerCase()));
    if (additions.length > 0) onChange([...values, ...additions]);
    setDraft("");
  }

  return (
    <div>
      <label className="label" htmlFor={`add-${label}`}>
        {label}
      </label>
      {values.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {values.map((value, index) => (
            <li
              key={`${value}-${index}`}
              className="flex items-center gap-1.5 rounded-full border border-border-strong bg-surface-2 py-1 pl-3 pr-1.5 text-sm"
            >
              {value}
              <button
                type="button"
                onClick={() => onChange(values.filter((_, i) => i !== index))}
                className="rounded-full px-1 text-faint hover:text-bad"
                aria-label={`Remove ${value}`}
              >
                &times;
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          id={`add-${label}`}
          className="field flex-1"
          value={draft}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          className="shrink-0 rounded-lg border border-border-strong px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-40"
        >
          Add
        </button>
      </div>
      {hint && <p className="mt-1.5 text-xs text-faint">{hint}</p>}
    </div>
  );
}
