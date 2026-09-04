"use client";

import { useCallback, useRef, useState } from "react";
import ListField from "./ListField";
import { stripContact } from "@/lib/profile/contact";
import { extractProfile } from "@/lib/profile/extract";
import { buildMaskedProfile, isUsable } from "@/lib/profile/masked";
import {
  EMPTY_PROFILE,
  REMOTE_LABELS,
  type Contact,
  type Profile,
  type RemotePreference,
  type StoredProfile,
} from "@/lib/profile/types";
import { GeminiError } from "@/lib/gemini/client";
import { parseResume, ResumeParseError } from "@/lib/resume/parse";
import { clearProfile, recordGeminiRequests, saveProfile, useJobStore } from "@/lib/storage";

/**
 * The whole profile screen: upload a resume, let the AI propose who you are,
 * correct anything wrong, and you are ready to search.
 *
 * NON-NEGOTIABLE (PRD §07): the file is read here in the browser and never
 * uploaded. The name, email, phone and links are stripped before the one AI
 * request, kept in this browser, and re-checked before anything else is sent.
 *
 * Uploading must never be a dead end. If there is no key, or the call fails,
 * the same fields appear empty and the user types their own.
 */

const EMPTY_CONTACT: Contact = { name: "", email: "", phone: "", location: "", links: [] };
const REMOTE_OPTIONS: RemotePreference[] = ["unstated", "remote", "hybrid", "onsite"];

export default function ProfilePanel({ accountsOn = false }: { accountsOn?: boolean }) {
  const { profile, geminiKey, geminiModel } = useJobStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const save = useCallback((next: StoredProfile) => saveProfile(next), []);

  const startManually = useCallback(() => {
    save({ ...EMPTY_PROFILE, source: "manual", contact: EMPTY_CONTACT, maskedResumeText: "" });
    setOpen(true);
    setError(null);
  }, [save]);

  const handleFile = useCallback(
    async (file: File) => {
      setBusy(true);
      setError(null);
      try {
        const parsed = await parseResume(file);
        const { contact, body } = stripContact(parsed.text);

        if (!geminiKey) {
          // No key is not a dead end: keep what we read for the user's own use
          // and let them fill the rest in.
          save({ ...EMPTY_PROFILE, source: "manual", contact, maskedResumeText: "" });
          setOpen(true);
          setError(
            "Your resume was read, but there's no Google AI key connected yet — so we couldn't work out your job titles automatically. Connect a key below and upload again, or just fill these in yourself.",
          );
          return;
        }

        const outcome = await extractProfile({
          body,
          apiKey: geminiKey,
          preferredModel: geminiModel || undefined,
        });
        recordGeminiRequests(1);
        save({ ...outcome.profile, source: "ai", contact, maskedResumeText: body });
        setOpen(true);
      } catch (cause) {
        if (cause instanceof ResumeParseError) {
          setError(cause.message);
          return;
        }
        // The read succeeded; only the AI step failed. Fall through to manual
        // rather than throwing away a working upload.
        const message =
          cause instanceof GeminiError
            ? `${cause.message} You can fill these in yourself instead.`
            : "Something went wrong working out your profile. You can fill these in yourself instead.";
        save({ ...EMPTY_PROFILE, source: "manual", contact: EMPTY_CONTACT, maskedResumeText: "" });
        setOpen(true);
        setError(message);
      } finally {
        setBusy(false);
      }
    },
    [geminiKey, geminiModel, save],
  );

  /* ---------- nothing yet ---------- */
  if (!profile) {
    return (
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-base font-semibold">Your profile</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Drop in your resume and we&rsquo;ll work out which job titles suit you, then search for
          them. The file is read here on your device and never uploaded &mdash; your name, email
          and phone number are removed before anything is sent.
        </p>
        {accountsOn && (
          <p className="mt-2 text-sm leading-relaxed text-muted">
            <strong className="text-text">What is saved to your account:</strong> the resume text
            with your contact block already removed, so a second device does not need the file
            again and per-job tailoring has something to work from later.{" "}
            <strong className="text-text">What is not:</strong> your name, email, phone and
            address, which stay on this device and are never sent to our server.
          </p>
        )}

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
            {busy ? "Reading your resume..." : "Upload a resume"}
          </button>
          <span className="text-xs text-faint">PDF or .docx, up to 10 MB</span>
          {busy && (
            <span className="text-xs leading-relaxed text-muted">
              Reading the file here, then one AI request to propose your job titles. That request
              can take up to a minute &mdash; your whole resume is a far larger question than a
              job advert, so it is slower than the per-job scoring you have seen.
            </span>
          )}
          <button
            type="button"
            onClick={startManually}
            className="btn btn-lg hover:border-accent hover:text-accent"
          >
            Or type it in yourself
          </button>
        </div>

        {error && <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
      </section>
    );
  }

  /* ---------- have a profile ---------- */
  const masked = buildMaskedProfile(profile, profile.contact);
  const set = <K extends keyof Profile>(key: K, value: Profile[K]) =>
    save({ ...profile, [key]: value });

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Your profile</h2>
          <p className="mt-1 text-sm text-muted">
            {profile.jobTitles.length > 0
              ? `${profile.jobTitles.length} job title${profile.jobTitles.length === 1 ? "" : "s"} to search for`
              : "No job titles yet"}
            {profile.seniority && ` · ${profile.seniority}`}
            {profile.yearsExperience > 0 && ` · ${profile.yearsExperience} years`}
            {profile.source === "ai" && (
              <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent">
                Suggested by AI &mdash; edit anything
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="btn hover:border-accent hover:text-accent"
          >
            {open ? "Hide" : "Edit"}
          </button>
          <button
            type="button"
            onClick={() => {
              clearProfile();
              setOpen(false);
              setError(null);
            }}
            className="rounded-lg px-3 py-1.5 text-sm text-faint hover:text-bad"
          >
            Remove
          </button>
        </div>
      </div>

      {error && <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{error}</p>}

      {masked.leaks.length > 0 && (
        <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
          Something identifying is in these fields ({masked.leaks.join(", ")}). Nothing will be
          sent to the AI until it is removed &mdash; edit the summary or skills below.
        </p>
      )}

      {open && (
        <div className="mt-5 space-y-5 border-t border-border pt-5">
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs leading-relaxed text-muted">
            Correct anything that is wrong. These fields are what your job search uses &mdash; the
            titles decide what is searched for, and the rest decides how each posting is scored
            against you.
          </p>

          <ListField
            label="Job titles to search for"
            hint="One click on any of these fills the search box."
            values={profile.jobTitles}
            placeholder="QA Engineer"
            onChange={(values) => set("jobTitles", values)}
          />

          <div>
            <label className="label" htmlFor="summary">
              About you
            </label>
            <textarea
              id="summary"
              className="field min-h-24 resize-y text-sm"
              value={profile.summary}
              placeholder="What you do, and what you are good at."
              onChange={(e) => set("summary", e.target.value)}
            />
          </div>

          <ListField
            label="Skills"
            values={profile.skills}
            placeholder="Playwright"
            onChange={(values) => set("skills", values)}
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="years">
                Years of experience
              </label>
              <input
                id="years"
                className="field"
                inputMode="numeric"
                value={profile.yearsExperience || ""}
                placeholder="0"
                onChange={(e) =>
                  set("yearsExperience", Math.min(60, Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0)))
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="seniority">
                Seniority
              </label>
              <input
                id="seniority"
                className="field"
                value={profile.seniority}
                placeholder="Mid-level"
                onChange={(e) => set("seniority", e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="remote">
                Work preference
              </label>
              <select
                id="remote"
                className="field"
                value={profile.remotePreference}
                onChange={(e) => set("remotePreference", e.target.value as RemotePreference)}
              >
                {REMOTE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {REMOTE_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <ListField
            label="Where you want to work"
            values={profile.locations}
            placeholder="Mumbai"
            onChange={(values) => set("locations", values)}
          />

          {profile.contact.name || profile.contact.email ? (
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-faint">
                Kept in this browser, never sent
              </h4>
              <p className="mt-1.5 text-sm text-muted">
                {[profile.contact.name, profile.contact.email, profile.contact.phone]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="mt-1 text-xs text-faint">
                Read from your resume and removed before anything was sent to the AI. It stays on
                this device so you have it to hand; nothing uses it, and it does not follow your
                account to another device.
              </p>
            </div>
          ) : null}

          <details className="rounded-lg border border-border bg-surface-2 p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Exactly what the AI is sent about you
            </summary>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Two requests, and only two. Both are shown in full below &mdash; not described,
              shown.
            </p>
            {accountsOn && (
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                The first of them is also what is stored on your account, so your profile works on
                a second device. Your contact block is not part of it and never leaves this one.
              </p>
            )}

            <h5 className="mt-3 text-xs font-semibold uppercase tracking-wide text-faint">
              1 &middot; Once, when you uploaded
            </h5>
            {profile.maskedResumeText ? (
              <>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Your resume text, with the name, email, phone and links replaced by
                  placeholders on this device first. This is the larger of the two, so it is the
                  one worth reading &mdash; look for the{" "}
                  <span className="font-mono">[name]</span>,{" "}
                  <span className="font-mono">[email]</span> and{" "}
                  <span className="font-mono">[phone]</span> markers where your details used to
                  be.
                </p>
                <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-surface p-3 text-xs leading-relaxed text-muted">
                  {profile.maskedResumeText}
                </pre>
              </>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Nothing. {profile.source === "manual" ? "You typed this profile in yourself, so no resume text was ever sent." : "No resume text was sent."}
              </p>
            )}

            <h5 className="mt-4 text-xs font-semibold uppercase tracking-wide text-faint">
              2 &middot; Again with every job it scores
            </h5>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              The fields above, and the job posting &mdash; nothing else. This is built from what
              you can see and edit, so it holds no surprises.
            </p>
            <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap rounded bg-surface p-3 text-xs leading-relaxed text-muted">
              {masked.text || "(nothing yet — fill in a summary or some skills)"}
            </pre>

            <p className="mt-3 text-xs leading-relaxed text-faint">
              Your name, email, phone number and links appear in neither, and are checked for
              again before each send. What the AI wrote back &mdash; the profile above &mdash; is
              its summary of the first request, which is why the two read similarly.
            </p>

            {!isUsable(profile) && (
              <p className="mt-2 text-xs text-warn">
                There is not enough here to score jobs against. Add a summary or a few skills.
              </p>
            )}
          </details>
        </div>
      )}
    </section>
  );
}
