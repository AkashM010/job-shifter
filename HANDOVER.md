# Handover — read this first

Written at the end of a long session so the next one can carry on without Varun
re-explaining anything. **Assume you are mid-conversation with him, not meeting
him.** Do not greet him, do not summarise the project back at him, do not ask him
what he is building. Pick up where this leaves off.

**He is not a beginner and does not want hand-holding, but he is not writing this
code either — he reviews it, spots the holes, and expects you to verify.**

Last session ended with phase 3 shipped, pushed and deployed. Everything below is
current as of commit `239fc7d`.

---

## 1 · How he works — match this or you will annoy him

| Preference | Evidence |
|---|---|
| **Terse.** Escalating. | Asked for a commit message; got a long one; said "short comment message"; then **"1 liner"**. Commit subjects: one line, no body unless asked. |
| **Caveman mode is on** (`/caveman`, level *full*). | Persists across turns until "stop caveman" / "normal mode". Prose terse, fragments fine. **Code, commits, PRs, and files like this one: write normally.** |
| **Verify, never assume.** Said repeatedly. | "Verify carefully first instead of assuming." Every claim about a third party must be fetched or measured, not recalled. He rewards a measurement and remembers a guess. |
| **He tests, then he pushes. You do not push.** | *"carefully test the alert message things before pushing in code level for now and confirm then i will push and deploy"*. Finish, verify, hand him the command. Do not run `git push`. |
| **Explain before doing, on anything big.** | Stopped an `npm install` mid-flight: "first explain me the pros and cons then let me decide". |
| **No jargon when he asks for the reasoning.** | *"explain me what you suggest in simple way and no jargon"*. He wants the trade-off in plain words, then the code. |
| **He asks "understood my point?"** | Means: confirm you got the *problem*, then propose. He is open to a better design than the one he suggested. |
| **UI consistency is not cosmetic to him.** | *"There cannot be so much UI inconsistencies"* — a control that acts like a button must look like the other buttons. Links pretending to be buttons got rejected. |
| **Hates invisible cost.** | Recurring. See §4. |
| **Wants to know what you did NOT verify.** | Separate measured fact from claim in every report. He does not mind an unverified path; he minds being told it was checked. |
| **Step-by-step setup, nothing skipped.** | *"steps to setup the Supabase project and how to set the emails and everything that is required from my end. do not skip any step"*. He follows written steps literally, and a vague step costs him an hour. `SUPABASE.md` is written for that. |

---

## 2 · Decisions he has made — do not re-open these

- **Countries:** India primary. India default + 18 Adzuna markets.
- **Hosting:** **Vercel**. Cloudflare and Netlify evaluated and rejected.
- **Dealbreakers:** *"does not require a degree"* dominates. Salary floor /
  remote-only / excluded companies are secondary.
- **Job sources:** RemoteOK + Remotive **on hold** — thin India coverage. Do not
  re-propose them.
- **Resume parser scope:** shrunk deliberately, parked in `src/parked/ats/`. See §3a.
- **Accounts:** magic link only. He asked about adding a password —
  *"what if he creates a password"* — heard the trade and said **leave it as is**.
  Public signup stays OFF; accounts are created by hand in the Supabase dashboard.
  That is the entire access-control story.
- **The Gemini key is NOT synced across devices.** He was offered it and said
  *"leave it as is, i will paste the key per device"*. Do not helpfully "fix" this.
- **Adzuna keys per user** are optional, server-side, behind a collapsed
  **Advanced** section. Null means the shared pool.
- **Re-scoring costs are acceptable.** When a new search returns a posting whose
  score was pruned, Gemini pays again. His words: *"this is the cost the user will
  have to pay… and I think this is ok as the AI api key will be in free tier"*.
- **Supabase free tier pauses after 7 days idle.** Noted in the docs on purpose,
  not worked around.

---

## 3 · The two big corrections he has made — internalise both

### 3a · Shrink the requirement, not the parser (phase 2)

Phase 2 first shipped a full structured resume parser — roles, dates, bullets, an
editable preview, an ATS report, a `.docx` rebuild. He cut it back:

> That machinery exists to serve the ATS rebuild and Phase 4 tailoring. Neither is
> the current goal, and chasing bullet-level accuracy is what led to "your resume
> must be formatted our way", which is wrong for non-technical users.
>
> The parser's only real job right now is producing a masked profile for the AI.
> The AI reads words, and all the words are there whether they arrive as 4 bullets
> or 8 fragments.
>
> **SO: SHRINK THE PARSER, DON'T FIX IT.**

Parked, not deleted, in `src/parked/ats/` (excluded from `tsconfig.json` and the
test glob). `src/parked/README.md` has the four steps to revive it.

**The rule:** when a feature needs the parser to be more accurate, ask first
whether the *goal* needs that accuracy at all.

### 3b · A database must not quietly relax a privacy promise (phase 3)

His words, verbatim, when commissioning phase 3:

> **WHAT STAYS IN THE BROWSER — do not move these:** Name, phone, email, address…
> The Gemini API key (PRD §08). Having a database now must not quietly relax
> either of these. **If some migration is easier by putting contact details or the
> key server-side, don't.**

And on RLS:

> Enable Row Level Security on every table, with policies restricting each row to
> its owner (`auth.uid() = user_id`). **Do this as the tables are created, not
> afterwards.** Without RLS, any signed-in user can read every other user's resume
> text and profile — which is exactly the failure we've spent this whole design
> avoiding. **Verify it:** sign in as one test user and try to read another user's
> row. It should return nothing, not an error.

Both are honoured structurally, not by memory:

- `0001_phase3.sql` calls `public.lock_to_owner(table)` **in the same block as each
  `create table`** — enable RLS, create the owner-only policy, revoke `anon`, grant
  `authenticated`. Restrict first, then expose, so there is never an instant where
  the table is reachable and unprotected.
- No column anywhere can hold a name, email, phone, address, link or Gemini key.
  `status.sql` check 3 is that promise as a query: it reads
  `information_schema.columns` and must return zero rows.
- `service_role` appears nowhere in the project. It bypasses RLS.

---

## 4 · The principle that runs through everything

**Never let missing data look like data that passed.** He has applied this, in
different words, at least six times now.

In the code:

- **Degree label.** "No degree mentioned" → **"Not stated — check posting"**,
  neutral grey, never green. Only the `required` verdict may filter, because it is
  a positive finding. `FILTERABLE_VERDICT` in `src/lib/degree.ts` makes that
  structural.
- **Salary floor.** *"No posting stated a salary, so your ₹8,00,000 floor didn't
  apply."* Generalised in `src/lib/noop.ts`.
- **Deduplication.** Exact (same Adzuna id, merged silently) vs fallible (same
  title + employer + city, listed in the rejected pile with a link). *An exact fact
  needs no audit trail; a guess always does.*
- **Cost disclosure.** A button's true cost must be visible before it is pressed,
  in the units that hurt — AI requests and minutes, not API calls.
- **`status.sql` exists because "Success. No rows returned" is a bad way to confirm
  security.** The Supabase editor hides `raise notice`, so the pass signal looks
  identical to nothing happening. `status.sql` returns the state as rows you read.
- **Slow is not broken, and the app now says so.** See §7c.

**Corollary he holds but did not say:** a prompt is a request and models drift, so
enforce rules in code. Both fit-score caps clamp *after* the model answers.

---

## 5 · Mistakes I made — do not repeat

### The expensive one

**I destroyed 129 scored results on his live account.** Two causes, both mine:

1. `signOut()` defaults to `scope: 'global'`, which revokes the session on **every
   device**. Mine logged him out of his live browser mid-run. **Always pass
   `{ scope: "local" }`.**
2. I ran test searches **on his live account**. An account holds ONE `last_run` and
   the `job_scores` belonging to it, so my search overwrote his and pruned his
   scores.

Not recoverable — **no point-in-time recovery on the Supabase free tier.**

**Rules that came out of it:**
- **Never search, score, or sign out on his live account.** He created a throwaway
  test account for this. If you are unsure which account a browser is signed into,
  **ask before doing anything that writes**.
- That incident is why `search_lock` exists (`0005`). The lock fixes the two-device
  half of it; the "don't use his account" half has no code fix.

### Process mistakes

3. **Declaring failure before the work finished.** Read `localStorage` seconds after
   an upload, saw nothing, called it broken. Happened four times in phase 2.
   Re-check, and read the rendered panel text as well as storage.
4. **Trusting a scripted edit without asserting.** A silent `replace` that matched
   nothing produced a false claim. Assert, then confirm in the DOM.
5. **Agreeing with a wrong diagnosis.** He said a 5xx was my timeout firing. It was
   not — *"Google's API had a problem at their end"* is emitted on `status >= 500`;
   a timeout says something else. **Read where the string comes from before
   accepting a diagnosis.** (The fix was still worth it: `testKey` now retries once
   on `server` / `rate_limited` / `timeout`.)
6. **Writing logic that cannot be tested.** The countdown maths lived inside
   `ScreeningStatus.tsx`, so it could only be verified by eye. Extracted to
   `minutesLeft()` / `SLOW_SECONDS_PER_JOB` in `run.ts`, then pinned with 7 tests.
7. **Screenshots come back blank in this Browser pane.** Use `javascript_tool` DOM
   inspection — more precise anyway.

### Technical mistakes

8. **Getting the same UI request wrong twice.** "Show more/less" was meant to
   collapse **the whole card**. I shipped a 260-char cut, then a 2-line clamp,
   before he sent a screenshot with the wanted region marked in red. Final:
   **header + badges only** when collapsed (53% shorter). *When a correction
   repeats, stop guessing and ask for the exact boundary.*
9. **Supabase magic link silently failed.** My setup instruction used
   `{{ .ConfirmationURL }}`, which returns the token in a **URL fragment** — never
   sent to the server, so a server-rendered callback sees nothing and the user
   lands signed out with no error anywhere. Fixed: **`{{ .TokenHash }}` +
   server-side `verifyOtp`**, plus client-side surfacing of fragment errors.
10. **A 45s Gemini timeout would have broken all scoring.** Measured: **66.8s for a
    one-word prompt** on flash-lite with a real key. Now 120s for screening, 150s
    default, and timeouts are retryable.
11. **Prune looked like it worked and did not.** `runScreening` seeded its `flushed`
    set from a stale render snapshot. Fixed by reading `currentScores()` fresh at
    the point of use. *A closure over React state is a photograph, not a window.*
12. **An unbounded `not in (…)` in the account PUT.** PostgREST filters travel in
    the **query string**, so a few hundred ids blow the URL limit. Now
    read-diff-delete, chunked.
13. **"Start fresh" would have uploaded the local data anyway.** Now it genuinely
    clears, behind a two-press confirm.
14. **Sign-out left all 13 localStorage keys behind** — the next person signing in
    on that browser would be offered the previous person's resume via carry-over.
    That is the honest answer to his question *"why we need to clear browser on
    sign out?"*
14-bis. **Sign-in swallowed every error except rate limits.** `SignIn.tsx`
    matched `/rate|too many|seconds/` and otherwise ran `setSent(true)`, so a
    refused send rendered as *"a sign-in link is on its way"* and the person
    waited for an email that was never sent. It sent us looking at SMTP for an
    hour when the cause was a blocked network. Now: rate limits say so,
    `otp_disabled` / "no account" stays deliberately invisible for
    anti-enumeration, and **everything else shows a failure and
    `console.error`s the reason**. *The anti-enumeration requirement explains
    hiding ONE error; it never justified hiding all of them.*
15. **A message that named a thing the screen did not have.** The key panel said
    "nothing to do with your key **or your file**" where no file exists. Hence the
    `notYourFault` prop on `Waiting`.
16. **PDF column detector was backwards** (phase 2). Correct test: an empty vertical
    band surviving the whole page **plus** enough rows with text on both sides.
    Pinned in `src/lib/resume/columns.test.ts`.
17. **The privacy disclosure showed the wrong payload** (phase 2) — displayed the
    profile and only *described* the resume text, i.e. showed the least sensitive
    thing and hid the most. Both are shown in full now.
18. **Duplicate React keys** from a 20-char message prefix silently dropped findings.
19. **`.field` CSS outside `@layer components`** beat Tailwind utilities. `.btn` /
    `.btn-lg` are inside the layer for the same reason.

---

## 6 · Measured facts — do not re-derive, do not contradict

**Gemini**
- **66.8 seconds for a ONE-WORD prompt** on `gemini-3.5-flash-lite`, real key,
  measured. Every timeout and every countdown in the app is built on this number.
  If a future model is faster, re-measure before shortening anything.
- Timeouts: `screen.ts` 120s, client default 150s. Retryable kinds: `server`,
  `rate_limited`, `timeout`.
- `SLOW_SECONDS_PER_JOB = 15` — above the planned pace, so the warning is not noise.

**Supabase**
- **Built-in SMTP is 2 emails per hour, project-wide.** Useless for 5 people.
  Custom SMTP is mandatory. Now on **Gmail SMTP** — `smtp.gmail.com:587`, App
  Password, 2FA required on the account, 500/day. (Brevo was written up first, then
  replaced; `SUPABASE.md` documents Gmail.)
- `{{ .ConfirmationURL }}` returns via **URL fragment** — invisible to the server.
  Server-rendered apps need `{{ .TokenHash }}` and `verifyOtp`.
- **New public tables are no longer auto-granted to the API roles**: opt-in
  28 Apr 2026, default for new projects **30 May 2026**, forced on existing projects
  30 Oct 2026. A project created today has tables RLS protects perfectly and the app
  cannot read at all — which surfaces as an **empty account, not an error**. Hence
  the explicit grants in `0001`.
- **The SQL editor connects as the table owner, and an owner bypasses RLS.** So
  `select * from profiles` there returns every row whether or not RLS works.
  `0002_verify_rls.sql` switches to the `authenticated` role — that is the only
  reason it proves anything.
- `signOut()` defaults to `scope: 'global'`.
- The **Publishable key** (`sb_publishable_…`) is the renamed anon key. The Secret
  key is the renamed `service_role` — never used here.
- **No point-in-time recovery on the free tier.** Deleted rows are gone.
- Free projects **pause after 7 days** with no activity.
- PostgREST filters travel in the **query string** → chunk or diff, never build a
  giant `not in (…)`.

**Next 16**
- `middleware.ts` is deprecated → `src/proxy.ts`, `export async function proxy`.
- React Compiler lint rejected `setState` in an effect, components defined during
  render, and a `useMemo` it could not preserve. **Its complaints were correct every
  single time.** Fix the pattern, never suppress. `useSyncExternalStore` is the
  answer for localStorage-backed state.

**Adzuna** (measured in phase 2, still true)
- Descriptions hard-capped at **500 characters**, always truncated mid-sentence.
- **No salary data at all for India** — 0 of 50.
- Degree verdicts on a live search: 44 not stated, 5 unclear, 1 required →
  **98% unjudgeable**.
- `results_per_page` honours ≤ 50 exactly; higher silently returns 50. The app
  pages, so typing 200 really does return 200.
- `what` **ANDs** the words: `QA Analyst` → 344; `QA Analyst Automation Tester` → 1.
  Hence one request per title.
- Title markup and `redirect_url` differ per request. **The Adzuna id is the only
  reliable identity.**
- The landing page returns **HTTP 403** to fetches. Scraping the full posting is
  closed.

**Other feeds**

| Source | India | Median description | Truncated |
|---|---|---|---|
| Adzuna | good | 500 | every one |
| Jooble | good | `snippet` | yes |
| RemoteOK | thin | 2,376 | none |
| Remotive | thin | 4,196 | none |
| JSearch (RapidAPI) | likely, **unverified** | full | no — but **200 req/month** free |

---

## 7 · Where the project actually is

**Repo:** `D:\Akash\Personal Work\Claude Project\Job Shifter\job-sifter` (the repo
root *is* the Next app) → `github.com/AkashM010/job-shifter`. PRD one level up at
`../job-sifter-prd.md`.

**The interface was rebuilt on 22 Sep** — search first and sticky, results as
rows rather than cards, four tabs replaced by four filters, and a new palette
("Ink & Ochre": bone paper, warm-black ink, burnt ochre, primary action in ink
rather than a brand colour). `globals.css` is the whole design system and the
reasoning is written into it. **The signed-in workbench has still only been
seen via the phase-2 fallback**, because the ISP block prevented signing in.

**Version `v3.1`** (`src/lib/version.ts`), shown in the **footer**. He asked for the
"Phase 3" header badge to go: *phases are how it got made; a version is what they
are running.*

**Working tree clean, pushed, deployed.** Last commits:

```
239fc7d Tell the user when Google is slow, and move the phase badge to a version
0069d38 Retry Test key once when Google faults
a46f0fa Time out Gemini calls, explain the wait on resume upload
f8bf3cc One search at a time per account, with a heartbeat lock
e7ba2e8 prune old scores, warn on hide, clear browser on sign out
767c4cc Phase 3: accounts, server-side storage and cross-device sync
```

**130 tests** (`npm test`, node:test via tsx), lint, typecheck and build all clean.
**`HANDOVER.md` is deliberately untracked** — his decision, keep it that way.
**Keep the README's test count in step**; he caught it drifting once already.

### 7a · Shipped

- **Phase 1** — Adzuna search, cheap filters, rejected pile with reasons.
- **Phase 2** — resume read in-browser → contact stripped → one Gemini call →
  editable profile → search those titles → ranked by AI fit score. Multi-title
  search, dedup on Adzuna id, screening gate above ~40 postings, batched so earlier
  scores survive, paged results, applied tracking.
- **Phase 3** — Supabase accounts (magic link, public signup OFF), server-side
  storage, cross-device sync of **the whole run plus its tags**, per-user Adzuna
  keys, carry-over migration from browser storage, one-search-at-a-time lock, slow
  and retry messaging.

### 7b · Phase 3 map

| File | What it is |
|---|---|
| `supabase/migrations/0001_phase3.sql` | 6 tables + `lock_to_owner()` + seed trigger + two loud refusals at the end |
| `0002_verify_rls.sql` | Proves RLS by switching to `authenticated`; rolls back |
| `0003_job_scores.sql` | Fit scores follow the account |
| `0004_last_run.sql` | The whole last search, so a second device shows the same page |
| `0005_search_lock.sql` | One search at a time, 90s heartbeat |
| `supabase/status.sql` | Read-only. **Every row must say PASS** (11 rows currently) |
| `src/lib/account/sync.ts` | Load / push / diff against the account |
| `src/lib/account/lock.ts` | `deviceId`, acquire / beat / release, `describeLock`. **Fails open** |
| `src/lib/storage.ts` | The browser store; carry-over, prune, staleness |
| `src/app/auth/callback/route.ts` | Accepts both `?token_hash=&type=` and `?code=` |
| `src/proxy.ts` | Session refresh (was `middleware.ts`) |
| `SUPABASE.md` | Nine manual setup steps. Written for him to follow literally |

**Storage rules, settled with him:**
- **A new search deletes the previous search's rows** — the run, and the scores
  belonging to it.
- **Saved / applied / hidden / seen survive**, and their scores survive with them.
- Hidden lives at `hidden.v2` and keeps the whole posting, so it can be shown and
  unhidden. Legacy v1 ids still filter. Hidden **is** the trash page — he asked for
  a delete button and a trash page, saw that Hide/Hidden already did exactly that,
  and asked only for a message on delete.

### 7c · The messaging work (last thing done, tested with stubs)

- `Waiting.tsx` — live seconds counter on the two one-shot AI calls (resume read,
  key test). After 12s: *"Google is being slow, which happens on the free tier and
  is nothing to do with your key. Please do not press again; a second request
  cancels this one."* `notYourFault` names the right thing per screen.
- `ScreeningStatus.tsx` — countdown from the **measured** pace, a retry line
  (*"Google faulted on that one. Trying it again."*), and a slow notice above 15s
  per job.
- `Toast.tsx` — message + Undo, `role="status"`. Used on hide/delete.
- `describeLock()` — the second device is told **which phase** is running, how far
  it has got, and how long ago it started. He asked for exactly that: *"should show
  a proper message whether adzuna is running or whether gemini scoring is running"*.

### 7c-bis · There are now TWO Supabase projects

| | Project | Ref | Used by |
|---|---|---|---|
| **Live** | `job-sifter` | `gneviatcfuclfankbozy` | the deployed Vercel site only |
| **Dev** | `job-sifter-dev` | `dxtnhqdlrfstutirdmgu` | `localhost` only |

Set up 21 Sep 2026, in a **separate free organisation ("Testing")**, so the live
org keeps both its project slots. Same Gmail SMTP serves both.

**`.env.local` holds the DEV project and `NEXT_PUBLIC_DB_LABEL=development`. The
live credentials are only in the Vercel dashboard.** This machine can no longer
reach real data, which is the point — the 129 postings were lost because it
could.

Dev test accounts: `arjenrodriguez10@gmail.com`, `qaorbyakash0709@gmail.com`.
Both confirmed, `status.sql` all PASS across nine tables. Sign-in verified end
to end on 21 Sep.

**Never put the live credentials back into `.env.local`.** To test against live,
use the deployed site.

### 7d · Non-negotiables — verified, do not weaken

- The resume file is read in the browser and **never uploaded**. No server route
  accepts one.
- Only a masked profile reaches Gemini. Verified on a production build: no
  `geminiKey`, name, email, phone, resume line or employer in any same-origin
  request.
- The **Gemini key never leaves the browser**. No column for it exists.
- **No contact detail exists as a column anywhere.** `status.sql` check 3 proves it.
- Adzuna keys are server-only; a user's own key never reaches the browser (verified
  on production).
- `service_role` is used nowhere.

---

## 8 · Environment gotchas on this machine

- **Bash heredocs choke on long markdown and on JSX.** Use the Write tool for
  `.tsx` and for large documents — this file included.
- **`/tmp` differs between Git Bash and Windows Python.** Copy into the project dir
  or use `cygpath -w`.
- **Intermittent connection resets** to external hosts. Not a code fault. Retry once
  before concluding anything.
- **His ISP — ACT Fibernet — blocks `*.supabase.co`.** Identified 22 Sep, not
  guessed: the address the machine is handed for any Supabase host,
  `123.176.40.67`, resolves to `broadband.actcorp.in`, AS18209 Atria
  Convergence Technologies, Hyderabad. Indian ISPs block the domain because
  scammers host phishing pages on it.
  **Changing DNS does not help** — his Wi-Fi is already set to 1.1.1.1 and
  8.8.8.8 and still gets the ACT address, so the lookup itself is intercepted.
  Only a different network (phone hotspot, VPN) works. It comes and goes over
  hours.
  **Production is not immune.** Pages render on Vercel's machines so they load
  fine, but the browser talks to Supabase directly to sign in, and that goes
  through ACT. Predicted to fail from his network; **not yet confirmed** — one
  private-window sign-in on the live site would settle it.
  A permanent fix exists: a Supabase custom domain, so the browser never sends
  the string "supabase.co". It needs their paid plan (~$25/mo) and is only
  worth it if other friends are on ACT too.
- **Earlier notes on the same block.** Seen 21 Sep:
  every project host failed the TLS handshake — including a project that does
  not exist — while `supabase.com`, `vercel.com` and `cloudflare.com` were fine.
  Two layers: DNS answered `123.176.40.67` instead of the real Cloudflare
  addresses (confirmed by DNS-over-HTTPS, which cannot be intercepted), **and**
  forcing the correct IP still failed, so it is blocked by hostname in the TLS
  handshake. It cleared by itself within the hour.
  **Symptoms:** browser `ERR_QUIC_PROTOCOL_ERROR`, Node `ECONNRESET`, curl
  `schannel: failed to receive handshake`, and in the app an
  `AuthRetryableFetchError` with status 0.
  **Diagnose it in one command** before suspecting the app — a host that does
  not exist failing identically is the tell:
  ```bash
  curl -sS -o /dev/null -w "%{http_code}\n" --max-time 15 https://nosuchproject12345.supabase.co
  ```
  The Supabase dashboard's own "Send magic link" keeps working throughout,
  because that email is sent by Supabase's servers, not from here. That
  difference is what makes it look like an app bug.
- **Next 16 rewrites `AGENTS.md` / `CLAUDE.md`** on `next dev`. Expected; leave it.
- **Killing a port on Windows:** PowerShell `Get-NetTCPConnection -LocalPort N` then
  `Stop-Process`. `pkill` does not work.
- Dev server via `preview_start`, `.claude/launch.json` name `job-sifter`, port 3000.
- `.env.local` holds real credentials. If you rename vars to reach the signed-out UI
  locally, **restore them in the same turn and say so**.
- `docx` is an unused dependency (parked code only). Left deliberately.

**Env vars** (`.env.local.example` is current): `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`,
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Blank Supabase vars
degrade the app to the phase-2 browser-only mode on purpose. **`APP_PASSPHRASE` is
gone** — delete it from Vercel if it is still set.

---

## 9 · Open, and what he is likely to raise next

**Verified on production:** sign-in, account round-trip, second-device restore
(profile back, Gemini key correctly absent, "Welcome back"), per-user Adzuna key,
search, scoring, prune, hide/unhide.

**Next session starts here.** The dev project (§7c-bis) exists so these can
finally be run on data that does not matter. He said "we will test tomorrow"
on 21 Sep. A Gemini key must be pasted into whichever browser is used — dev or
not, that key never syncs, by his decision.

**VERIFIED 22 Sep on the dev project — the lock works end to end.**
Tested without a second browser, because the lock is keyed on `user_id` and the
device id is just a `localStorage` value: holding it via the RPC as
`pretend-other-device` is exactly what a second device looks like. Racing two
real browsers would have cost 150 Gemini requests to test less.

- Second device refused while the first holds it, and told what is running:
  *"Another device signed in to this account is scoring jobs with your Google AI
  key — 12 of 40 scored so far. It started 1 minute ago."*
- The app acts on it: search blocked, existing results left on screen.
- A real search takes the lock and advances it — observed
  `NO LOCK → fetching → scoring → NO LOCK` by polling the row.
- Stale takeover after 90s proven separately in PGlite.

**Also observed in that run:** a second search re-used 24 of 25 existing scores
and spent **1** Gemini request. Prune-and-reuse works in the wild, and the
re-scoring cost he accepted is far smaller than assumed.

### The 34-second hang, fixed 22 Sep

`proxy.ts` runs before every page and calls `supabase.auth.getUser()` to
refresh the session. **That call retries internally and has no timeout.** With
the ISP block active, every request sat for a measured 25.7s in the proxy and
another 8.2s in the page — 33.9s of blank browser, indistinguishable from a
dead server. It looked like the UI rebuild had broken something; it had been
there since phase 3 and only shows when Supabase is unreachable.

Fixed in `src/lib/supabase/deadline.ts`:
- the refresh gets 2.5s and is allowed to lapse (the existing token keeps
  working, the next request retries);
- the proxy sets `x-account-unreachable` on the forwarded request, so the page
  does not wait out a second deadline against the same dead host. The header is
  deleted on the way in, so an inbound request cannot forge it.

Measured: **33.9s → 8.6s → 2.6s.**

`currentUser()` also returned `null` for both "signed out" and "could not
reach", so a network hiccup showed a sign-in box to somebody who was signed in.
There is now `identify()` with three states, and the page says which.

**Not verified — say so if it comes up:**
1. **The already-seen-skip fix** has never fired in a real overlapping search.
2b. **Sign-out, carry-over and "Start fresh"** have never been run — they were
   too destructive to try against live. They are safe on dev now.
3. **The scoring timeout message.** Only fires past 120s; the retry logic around it
   is tested, the string itself has never been watched appear.
4. The slow and retry messages were driven by **stubs** — a fake 503 and an 18s
   delay — not by Google actually misbehaving. The 503 shape came from a real one
   he hit.

**Parked:**
5. **JSearch.** The only remaining source with India coverage *and* full job text
   (200 req/month free). Proposed shape, not accepted: keep Adzuna for cheap broad
   browsing, use JSearch only to enrich the 3–4 jobs he is about to apply to, then
   re-score those. India coverage quality unverified.
6. **A "Show the exact prompt" disclosure** on a scored card. Offered, never
   answered. Small, and consistent with everything else being auditable.
7. **Supabase 7-day pause.** Documented, not solved.
8. **Phase 4** — tailoring, Telegram — untouched.

---

## 10 · What I would do differently

- **Never touch his live account.** The one irreversible thing that happened this
  session was mine, and it was avoidable by using the throwaway account.
- **Check the blast radius of a default before calling an API that ends something.**
  `signOut()` being global by default cost him a session mid-run.
- **Measure the third party instead of reasoning about it.** 66.8s, the 500-char
  cap, 344→1 on ANDed keywords, the 403 — each settled an argument that would
  otherwise have been a guess.
- **Read where an error string is emitted before agreeing with a diagnosis.**
- **When a correction repeats, stop guessing and ask for the exact boundary.**
- **Put logic that decides what a person reads into a testable module**, not inside
  the component that renders it.
- **Say plainly what was verified against reality and what was verified against a
  stub.** He does not mind the second; he minds not being told.
