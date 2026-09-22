import { redirect } from "next/navigation";
import { APP_VERSION } from "@/lib/version";
import JobSifter from "@/components/JobSifter";
import SignIn from "@/components/auth/SignIn";
import DbBanner from "@/components/DbBanner";
import { projectRef, supabaseConfigured } from "@/lib/supabase/config";
import { currentUser } from "@/lib/supabase/server";

/**
 * Who is signed in is decided here, per request.
 *
 * Prerendered, it would be frozen into the HTML, and the sign-in screen would
 * still be showing after somebody signed in. Nothing on this page is worth
 * caching anyway.
 */
export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const configured = supabaseConfigured();
  const params = await searchParams;
  const authError = typeof params.authError === "string" ? params.authError : null;

  /**
   * A sign-in code that landed here rather than on /auth/callback.
   *
   * Supabase ignores `emailRedirectTo` when the address is not in the project's
   * Redirect URL allow list and quietly falls back to the Site URL — which is
   * this page. The code is then sitting in the query string with nothing to
   * consume it, so the user lands on a sign-in screen holding a valid,
   * single-use token that is about to be wasted, and no error anywhere says so.
   *
   * The allow list should still be right. This is here because the failure it
   * causes is invisible, and a redirect costs one line.
   */
  const code = typeof params.code === "string" ? params.code : null;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}`);

  const user = configured ? await currentUser() : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <DbBanner />

      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Job Sifter</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Upload your resume and the app works out which job titles suit you, then searches and
          ranks jobs by how well each one fits. Your name, email and phone number never leave
          this browser.
        </p>
      </header>

      {configured && !user ? (
        <SignIn error={authError} />
      ) : (
        <JobSifter email={user?.email ?? null} accountsOn={configured} />
      )}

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
          <span className="text-muted">{APP_VERSION}</span>
          {/*
            Which database this is, on every build including the live one, so
            the question is always answerable by looking. The ref is not a
            secret — it is the host this browser already sends every query to.
          */}
          {projectRef() && <> &middot; db {projectRef()}</>} &middot; Private tool, not a public
          service. Your profile, contact details, key, searches and
          history all stay in this browser &mdash; there is no server route that accepts any of them.
        </p>
      </footer>
    </div>
  );
}
