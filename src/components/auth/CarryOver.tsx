"use client";

import { useState } from "react";

/**
 * The one-time offer to carry browser data into a new account.
 *
 * Phases 1 and 2 kept everything in this browser. Signing in for the first time
 * finds an empty account and a full browser, and the wrong move is to quietly
 * overwrite either one: pushing without asking would upload a profile somebody
 * may have meant to leave behind, and pulling without asking would wipe weeks
 * of saved jobs with a blank account.
 *
 * So it asks, once, and says what each button does in the units that matter.
 *
 * WHY "START FRESH" REALLY CLEARS. An earlier version said it left everything
 * in the browser and only declined to copy it. That was a lie the code could
 * not keep: sync sends the whole snapshot, so the very next change would have
 * uploaded exactly the data the user had just said not to upload. A button that
 * quietly does the opposite of its label is worse than no button, so the
 * behaviour was made to match the words rather than the other way round.
 */
export default function CarryOver({
  counts,
  busy,
  onCarryOver,
  onDiscard,
}: {
  counts: { profile: boolean; saved: number; applied: number; hidden: number; seen: number };
  busy: boolean;
  onCarryOver: () => void;
  onDiscard: () => void;
}) {
  // Deleting is irreversible, so it takes two presses rather than one.
  const [confirmed, setConfirmed] = useState(false);

  const parts = [
    counts.profile ? "your profile" : null,
    counts.saved > 0 ? `${counts.saved} saved` : null,
    counts.applied > 0 ? `${counts.applied} applied` : null,
    counts.hidden > 0 ? `${counts.hidden} hidden` : null,
    counts.seen > 0 ? `${counts.seen} already seen` : null,
  ].filter(Boolean);

  return (
    <section className="rounded-xl border border-accent bg-accent-soft/40 p-5">
      <h2 className="text-base font-semibold">Carry your work over?</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">
        This browser has {parts.join(", ")} from before you had an account, and the account is
        empty. Move it up and it follows you to any device you sign in on.
      </p>
      <p className="mt-2 text-sm leading-relaxed text-faint">
        Your name and contact details are not part of this and stay on this device, as does your
        Google AI key. The resume text — the part with your contact block already removed — is
        saved to your account, so a second device does not need the file again.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onCarryOver}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
        >
          {busy ? "Moving..." : "Carry it over"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirmed) onDiscard();
            else setConfirmed(true);
          }}
          className={
            confirmed
              ? "btn btn-lg border-bad bg-bad-soft text-bad"
              : "btn btn-lg hover:border-bad hover:text-bad"
          }
        >
          {confirmed ? "Yes, delete it — I'm sure" : "Start fresh"}
        </button>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-faint">
        {confirmed ? (
          <strong className="text-bad">
            This deletes the profile and job lists in this browser so your account starts empty.
            It cannot be undone. Your Google AI key is not touched.
          </strong>
        ) : (
          <>
            <strong className="text-muted">Start fresh</strong> deletes this browser&rsquo;s
            profile, saved jobs, applied jobs and history so the account begins empty. It has to
            actually delete them &mdash; leaving them here would mean uploading them on your next
            change anyway. Your Google AI key stays. It will ask once more first.
          </>
        )}
      </p>
    </section>
  );
}
