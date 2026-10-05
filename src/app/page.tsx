import { redirect } from "next/navigation";
import { APP_VERSION } from "@/lib/version";
import JobSifter from "@/components/JobSifter";
import SignIn from "@/components/auth/SignIn";
import DbBanner from "@/components/DbBanner";
import { projectRef, supabaseConfigured } from "@/lib/supabase/config";
import { identify, UNREACHABLE_MESSAGE } from "@/lib/supabase/server";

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

  const who = configured ? await identify() : ({ state: "signed-out" } as const);
  const user = who.state === "signed-in" ? who.user : null;

  /**
   * The account server did not answer in time.
   *
   * Surfaced rather than swallowed, because the alternative is a sign-in box
   * shown to somebody who is already signed in, with no hint that the app
   * simply could not check. Their own error takes precedence if they have one.
   */
  const notice = who.state === "unreachable" ? (authError ?? UNREACHABLE_MESSAGE) : authError;

  /** The Supabase project this build talks to. Not a secret — it is the host
   *  every query from this browser already goes to. */
  const ref = projectRef();

  /**
   * The edition line: where this paper is published from and when.
   * Every masthead carries one, and here it is genuinely useful — it names the
   * database this build talks to, so the question is answerable by looking.
   */
  const edition = [ref, "Private edition"].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
      <DbBanner />

      {/*
        THE MASTHEAD.
        A newspaper states its name once, large, in serif, over a heavy rule —
        and then gets out of the way. The old header spent three sans-serif
        lines explaining the product above the fold on every single visit.
      */}
      <header className="rule-heavy flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-3">
        <h1 className="hed hed-xl">Job Sifter</h1>
        <p className="kicker pb-1.5">{edition}</p>
      </header>

      {/* The standfirst: one italic serif sentence, the way a feature opens. */}
      <p className="standfirst mt-5">
        Upload a resume and it works out which titles suit you, searches for them, and ranks what
        comes back by how well each one actually fits.
      </p>
      <p className="body-note mt-3">
        Your name, email and phone number never leave this browser.
      </p>

      <div className="mt-10">
        {configured && !user ? (
          <SignIn error={notice} />
        ) : (
          <JobSifter email={user?.email ?? null} accountsOn={configured} />
        )}
      </div>

      {/* The colophon. Set small, under a rule, like the box at the foot of
          a print edition that says who set the type. */}
      <footer className="mt-20 border-t border-rule-strong pt-6">
        <p className="kicker">Colophon</p>
        <p className="body-note mt-3">
          <span className="font-medium text-ink-2">{APP_VERSION}</span> &middot; Private tool, not
          a public service. Your profile, contact details, key, searches and history all stay in
          this browser &mdash; there is no server route that accepts any of them.
        </p>
        <p className="body-note mt-2">
          Job listings from{" "}
          <a
            href="https://www.adzuna.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink-2 underline decoration-rule-strong underline-offset-[3px] transition-colors hover:text-red"
          >
            Adzuna
          </a>
          . Salary figures marked <em>estimated</em> are Adzuna&rsquo;s prediction, not the
          employer&rsquo;s. Always open the original posting before applying.
        </p>
      </footer>
    </div>
  );
}
