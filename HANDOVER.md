# Handover — read this first

Written at the end of a long session so the next one can carry on without Varun
re-explaining anything. Assume you are mid-conversation with him, not meeting him.

**He is not a beginner and does not want hand-holding, but he is not writing this
code either — he reviews it, spots the holes, and expects you to verify.**

---

## 1 · How he works — match this or you will annoy him

| Preference | Evidence from the session |
|---|---|
| **Terse.** Escalating. | Asked for a commit message; got a long one; said "short comment message"; then "1 liner". Default short, expand only when asked. |
| **Caveman mode is on** (`/caveman`, level *full*). | Persists across turns until "stop caveman" / "normal mode". Prose terse, fragments fine. **Code, commits, PRs, and files like this one: write normally.** |
| **Verify, never assume.** Said twice, explicitly. | "check whether hosting with cloudflare has any issues or not — Verify carefully first instead of assuming". "is there any 3 MiB Worker size limit — verify carefully first". Every claim about a third party must be fetched or measured, not recalled. |
| **Explain before doing, on anything big.** | Stopped an `npm install` mid-flight: "first explain me the pros and cons then let me decide". Offer the trade, wait. |
| **He asks "understood my point?"** | Means: confirm you got the *problem*, then propose. He is open to a better design than the one he suggested — he said "a checkbox or something better". |
| **Hates invisible cost.** | Recurring theme. See §4. |
| **Wants to know what you did NOT verify.** | Every report should separate measured fact from claim. |

---

## 2 · Decisions he has made — do not re-open these

- **Countries:** India primary, other markets where the sources reach. Shipped with
  India default + 18 Adzuna markets.
- **Hosting:** local through phases 1–2, **Vercel** from the passphrase-gated test
  deploy onward. He evaluated Cloudflare and Netlify this session and said
  *"lets move with vercel"*. Cloudflare artifacts were installed, measured, then
  fully reverted at his request.
- **Dealbreakers:** *"does not require a degree"* is the dominant one, not one of an
  equal set. Salary floor / remote-only / excluded companies are secondary.
- **Scope of the resume parser:** shrunk deliberately. See §3.
- **Job sources:** he **rejected** adding RemoteOK + Remotive — *"contains less India
  based jobs I think so I'm not adding those yet"*. Do not re-propose them as a
  straight swap.

---

## 3 · The big correction he made — internalise this one

Phase 2 first shipped a **full structured resume parser**: roles, dates, individual
bullets, an editable bullet-by-bullet preview, an ATS format report, and a clean
`.docx` rebuild. He cut it back, and his reasoning is the most valuable thing in
this session:

> That machinery exists to serve the ATS rebuild and Phase 4 tailoring. Neither is
> the current goal, and chasing bullet-level accuracy is what led to "your resume
> must be formatted our way", which is wrong for non-technical users.
>
> The parser's only real job right now is producing a masked profile for the AI.
> Wrapped bullets don't matter. The AI reads words, and all the words are there
> whether they arrive as 4 bullets or 8 fragments.
>
> **SO: SHRINK THE PARSER, DON'T FIX IT.**

That work is **parked, not deleted**, in `src/parked/ats/` (excluded from
`tsconfig.json` and the test glob). `src/parked/README.md` explains what is good in
it and the four steps to revive it.

**The generalisable rule:** when a feature needs the parser to be more accurate, ask
first whether the *goal* needs that accuracy at all. Prefer shrinking the
requirement to improving the parser.

---

## 4 · The principle that runs through everything

**Never let missing data look like data that passed.** He has applied this, in
different words, four separate times. Expect it to come up again.

Concrete instances now in the code:

- **Degree label.** "No degree mentioned" was renamed **"Not stated — check
  posting"**, neutral grey, never green. Only the `required` verdict may filter,
  because it is a positive finding. Filtering on absence is forbidden —
  `FILTERABLE_VERDICT` in `src/lib/degree.ts` exists to make that structural.
- **Salary floor.** Reports what it could test, what it removed, and what was shown
  untested. *"No posting stated a salary, so your ₹8,00,000 floor didn't apply."*
  Generalised to every filter in `src/lib/noop.ts`.
- **Deduplication.** Two tiers, reported differently. Exact (same Adzuna id, merged
  silently — nothing was lost) vs fallible (different ids sharing title+employer+city,
  listed in the rejected pile with a link). *An exact fact needs no audit trail; a
  guess always does.*
- **Cost disclosure.** A button's true cost must be visible before it is pressed.

**Corollary he did not say but clearly holds:** a prompt is a request, and models
drift — so enforce rules in code. Both fit-score caps clamp *after* the model
answers. Same reasoning as the §10 tailoring citation guard.

---

## 5 · Mistakes I made — do not repeat

### Process mistakes (these cost the most time)

1. **Declaring failure before the work finished.** Repeatedly read `localStorage`
   2–3 seconds after an upload, saw nothing, and reported the feature broken. It
   was working — mammoth's first dynamic import is slow in dev. **Happened four
   times.** Before saying something failed, re-check, and check the rendered panel
   text as well as storage.
2. **`python ... s.replace(old, new)` without `assert old in s`.** A replace failed
   silently and I told him a hint was rendering when it was not. He found it. Always
   assert, then verify the result in the DOM.
3. **Conflating raw-API behaviour with app behaviour.** Told him typing 200 gives 50
   results. Adzuna caps a *single request* at 50; the app converts 200 into 4 pages
   and returns 200. He caught it: *"I did not get when typed 200 what will heppan?"*
4. **Screenshots come back blank in this Browser pane.** Wasted many calls. Use
   `javascript_tool` DOM inspection — it is more precise anyway.

### Technical mistakes

5. **PDF column detector was backwards.** I tested whether rows *cross* the gutter
   and treated a high count as "not columns". In a real sidebar, body and sidebar sit
   at the *same* vertical positions, so every row crosses. A genuinely two-column PDF
   read as single-column and its headings merged into `EXPERIENCE SKILLS`. Correct
   test: an empty vertical band surviving the whole page **plus** enough rows with
   text on *both* sides. Pinned in `src/lib/resume/columns.test.ts`.
6. **The privacy disclosure showed the wrong payload.** *"Exactly what the AI is sent
   about you"* displayed the profile (request 2) and only *described* the resume text
   (request 1) — i.e. it showed the least sensitive thing and hid the most sensitive.
   He spotted the circularity. Now both are shown in full.
7. **Cost disclosed for the wrong thing.** "Search all 5 titles ~5 calls" mentioned
   Adzuna calls and stayed silent on ~200 AI requests and 16 minutes — 40× larger.
8. **Batch scoring lost work.** Scoring a subset discarded the remainder (no way to
   continue) and `results: new Map()` wiped earlier scores. He found both by asking
   *"if I score the newest ones then the score all box counts after the scoring is
   done will get updated?"* — the answer was no.
9. **Duplicate React keys** from `warn-${message.slice(0,20)}`; several warnings
   shared a prefix, so findings were silently dropped.
10. **`.field` CSS lived outside `@layer components`**, so it beat Tailwind's `w-32`
    and `flex-1` and collapsed every bullet editor to a sliver.
11. **A fixed 50/100/150 dropdown hid the one lever that mattered.** Adzuna honours
    any `results_per_page` ≤ 50 exactly (asked 10, got 10), so a small number is free
    in API terms and directly cuts AI cost. Now free entry.
12. **The screening prompt gave the degree field three paragraphs and the fit score
    one vague line.** A role wanting 8+ years scored 85 for a 2-year candidate.

---

## 6 · Measured facts — do not re-derive, do not contradict

All measured live this session against the real APIs.

**Adzuna**
- Descriptions hard-capped at **500 characters**, always truncated mid-sentence.
  min 499 / median 500 / max 500 across 50 live Indian postings.
- **No salary data at all for India** — 0 of 50.
- Degree verdicts on that search: 44 not stated, 5 unclear, 1 required →
  **98% unjudgeable**.
- `results_per_page` honours ≤ 50 exactly; anything higher silently returns 50.
- `what` **ANDs** the words. `QA Analyst` → 344 results; `QA Analyst Automation
  Tester` → **1**. `what_or` ORs individual *words* → 49,324. Hence one request per
  title.
- The same posting under two searches has **different title markup** (`<strong>`
  round matched terms) and a **different `redirect_url`** (per-request tracking
  token). **Adzuna's id is the only reliable identity.** 3 of 97 overlapped; none had
  a matching raw title or URL.
- Their docs: *"we currently only provide a snipped of the job description."* No
  detail endpoint exists.
- Fetching the landing page returns **HTTP 403 — "Access Denied. Our systems have
  detected suspicious behaviour."** Scraping the real posting is closed.
- Narrowing works: `QA Engineer` all-India past-month = 1,752; past-week = 648;
  **Mumbai past-month = 64**; Mumbai past-week = 23.

**Other feeds**

| Source | India | Median description | Truncated |
|---|---|---|---|
| Adzuna | good | 500 | every one |
| Jooble | good | `snippet`, truncated `...` | yes |
| RemoteOK | thin | 2,376 | none |
| Remotive | thin | 4,196 | none |
| JSearch (RapidAPI) | likely, **unverified** | full `job_description` | no — but **200 req/month** free |

**Hosting** (verified, then reverted)
- OpenNext Cloudflare adapter supports Next 16. Real build succeeded; wrangler
  dry-run: **1,301 KiB gzipped of a 3 MB free limit** — fits.
- But Cloudflare Free allows **10 ms CPU per request**, and the search route's
  filtering measured **10.20 ms at 900 jobs** — on the line, before JSON
  serialisation. Real risk.
- Vercel Hobby cron: **once per day only**, ±59 min. PRD §15 already designed around
  this, so it is not a blocker for Phase 4.
- Netlify free is **300 credits/month, hard limit, no overage** — the site stops.
  Worse failure mode than a quota.

---

## 7 · Where the project actually is

**Repo:** `D:\Akash\Personal Work\Claude Project\Job Shifter\job-sifter`
(the repo root *is* the Next app) → `github.com/AkashM010/job-shifter`.
PRD lives one level up: `../job-sifter-prd.md`, now at **v0.9**.

**Last commits:** `e92e560` Track applied jobs, cap overstated fit scores ·
`f3b1f27` Passphrase gate, multi-title search, deploy config.

**Stack:** Next 16.3.4, React 19.2.8, Tailwind 4, Turbopack. Node 22. Windows.
**102 tests** (`npm test`, node:test via tsx), lint and build clean.

### Shipped and working

- **Phase 1** — Adzuna search, cheap filters, rejected pile with reasons.
- **Phase 2** — resume upload → contact stripped in-browser → **one** Gemini call →
  editable profile (titles, summary, skills, years, seniority, locations) → search
  those titles → results ranked by AI fit score.
- Multi-title search, one request per title, merged on Adzuna id.
- Free-entry results-per-country; 18-call cap per search that explains itself.
- Screening gate above ~40 postings, with an editable subset size, batched so
  earlier scores survive.
- Paged results (25/page) and compact cards above 20 results.
- Applied tracking with timestamps and an Applied tab sorted newest-first.
- Passphrase gate — `APP_PASSPHRASE`, server-enforced, `/api/search` 401s without
  the httpOnly cookie.
- Both fit-score caps: seniority and title-only.

### Non-negotiables — verified, do not weaken

- The resume file is read in the browser and **never uploaded**. There is no server
  route that accepts one.
- Only a masked profile reaches Gemini. Verified on a production build: zero of
  `geminiKey`, name, surname, email, phone, resume line, employer appeared in any
  same-origin request. There are exactly **two** same-origin fetches in the codebase:
  `/api/search` and `/api/unlock`.
- The Gemini key lives in browser storage only. Adzuna keys are server-only and do
  not appear in any client chunk.
- The model name is config (`NEXT_PUBLIC_GEMINI_SCREENING_MODEL`, default
  `gemini-3.5-flash-lite`). **No daily ceiling is encoded anywhere** — Google no
  longer publishes one.

---

## 8 · Environment gotchas on this machine

- **Bash heredocs choke on JSX.** Writing `.tsx` via `cat > file <<'EOF'` failed with
  `unexpected EOF while looking for matching '`. Use the Write tool for components.
- **`/tmp` differs between Git Bash and Windows Python.** curl writing to `/tmp/x`
  then Python reading `/tmp/x` fails. Copy into the project dir, or use
  `cygpath -w`.
- **Intermittent connection resets** to external hosts (Adzuna, Google Fonts,
  urllib). Not a code fault. **Retry once before concluding anything.**
- **Next 16 rewrites `AGENTS.md` / `CLAUDE.md`** in the repo on `next dev`. Expected;
  leave it.
- **Killing a port on Windows:** use PowerShell `Get-NetTCPConnection -LocalPort N`
  then `Stop-Process`. `pkill` does not work.
- Dev server via `preview_start` with `.claude/launch.json` name `job-sifter`,
  port 3000.
- **React Compiler lint is strict.** It rejected `setState` in an effect, components
  defined during render, and a `useMemo` it could not preserve. Its complaints were
  correct every time — fix the pattern, do not suppress.
- `docx` is now an unused dependency (only parked code needs it). Left deliberately.

---

## 9 · Open, and what he is likely to raise next

1. **The job-source problem — the live one.** Adzuna's 500 chars mean requirements
   (years, degree) are usually invisible, so fit scores rest on a title plus an
   opening paragraph. He rejected RemoteOK/Remotive for thin India coverage. The
   only candidate left that has India *and* full text is **JSearch** (Google for
   Jobs aggregate, full `job_description`, 200 requests/month free).
   **The proposed shape, which he has not accepted yet:** keep Adzuna for cheap
   broad browsing, then use JSearch only to enrich the 3–4 jobs he is about to apply
   to, and re-score those properly. Unverified: India coverage quality, and whether
   a title+company lookup reliably finds the right posting. Both need a free key.
   He said *"lets push with what we have"* — so this is parked, not dead.
2. **Vercel deploy.** He pushed the code. Whether the Vercel project exists and the
   three env vars are set is unknown — ask. `DEPLOY.md` has the steps.
   ⚠️ `APP_PASSPHRASE` unset on Vercel means **no gate and an open URL**. It is read
   per request, so a redeploy is enough to fix.
3. **He asked where to see the prompts and I offered a "Show the exact prompt"
   disclosure on a scored card.** He did not answer. Small, and consistent with
   everything else being auditable.
4. **Section headings are read-only** in the parked preview, so the ATS report tells
   you to rename `KEY PROJECTS` → `PROJECTS` and gives you no way to do it. Only
   matters if the ATS work is revived.
5. Phase 3 (hosting, magic-link sign-in, server history) and Phase 4 (tailoring,
   Telegram) are untouched.

---

## 10 · What I would do differently

- **Wait, then re-check, before reporting anything as broken.** Four false alarms
  this session, all from reading state too early.
- **Assert every scripted edit**, then confirm in the DOM. One silent `replace`
  produced a false claim.
- **Measure the thing rather than reason about it.** The measurements — 500-char
  cap, 344→1 on ANDed keywords, 10.20 ms CPU, 1,301 KiB worker, the 403 — each
  settled an argument that would otherwise have been a guess. He rewards this.
- **State the cost of a button before offering it**, in the units that hurt: AI
  requests and minutes, not just API calls.
- **Lead with the trade, not the implementation**, whenever the choice is his.
