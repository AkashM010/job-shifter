/**
 * Shown when the server has no Adzuna credentials. PRD §03: no dead ends — say
 * what happened in words a person understands, and give one obvious next step.
 *
 * Unlike the Gemini key in phase 2, this one is registered once by the owner
 * and shared by everyone (PRD §08), so this screen is for you, not your friends.
 */
export default function SetupNotice() {
  return (
    <div className="rounded-xl border border-warn bg-warn-soft p-5 sm:p-6">
      <h2 className="text-base font-semibold text-text">
        Job Sifter needs an Adzuna key before it can search
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Adzuna is the job board this phase reads from. Registering takes about two minutes, is
        free, and needs no card. You only do this once &mdash; everyone using the tool shares it.
      </p>
      <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-muted">
        <li>
          <strong className="text-text">1.</strong> Sign up at{" "}
          <a
            href="https://developer.adzuna.com/signup"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-accent underline underline-offset-2"
          >
            developer.adzuna.com/signup
          </a>
          .
        </li>
        <li>
          <strong className="text-text">2.</strong> Copy the{" "}
          <span className="font-mono text-xs">Application ID</span> and{" "}
          <span className="font-mono text-xs">Application Key</span> from your dashboard.
        </li>
        <li>
          <strong className="text-text">3.</strong> Create a file called{" "}
          <span className="font-mono text-xs">.env.local</span> in the{" "}
          <span className="font-mono text-xs">job-sifter</span> folder containing:
          <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-surface p-3 text-xs">
            <code>
              ADZUNA_APP_ID=your_app_id{"\n"}
              ADZUNA_APP_KEY=your_app_key
            </code>
          </pre>
        </li>
        <li>
          <strong className="text-text">4.</strong> Stop the server and start it again, so it
          picks up the new file.
        </li>
      </ol>
      <p className="mt-4 text-xs text-faint">
        The free plan allows roughly 1,000 calls a month &mdash; about 33 a day, shared across
        everyone who uses this tool.
      </p>
    </div>
  );
}
