"use client";

import { useEffect, useState } from "react";

/**
 * Jump to the top or the bottom of a long page.
 *
 * A five-title search is two hundred postings across eight pages, and the
 * controls that move between those pages sit at both ends of the list. Reaching
 * one of them meant a long scroll past cards already read.
 *
 * It appears only when there is enough page to be worth jumping, and each
 * direction disappears once you are already there — a control that does nothing
 * is worse than no control, because pressing it teaches you to distrust the
 * rest.
 */

/** Below this much scrollable page, jumping saves nobody anything. */
const WORTH_IT = 1_200;
/** Close enough to an end to call it that. */
const EDGE = 80;

export default function ScrollNav() {
  const [canUp, setCanUp] = useState(false);
  const [canDown, setCanDown] = useState(false);

  useEffect(() => {
    const measure = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - window.innerHeight;
      if (scrollable < WORTH_IT) {
        setCanUp(false);
        setCanDown(false);
        return;
      }
      setCanUp(window.scrollY > EDGE);
      setCanDown(window.scrollY < scrollable - EDGE);
    };

    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    // The page grows and shrinks under the user — results arrive, a card is
    // expanded, the rejected pile is opened. Scroll events alone would leave
    // the buttons stale until the next scroll.
    const observer = new ResizeObserver(measure);
    observer.observe(document.documentElement);

    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);

  if (!canUp && !canDown) return null;

  const button =
    "flex h-9 w-9 items-center justify-center rounded-lg border border-rule-strong bg-sheet text-ink-2 shadow-sm transition-colors hover:text-ink";

  return (
    <div
      /*
       * Bottom-right, and on a wide screen pulled in toward the text rather
       * than pinned to the glass. The audit read this as floating mid-page at
       * the extreme edge; it was already bottom-anchored, but on a 1440px
       * display it sat a long mouse-journey away from the 48rem column
       * everything else lives in. `right-[max(1.25rem,...)]` keeps it 1.25rem
       * from the edge on a phone and beside the column on a desktop.
       */
      className="fixed bottom-5 right-[max(1.25rem,calc(50vw-26rem))] z-40 flex flex-col gap-2 print:hidden"
    >
      {canUp && (
        <button
          type="button"
          aria-label="Scroll to top"
          title="Back to the top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className={button}
        >
          <span aria-hidden>&uarr;</span>
        </button>
      )}
      {canDown && (
        <button
          type="button"
          aria-label="Scroll to bottom"
          title="Jump to the bottom"
          onClick={() =>
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })
          }
          className={button}
        >
          <span aria-hidden>&darr;</span>
        </button>
      )}
    </div>
  );
}
