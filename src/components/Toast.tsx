"use client";

/**
 * What just happened, and how to take it back.
 *
 * Hiding a job made the card vanish with no acknowledgement at all — the one
 * action in the app that removes something from view said nothing about having
 * done it, and nothing about it applying to every future search. Silence after
 * a destructive-feeling press is what makes people wonder whether they pressed
 * the right thing.
 *
 * The Undo matters more than the message. It is why hiding can stay one press
 * rather than a confirm dialog: the cost of a mistake is one more click, not a
 * lost posting.
 */
export default function Toast({
  text,
  actionLabel,
  onAction,
  onDismiss,
}: {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      // Announced to screen readers, because the visual change it describes
      // happens somewhere else on the page.
      role="status"
      aria-live="polite"
      className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-border-strong bg-surface px-4 py-3 shadow-lg print:hidden"
    >
      <p className="text-sm leading-relaxed text-text">{text}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="btn shrink-0 border-accent text-accent hover:bg-accent-soft"
        >
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 rounded-lg px-2 py-1 text-sm text-faint transition-colors hover:text-text"
      >
        &times;
      </button>
    </div>
  );
}
