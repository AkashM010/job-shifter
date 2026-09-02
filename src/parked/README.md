# Parked

Working code, deliberately not wired up. Excluded from `tsconfig.json` and from
the test run, so it neither builds nor runs — it is frozen, not maintained.

Nothing here is broken. It was removed from the live app because it was solving
a problem that is not the current goal.

## `ats/` — resume structure, format check and clean rebuild

**What it is.** A structured model of a resume — contact block, roles with
dates, individual bullets, sections, and lines the parser could not file — plus
an ATS format report, an editable bullet-by-bullet preview, and a generator that
rebuilds the whole thing as a clean single-column `.docx`.

**Why it is parked.** It serves PRD §10 Part A and the phase 4 tailoring, and
neither is the current goal. Chasing bullet-level accuracy is also what pushed
the tool towards "your resume must be formatted our way", which is wrong for
people who are not developers.

The parser's only job today is producing a profile for the AI, and the AI reads
words. Whether an achievement arrives as one bullet or three fragments makes no
difference to it. So the parser shrank rather than got fixed.

**What is genuinely good here, and worth keeping.** Each of these cost real
debugging against real files:

- **Column detection** (`findColumnSplit`, now living on in `lib/resume/parse.ts`)
  — telling a two-column sidebar from a single column with right-aligned dates.
  The naive test is backwards; see the comments.
- **Bullet-to-role assignment** — a wrapped, unpunctuated line must not become
  the next job's employer, and a lone shouted `SQL` is a skill, not a heading.
- **The labelled preview** — every line visible and movable before anything is
  generated, because a bullet under the wrong job is a resume that misstates
  someone's history.
- **The rebuild round-trip test** — generates the `.docx`, reads it back, and
  asserts no word, date, title or company changed.

## Bringing it back

1. Remove `"src/parked"` from `exclude` in `tsconfig.json`.
2. Re-point the components' imports (`@/lib/resume/*` → `@/parked/ats/*`).
3. Restore the storage helpers it needs — `saveResume`, `updateResume`,
   `clearResume`, and the `resume` / `resumeSignals` entries in the snapshot.
   These were removed from `lib/storage.ts` when the profile replaced them.
4. Render `ResumePanel` alongside `ProfilePanel`.

Expect step 3 to be the only real work. The rest is imports.
