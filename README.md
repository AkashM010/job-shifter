# Job Sifter — Phases 1, 2 and 3

Upload your resume, the app works out which job titles suit you, then it searches
and ranks jobs by how well each one fits — with a full account of what was filtered out
and why.

Your name, email and phone number never leave your browser.

Runs on your own machine, or on Vercel with accounts — see [DEPLOY.md](DEPLOY.md) and
[SUPABASE.md](SUPABASE.md). Sign-in is a magic link with public signup switched off, which is
the whole of the access control: a stranger who finds the URL types an email and gets nothing,
because no account exists for it.

**With no Supabase project configured the app runs exactly as it did in phase 2** — no sign-in,
everything in the browser. That is deliberate, so a checkout still starts and still explains
itself.

Your profile, saved jobs and history follow your account. **Your name, phone number and Google
AI key never do** — those stay on the device you are using, and there is no column for them in
the database.

## Run it

```bash
npm install --prefix job-sifter && npm run dev --prefix job-sifter
```

Then open <http://localhost:3000>.

## The one thing you have to set up

Adzuna is the job source. Register once — everyone using the tool shares this key (PRD §08),
so your friends never see it.

1. Sign up at <https://developer.adzuna.com/signup> (free, no card).
2. Copy the **Application ID** and **Application Key**.
3. Put them in `job-sifter/.env.local`:

   ```
   ADZUNA_APP_ID=your_app_id
   ADZUNA_APP_KEY=your_app_key
   ```

4. Restart the dev server.

The free plan is roughly **1,000 calls a month — about 33 a day**, shared across everyone.
One country × one page of 50 results = one call. The form shows the cost before you search.

The Google AI key is different: **each person supplies their own**, from inside the app, and it
never leaves their browser. There is no server route that receives it.

## How it works

### 1 · Connect your Google AI key

Free from [AI Studio](https://aistudio.google.com/app/apikey), about two minutes, no card.
**Test key** makes a real call to the exact model the app uses, so an unavailable model
surfaces during setup rather than mid-search. If that model is ever retired, the app falls
back to the next one up and carries on.

Saved in your browser only. It spends your allowance, not a shared pool.

### 2 · Upload your resume

Read here in the browser and never uploaded. Then:

1. **Your contact block is stripped** — name, email, phone, address, links — by regex, on
   your device. It stays in browser storage. Nothing else happens to it.
2. **One AI request** reads what's left and proposes a profile.
3. **You correct it.** Job titles and skills are removable chips; summary, years, seniority,
   locations and work preference are plain fields. The AI proposes, you decide.

Most people don't know the full range of titles their experience qualifies them for, so the
model is asked for adjacent roles too — not only ones you've already held.

**Uploading is never a dead end.** No key, a failed call, an exhausted allowance, a scanned
PDF — in every case the same fields appear empty with a plain explanation, and you type them
in. There's an *"Or type it in yourself"* route that skips the upload entirely.

### 3 · Search and fit scoring

Your job titles appear as one-click chips on the search box, plus a **Search all N titles**
button that runs one request per title and merges the results.

> **Why one request per title, not one box with several?** Adzuna ANDs the words in a single
> `what`. Measured live: `QA Analyst` returned **344** results; `QA Analyst Automation Tester`
> returned **1**. Its `what_or` parameter is no better — it ORs individual *words*, so those two
> titles returned **49,324** results. Separate requests are the only correct way.

**How duplicates are handled**, because getting this wrong silently costs you a job:

| Tier | What it does | Reported? |
|---|---|---|
| **Exact** | Same Adzuna id under several titles → merged into one | No — nothing was lost |
| **Fallible** | *Different* ids sharing title, employer and city → set aside | **Yes**, in the rejected pile |

The exact tier keys on Adzuna's id and nothing else. It has to: the same posting comes back with
*different* title markup per search (Adzuna wraps matched terms in `<strong>`) and a different
`redirect_url` (per-request tracking token). On a live two-title search, 3 postings appeared in
both and **not one** had a matching raw title or URL — matching on either would have missed all
three.

The fallible tier is a *guess* that two records describe one job. On the same live search it
touched 5 of 97, and not all were plainly reposts. So every one is listed with its reason and a
link, and the wording admits it: *"may be a repost, or may be a second opening, so check both."*

A posting that matched several of your titles carries a badge saying so — a role sitting across
several things you can do is usually a better fit.

Cheap filters run first, AI second — that ordering is the whole trick. Only postings that passed the free checks are
worth an allowance on, and a posting with too little text to judge is skipped without
spending a request at all.

Each result gets a fit score out of 100, one sentence on why, and the specific strengths and
gaps behind it. Results rank by fit.

**Results per country is a free number, and it's your cheapest lever.** Adzuna honours anything
up to 50 exactly (asked for 10, got 10) and silently caps above it (asked for 200, got 50). So:

| You type | You get | API calls |
|---|---|---|
| 12 | **exactly 12** | 1 |
| 50 | 50 | 1 |
| 120 | 150 — rounded up to whole pages | 3 |

Under 50 costs the same single call as 50 does, but leaves far less for the AI to score. Setting
20 instead of 50 turns a five-title search from ~200 postings into ~80 — from 16 minutes of
scoring down to about 6, for free.

**Two things cap a fit score, enforced in code.** A prompt is a request; models drift, so both
are clamped after the model answers:

- **Seniority.** If the posting states a minimum and you are short, the score is capped — 65 for
  1–2 years short, 45 for 3–5, 25 for 6+ — and the gap is named. A posting that states no
  minimum is never capped; silence is not a requirement.
- **Title-only scores.** Measured on a real posting: *Quality Automation Engineer Level 2b* at
  Costco returned 500 characters of *"About Costco Wholesale: a multi-billion-dollar global
  retailer…"* — company blurb, no duties, no requirements. It scored **85 on the job title
  alone**, while the real advert wanted 8+ years. Large employers open this way often, so any
  score built on boilerplate is now capped at **50** and badged **"Scored on title only"**.

**Mark what you applied to.** Press **Mark applied** on a job and it turns green, gains an
"Applied 2 hours ago" badge, and joins the **Applied** tab — sorted newest-first, so the top row
is where you stopped. The mark survives new searches and browser restarts, so coming back a day
later you can see exactly how far you got. Stored per browser like everything else.

**A refresh no longer throws the search away.** Results and fit scores are kept in browser
storage, so reloading the page brings back exactly what was on it — the same postings, the same
scores, filtered the same way. A restored list says so, and says how old it is:

> Showing **QA Engineer** from 12 minutes ago — kept so a refresh does not spend the API calls
> or the scoring time again. Search again for newer postings.

The reason this matters is cost. Those postings spent part of a ~33-a-day allowance shared by
everyone, and scoring 200 of them is a quarter of an hour of AI time that has to be spent again
from scratch. Previously all of it lived in page memory and vanished silently on F5.

Two things go with it:

- **Scores are dated against your profile.** A fit of 78 judged when you said two years is not a
  fit of 78 once you say five. Each stored run remembers the exact profile text the model was
  given, and if you have edited yours since, the scores are still shown — they were paid for —
  but labelled *"judged against the earlier version of your profile"*. Same rule as the degree
  badge: data that no longer applies must never render as data that does.
- **Scoring in progress warns before you leave.** Scores flush to storage every 10 results, so a
  reload mid-run loses at most ten — but it abandons the run, and the remaining minutes have to
  be spent again. The browser asks first.

If a search is too large for your browser's storage quota, it says so plainly rather than
failing quietly: *"This search was too large for your browser to keep, so a refresh will lose
it."* Everything else keeps working.

Phase 3 moves this to the server (PRD §16), where it also survives clearing browser data and
works across devices. The shape stored here is already the shape that moves.

**A posting counts as "seen" when the *next* search runs, not when this one lands.** That
ordering is load-bearing. Marking on arrival put postings into your history before you had read
one, so a reload followed by the same search came back empty — every posting filtered as
*already seen*, with the API calls spent anyway and nothing on screen explaining why.

**One button shape, defined once.** The same seven-utility string had been pasted at eight call
sites and each copy had drifted: Hide had lost its border, one control had become an underlined
link, another had lost its weight. Shape now lives in `.btn` in `globals.css`; only *colour*
varies at the call site, because colour carries meaning — `hover:border-good` on Mark applied,
`border-bad bg-bad-soft` on a pressed Unhide. Inline links inside a sentence stay links.

**Every list starts collapsed.** A collapsed card is the job's identity and nothing else —
title, employer, place, fit score, and the badge row with the degree verdict in it. **Show
more** on the card adds the verdict sentence, the strengths and gaps, and the advert. **Show
details** in the toolbar opens the whole page; a card you opened on its own stays open
regardless.

Measured on a real posting at 1280px: **332px open, 156px collapsed — 53% of the list back.**

There is one expansion control per card. An earlier version had **More** for the card and
**Show more** for the text, which is two buttons for one question; two attempts before that
trimmed the *description* instead — first to 260 characters, then to two clamped lines — and
neither made the list scannable, because a card is mostly header and trimming the text saved a
fifth of it.

**Hiding is visible and reversible, and has its own tab.** There are three things you can do to
a posting — save it, mark it applied, hide it — and until now only two of them had a list
behind them. **Hidden** is the third: everything you have ever hidden, newest first, each card
with **Unhide** on it, plus **Unhide all**. Hiding was previously a one-way door — the store
kept ids and no posting, so a job hidden last week could be filtered out for good with nowhere
to go and look at it.

A hidden posting also appears in the filtered list of any search that returns it, with **Unhide**
there too — the way back lives where the job is, not on the card that just disappeared. In
**Saved** and **Applied** the card stays put, badged *Hidden from matches*: hiding a job must
not erase the record of having applied to it. Previously Hide did nothing visible at all in
those two tabs — it wrote the hide and left the card exactly as it was.

*Ids hidden before this change still filter, and move into the new store the first time you
hide or unhide that job again.*

**Density and paging are separate controls.** They used to be one: the **Show details** toggle
lived inside the pager, which only appears above 25 results — so a list of 20 to 25 collapsed
every card and then offered no way to open them again. The toolbar now appears for any list,
because cards start collapsed at any length.

**Long pages have a jump control.** A small ↑/↓ pair sits in the bottom-right once the page is
long enough to be worth jumping, and each arrow disappears once you are already at that end. A
control that does nothing is worse than no control.

**Long lists are paged.** Above 25 results the list pages, with Previous/Next and a
"Showing 26–50 of 196" counter top and bottom.

**Scoring a big pile is your call.** Five titles returns ~200 postings, and Google's free tier
allows about 15 AI requests a minute — so scoring all of them is ~16 minutes and ~200 requests.
The rate limit is the wall, not our concurrency, so that cannot be made faster, only made a
choice. Above ~40 postings the app stops and shows the real numbers first:

> 196 postings passed the free filters. Scoring them all would take about 16 minutes and 196 AI
> requests.
> **[Score the newest 40 ~3 min] [40] [Score the remaining 196 ~16 min] [Don't score]**

**Scoring is in batches.** Score 40, and the box comes back saying *"156 postings still unscored,
after the 40 you have already done"* — earlier scores are kept, and nothing is re-scored. Stopping
mid-run keeps everything scored so far too.

**"Newest" means most recently posted**, not best. The list is ordered by date until it is scored,
so a strong match posted three weeks ago sits outside any subset you pick — the box says so. The
count is editable; 40 is only a starting point.

## What is sent to Google, exactly

Twice, and only twice.

**Once, when you upload** — your resume text with the name, email, phone and links already
replaced by placeholders on your device:

```
[email] | [phone]
SUMMARY
QA engineer with 2 years across POS, ERP, Odoo and healthcare platforms...
EXPERIENCE
Junior Software Tester | Techmatic Systems India Pvt | Jun 2024 - Present
```

**Then, with each job it scores** — your profile, and nothing more:

```
Experience: 2 years Junior
Target roles: QA Engineer; Automation Test Engineer; Software Tester
Skills: Playwright, Selenium, TypeScript, Java, Jira, Odoo
You test POS, ERP and healthcare platforms end to end...
```

**Both are shown in the app, in full** — not described, shown. Open *"Exactly what the AI is
sent about you"* in the profile panel and you get the actual bytes of each request, including
the whole resume text with its `[name]`, `[email]` and `[phone]` markers where your details
used to be.

That matters because the second payload is built from fields you can already see and edit, so
showing only it would be evidence of nothing. The resume text is the larger and more sensitive
of the two, and it is the one worth reading.

This is enforced in code, not in a prompt. Identifiers are removed globally — a name in a
footer, an email inside an achievement line — then the result is **re-checked**, and if
anything identifying survives the request is **refused rather than sent**. The fields are
editable, so the check runs on what you typed too, not just on what the model wrote.

Employer names are deliberately *not* stripped: a company is not your personal data, it's
published on every job board, and it helps the model judge seniority and domain.

## The degree read — a label, not a filter

The constraint the tool exists for, and the part where being honest matters most.

| Badge | Means |
|---|---|
| No degree needed | The text says so outright |
| Experience accepted | A degree is named, but experience is offered instead |
| Degree preferred | A soft mention — wanted, not demanded |
| Degree required | Tied to *required*, *mandatory*, *must have*, or a labelled eligibility field |
| Education mentioned | Comes up, but not in a way that settles anything |
| **Not stated — check posting** | No education wording in the text we have |

**"Not stated" is not "no degree needed",** and it is never coloured as though it were. Adzuna
returns the first 500 characters of an advert; Indian postings state B.E./B.Tech well past
that. Across fifty live listings, **98% were unjudgeable**. Silence is a fact about the
snippet, not about the job.

So the degree is a **label on every result**, and only **"Degree required"** can filter —
because it is a positive finding, trustworthy when it fires. Hiding those is off by default,
and no verdict based on an absence can ever hide a job.

Two readers produce these: a free pattern match on every posting, and the AI where it commits
to an answer. The badge tooltip says which one spoke.

## Never let missing data look like data that passed

Every active filter reports what it could test, what it removed, and what was shown untested:

> 38 of 50 didn't state a salary and are shown regardless. Of the 12 that did, 4 were below
> your floor.
>
> No posting stated a salary, so your ₹8,00,000 floor didn't apply.

Those two look identical on screen if you only print the result count, and they mean opposite
things. The same rule covers remote-only, company exclusions and the degree filter.

## What the first real search found

Phase 1 existed to answer whether the job data is good enough to build on. One live search —
`support engineer`, India, past month, 50 results — answered it, and it changed phase 2.

**Adzuna truncates every description to 500 characters**: min 499, median 500, max 500, every
one cut off mid-sentence. Degree verdicts came back 44 not stated, 5 unclear, 1 required —
**98% unjudgeable**. And **no salary on any of the 50**; Adzuna carries pay data for the UK and
US but returned none for India.

That is why the AI scores fit rather than education. Measured the same day:

| Source | Median description | Truncated |
|---|---|---|
| Adzuna | 500 chars | all of them |
| RemoteOK | 2,376 chars | none |
| Remotive | 4,196 chars | none |

The degree filter works on feeds that return whole adverts. Adding RemoteOK and Remotive
(both free, both keyless) is the next real decision.

## Three other judgement calls

**A salary Adzuna guessed never rejects a job.** It predicts pay when the employer stated none.
Only a *stated* salary can fail your floor; everything else is kept and labelled.

**A salary range is judged on its top.** A ₹6–10L posting clears a ₹8L floor.

**"Remote" is matched as a phrase, never as a bare word.** `Remote Desktop Support Engineer` is
an on-site job.

## Model and quota

The model is a config value, never hardcoded — Google ships a new generation every few months.
Override without touching code:

```
NEXT_PUBLIC_GEMINI_SCREENING_MODEL=gemini-3.5-flash-lite
NEXT_PUBLIC_GEMINI_FALLBACK_MODEL=gemini-3.6-flash
```

**No daily ceiling is encoded anywhere.** Google no longer publishes a fixed limits table, so
the app paces itself below ~15 requests/minute, handles running out when the API says so —
*"Checked 60 of 140 postings before your free allowance ran out"* — and links to AI Studio,
which is the only accurate figure.

## Accounts, and what the database holds

| On the server | Never leaves your device |
|---|---|
| Job titles, skills, summary, years, seniority | Name, email, phone, address, links |
| Your resume text, contact block already stripped | Your Google AI (Gemini) key |
| Saved, applied and hidden jobs | |
| Search history — job ids only | |
| Search settings and dealbreakers | |

The contact block is absent because **nothing in the app reads it** — it is pulled out of the
resume only so it can be removed — so a column for it would add the only genuinely sensitive
rows in the database and buy nothing. That split is enforced by `toAccountProfile`, which names
every field that travels rather than spreading an object, and by a test asserting no contact
*value* survives it, not merely no field called `phone`.

**The resume text is stored, and the upload screen says so before you upload.** Phase 4
tailoring needs it, and without it a second device can do nothing until you find the file again.

**Two things are per device, by design, and the app says so rather than letting you find out.**
Sign in on your phone and your profile is there but your Gemini key is not — so the key screen
reads *"Welcome back. Your profile is here — paste your Google AI key to start searching"* with
the box right there, not the setup walkthrough of a tool you have already set up. Your contact
details are per device too; nothing uses them, so their absence needs no interface, only to not
look like a fault.

**Signing in for the first time with phase 2 data in your browser asks before doing anything.**
An empty account and a full browser is the one case where either side could silently destroy
the other, so it offers to carry it over and says what each button does. *Start fresh* copies
nothing and deletes nothing.

### Your own Adzuna key — optional, behind Advanced

Everyone shares one Adzuna allowance of about 33 searches a day. You can register your own and
use it instead, and the results line says which allowance each search spent.

It sits behind a collapsed **Advanced** section whose first sentence says you do not need it.
That placement is the point: Adzuna's signup runs an invisible robot check that fails without
saying so and asks for an "organisation website" a job-seeker does not have, so a friend who
thinks it is a required step gets stuck on somebody else's form and stops. Unlike the Gemini
key this one is stored on your account, because Adzuna is called from our server — and the app
never sends the value back to a page, only whether one exists.

## Tests

```bash
npm test --prefix job-sifter
```

130 tests over the parts that decide whether this works and whether it is honest: the cheap
filters, the Adzuna field mapping, merging the same posting found under several titles, the
degree read, PDF column detection, contact stripping and the leak guard, profile extraction,
the Gemini failure handling, whether stored fit scores still match your profile, how a
restored search is dated, the countdown shown while Google is slow, and — the phase 3 one
that matters — that no contact detail survives the boundary between this browser and your
account. All run against stubs: no credentials, no API calls, no database.

## Not in this build

**Parked, not deleted** — the ATS format check, the labelled bullet preview and the clean
`.docx` rebuild live in `src/parked/ats` with a README explaining why and what re-wiring them
costs. They serve PRD §10 and phase 4 tailoring, and chasing bullet-level parser accuracy for
them is what pushed the tool towards "your resume must be formatted our way".

Also out: per-job tailoring and cover letters (phase 4), accounts, hosting, Supabase and
Telegram (phases 3–4), and the RemoteOK/Remotive sources.

## Layout

```
src/
  app/
    api/search/route.ts     Adzuna calls + cheap filters. The only server code.
  components/
    JobSifter.tsx           State, search, browser-side filters, screening
    SearchForm.tsx          Inputs, country chips, per-country salary floors
    JobCard.tsx             One result: fit score, degree label, reasons
    SearchQuality.tsx       Degree breakdown + what each filter actually did
    ScreeningStatus.tsx     Progress, skips, and running out gracefully
    RejectedPile.tsx        What was filtered, and why
    RestoredRun.tsx         Dates a search kept across a refresh, and its scores
    ScrollNav.tsx           Jump to the top or bottom of a long page
    profile/                Upload, editable profile fields
    gemini/KeyPanel.tsx     Key setup and Test key
  lib/
    adzuna.ts               Fetch + normalise + remote detection
    degree.ts               The free degree read (§09)
    filters.ts              The cheap filters (§05 step 3)
    noop.ts                 What each filter could test, removed, left untested
    storage.ts              localStorage as an external store, incl. the last search
    resume/parse.ts         PDF/DOCX to text, column-aware
    profile/                contact stripping · AI extraction · masked profile
    gemini/                 config · client · screen · run
  parked/                   Built, working, deliberately unwired. See its README.
```
