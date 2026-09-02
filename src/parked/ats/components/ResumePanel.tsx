"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import AtsReport from "./AtsReport";
import StructurePreview from "./StructurePreview";
import { checkAts } from "@/lib/resume/ats";
import { buildMaskedProfile } from "@/lib/resume/mask";
import { parseResume, ResumeParseError } from "@/lib/resume/parse";
import { buildCleanDocx, cleanFileName } from "@/lib/resume/rebuild";
import { buildStructure } from "@/lib/resume/structure";
import type { ResumeStructure } from "@/lib/resume/types";
import { clearResume, saveResume, updateResume, useJobStore } from "@/lib/storage";

/**
 * Step one of phase 2: upload, parse, check the format, fix anything misfiled,
 * download a clean copy.
 *
 * NON-NEGOTIABLE (PRD §07): the file is read in this browser and never
 * uploaded. There is no server route that accepts a resume — the promise holds
 * because there is nowhere for the file to go, not because we choose not to
 * send it.
 */
export default function ResumePanel() {
  const { resume, resumeSignals } = useJobStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const findings = useMemo(
    () => (resume && resumeSignals ? checkAts(resumeSignals, resume) : []),
    [resume, resumeSignals],
  );

  const masked = useMemo(() => (resume ? buildMaskedProfile(resume) : null), [resume]);

  const handleFile = useCallback(async (file: File) => {
    setBusy(true);
    setError(null);
    setDownloaded(false);
    try {
      const parsed = await parseResume(file);
      const structure = buildStructure(parsed.text);
      saveResume(structure, parsed.signals);
      setOpen(true);
    } catch (cause) {
      setError(
        cause instanceof ResumeParseError
          ? cause.message
          : "Something went wrong reading that file. Try the other format if you have it.",
      );
    } finally {
      setBusy(false);
    }
  }, []);

  const handleDownload = useCallback(async () => {
    if (!resume) return;
    setBusy(true);
    try {
      const blob = await buildCleanDocx(resume);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = cleanFileName(resume);
      link.click();
      URL.revokeObjectURL(url);
      setDownloaded(true);
    } catch {
      setError("The clean copy could not be generated. Your original is untouched.");
    } finally {
      setBusy(false);
    }
  }, [resume]);

  const onChange = useCallback((next: ResumeStructure) => updateResume(next), []);

  /* ---------- nothing uploaded yet ---------- */
  if (!resume || !resumeSignals) {
    return (
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-base font-semibold">Your resume</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Drop in a PDF or Word file. It is read here in your browser and never uploaded &mdash;
          there is no server that accepts it. We check whether applicant tracking software can
          actually read it, and can rebuild a clean copy if not.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
          >
            {busy ? "Reading..." : "Choose a file"}
          </button>
          <span className="text-xs text-faint">PDF or .docx, up to 10 MB</span>
        </div>

        {error && (
          <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>
        )}
      </section>
    );
  }

  /* ---------- uploaded ---------- */
  const breaks = findings.filter((f) => f.severity === "breaks").length;
  const roles = resume.experience.length;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Your resume</h2>
          <p className="mt-1 text-sm text-muted">
            {resume.contact.name || "Resume"} &middot; {roles} role{roles === 1 ? "" : "s"} &middot;{" "}
            {resumeSignals.format.toUpperCase()}
            {breaks > 0 && (
              <span className="ml-1.5 rounded bg-bad-soft px-1.5 py-0.5 text-xs font-medium text-bad">
                {breaks} parsing problem{breaks === 1 ? "" : "s"}
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="rounded-lg border border-border-strong px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent"
          >
            {open ? "Hide" : "Review & rebuild"}
          </button>
          <button
            type="button"
            onClick={() => {
              clearResume();
              setOpen(false);
            }}
            className="rounded-lg px-3 py-1.5 text-sm text-faint hover:text-bad"
          >
            Remove
          </button>
        </div>
      </div>

      {masked && masked.leaks.length > 0 && (
        <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
          The anonymiser could not fully mask this resume ({masked.leaks.join(", ")}), so it will
          not be sent to the AI. Screening is disabled until this is fixed &mdash; edit the contact
          and company fields below.
        </p>
      )}

      {open && (
        <div className="mt-5 space-y-6 border-t border-border pt-5">
          <AtsReport findings={findings} />

          <div>
            <h3 className="mb-2 text-sm font-semibold">What we read from your file</h3>
            <StructurePreview structure={resume} onChange={onChange} />
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <button
              type="button"
              disabled={busy}
              onClick={handleDownload}
              className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
            >
              {busy ? "Building..." : "Rebuild it clean"}
            </button>
            <span className="text-xs leading-relaxed text-faint">
              Same words, poured into a plain single-column .docx. Only the container changes
              &mdash; dates, titles and company names are copied through untouched.
            </span>
            {downloaded && <span className="text-sm text-good">Downloaded.</span>}
          </div>

          {masked && masked.leaks.length === 0 && (
            <details className="rounded-lg border border-border bg-surface-2 p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Exactly what the AI will be sent about you
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                This is the whole of it. Your name, contact details and every employer name are
                removed here on your device before anything is sent, and your actual resume never
                changes.
              </p>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded bg-surface p-3 text-xs leading-relaxed text-muted">
                {masked.text}
              </pre>
            </details>
          )}

          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
        </div>
      )}
    </section>
  );
}
