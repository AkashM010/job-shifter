"use client";

import { useEffect, useState } from "react";

/**
 * A counter for the two places that make ONE long AI request and then wait:
 * reading a resume, and testing a key.
 *
 * Both used to show a frozen label and nothing else. That is fine when a call
 * takes two seconds and dishonest when it takes sixty — measured on a real key,
 * this model answered a one-word prompt in 66.8 seconds. A person watching a
 * motionless button for a minute reasonably concludes it has broken, and the
 * usual response is to press it again, which throws away the request already in
 * flight and starts a second one.
 *
 * So: say how long it has been, and say plainly whose fault a long wait is.
 */
export default function Waiting({
  label,
  /** What a long wait is NOT the fault of, named for the screen it appears on. */
  notYourFault = "your key",
  /** After this many seconds, add the reassurance. Before it, silence is fine. */
  reassureAfter = 12,
}: {
  label: string;
  notYourFault?: string;
  reassureAfter?: number;
}) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <p className="mt-2 text-sm leading-relaxed text-ink-2" role="status" aria-live="polite">
      {label} <span className="text-ink-3">{seconds}s</span>
      {seconds >= reassureAfter && (
        <>
          {" — "}
          <span className="text-warn">
            Google is being slow, which happens on the free tier and is nothing to do with{" "}
            {notYourFault}. Please do not press again; a second request cancels this one.
          </span>
        </>
      )}
    </p>
  );
}
