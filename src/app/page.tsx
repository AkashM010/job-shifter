import JobSifter from "@/components/JobSifter";

export default function Home() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-6">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Job Sifter</h1>
          <span className="rounded bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-muted">
            Phase 2
          </span>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Upload your resume and the app works out which job titles suit you, then searches and
          ranks jobs by how well each one fits. Your name, email and phone number never leave
          this browser.
        </p>
      </header>

      <JobSifter />

      <footer className="mt-10 border-t border-border pt-5 text-xs leading-relaxed text-faint">
        <p>
          Job listings from{" "}
          <a
            href="https://www.adzuna.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-muted"
          >
            Adzuna
          </a>
          . Salary figures marked <em>estimated</em> are Adzuna&rsquo;s prediction, not the
          employer&rsquo;s. Always open the original posting before applying.
        </p>
        <p className="mt-1.5">
          Private tool, not a public service. Your profile, contact details, key, searches and
          history all stay in this browser &mdash; there is no server route that accepts any of them.
        </p>
      </footer>
    </div>
  );
}
