# Supabase setup — everything you have to do by hand

Nine steps. Do them in this order: step 4 needs accounts from step 3, and step 6
is the one that decides whether your friends can sign in at all.

Everything here is manual on purpose. Creating the project and the accounts is
your job, not the app's — there is deliberately no code path that can create an
account, and that is the entire access control story.

**Until step 7, the deployed app runs exactly as it did in phase 2** — no
sign-in, everything in the browser. That is intentional, so a checkout with no
Supabase environment still starts and still explains itself.

Budget about 30 minutes.

---

## 1 · Create the project

1. [supabase.com](https://supabase.com) → sign in → **New project**
2. **Name**: `job-sifter`
3. **Database password**: generate one and save it in your password manager. You
   will not need it for this app, but losing it is annoying later.
4. **Region**: **South Asia (Mumbai) · `ap-south-1`**. Every query crosses it.
5. **Plan**: Free

Wait ~2 minutes for it to provision.

### The Security checkboxes on the creation form

Three of them, and they sound alike. Set them like this:

| Checkbox | Set to | Why |
|---|---|---|
| **Enable Data API** | ✅ **CHECKED** | **The app does not work without this.** It is what `supabase-js` talks to. If it is off, every query fails and there is nothing you can do in the app. |
| **Automatically expose new tables** | ☐ **UNCHECKED** | Supabase recommends off, and `0001_phase3.sql` grants `authenticated` exactly what it needs and revokes `anon`. Leaving it on would hand privileges to roles that should not have them. |
| **Enable automatic RLS** | ✅ **CHECKED** | An event trigger that turns RLS on for every future table in `public`. The migration already does this per table, so this is a safety net for a table somebody adds later and forgets — belt and braces, and it cannot conflict: enabling RLS twice is a no-op. |

**Advanced configuration → Postgres Type: leave on `Postgres (DEFAULT)`.**
OrioleDB is marked ALPHA and "not recommended for production workloads", and
**this one cannot be changed after the project is created.**

> **The one that would have bitten us.** Supabase stopped auto-granting new
> public tables to the API roles: opt-in 28 April 2026, default for new projects
> **30 May 2026**, forced on existing projects 30 October 2026 — and unchecking
> "Automatically expose new tables" opts you in immediately. Either way, a
> project set up today starts with tables RLS protects perfectly and the app
> cannot read at all.
>
> That failure is quieter than a leak and nastier: every query succeeds and
> returns nothing, so the app shows an empty account with no error anywhere. The
> migration grants `select, insert, update, delete` to `authenticated`, revokes
> everything from `anon` — nothing queries before sign-in — and refuses to finish
> if any table is unreadable.
>
> `service_role` appears nowhere in this project. It bypasses RLS entirely.

If you have already created the project with different settings, none of it is
fatal: **Enable automatic RLS** and table exposure can both be changed afterwards
under **Authentication → Policies** and per table, and the migration is explicit
regardless. Only Postgres Type is permanent.

---

## 2 · Run the schema

1. Open the file `job-sifter/supabase/migrations/0001_phase3.sql` **in your
   editor**, select all of it, copy.
2. Supabase → **SQL Editor** → **New query** → paste → **Run**.

> **Paste the file's CONTENTS, not its path.** Pasting the path gives
> `ERROR: 42601: syntax error at or near "supabase"` — Postgres tried to run the
> filename as SQL. Nothing executes when that happens, so there is nothing to
> clean up: open the file, copy what is inside it, run again.
>
> The first line you paste should be
> `-- Job Sifter — phase 3 schema (PRD §16)` and the last should be `end $$;`.
> It is 226 lines.

Six tables. **Each one has RLS enabled and its owner-only policy created in the
same block as the table itself**, never in a pass at the end — a script that
fails halfway then leaves locked tables rather than open ones, and a table with
RLS on but no policy denies everyone, so even that instant fails closed.

It also grants `authenticated`, revokes `anon`, adds a trigger so each new
account gets its profile and settings rows, and backfills any accounts that
already exist.

It ends with two loud refusals: one if any table has RLS off, one if any table
is unreadable by `authenticated`. A schema that is 90% right is the dangerous
kind, because it looks finished.

**Success looks like `Success. No rows returned`.**

That is genuinely the pass signal, and it is worth knowing why it looks like
nothing happened. The script reports success with `raise notice`, and the
Supabase SQL editor does not display notices — but it *does* display errors, and
the script raises an exception on any failure. So silence means every assertion
passed.

If you see an error instead, stop. Do not continue with a half-applied schema —
fix what it names and run the whole file again. It is safe to re-run.

**Then confirm it with rows you can actually see** — see step 4b.

---

## 3 · Create the accounts by hand

**Authentication → Users → Add user → Create new user**, once per person:

- **Email**: their address
- **Password**: leave blank or type anything — it is never used, there is no
  password login
- **Auto Confirm User**: **ON** ← without this they cannot sign in

Create **at least two** now, including your own — step 4 needs two to test with.

Removing someone later is deleting their row here. Their data goes with it
(`on delete cascade`).

---

## 4 · Prove the security works

Open `job-sifter/supabase/migrations/0002_verify_rls.sql`, copy its **contents**,
then **SQL Editor** → **New query** → paste → **Run**. 103 lines, starting
`-- Prove row level security actually works.`

**Success looks like `Success. No rows returned`** — same reason as step 2: the
pass message is a notice, which the editor hides, while a leak raises an
exception, which it shows.

Any leak raises an exception naming the table. Nothing is changed — the whole
thing runs in a transaction that rolls back, canary row included.

### 4b · See it, rather than trusting silence

"No news is good news" is a poor way to confirm security. Run
`job-sifter/supabase/status.sql` — read-only, changes nothing — and it returns
three result sets you can read:

**1 · Each table.** Want every row to say:

| rls_on | policies | authenticated_can_read | anon_can_read |
|---|---|---|---|
| `true` | `1` | `true` | **`false`** |

`anon_can_read` must be **false**. Nothing in this app queries a table before
sign-in, so a role that never needs access should not have it.

**2 · Each account.** One row per person, `confirmed` **true**, `profile_rows`
and `settings_rows` both `1`. A `confirmed` of false means Auto Confirm was off
when you created them — they will not be able to sign in.

**3 · Columns that could hold anything identifying.** Want **zero rows**. This
is PRD §07 as a query: no column for a name, email, phone, address, link or
Gemini key exists anywhere in the schema, so the promise holds because there is
nowhere to put them, not because we remember not to.

> **Why a script and not a look at the Table Editor.** The SQL editor connects
> as the table *owner*, and an owner bypasses row level security. So
> `select * from profiles` there returns every row whether or not RLS works, and
> returns it reassuringly. The script switches to the `authenticated` role
> carrying another account's id — the same thing a browser is — before it reads
> anything. That is the only test that means something.
>
> It checks three separate failures: reading another account's row returns
> **nothing rather than an error** (an error would confirm the row exists); an
> *unfiltered* select returns only your own rows (a policy that only works when
> the query happens to filter by `user_id` is not a policy); and writing onto
> another account is refused (read protection without write protection would let
> anyone overwrite someone's profile).
>
> You can also glance at **Table Editor** — each table should show **RLS
> enabled** — but treat that as a glance, not as the test.

---

## 5 · Turn public signup off, and set the URLs

### 5a · Signup off

These live on **two different screens**. Go to **Authentication → Sign In /
Providers**, and do both.

**Screen 1 — the "User Signups" panel on that page:**

| Setting | Set to | Why |
|---|---|---|
| **Allow new users to sign up** | **OFF** | The whole of the access control. |
| **Allow anonymous sign-ins** | **OFF** | Would hand a signed-in session to anyone who opened the URL, no email needed — straight past the door signup is locking. Off by default; confirm it. |
| Allow manual linking | OFF | Unused. |
| **Confirm email** | **ON** | |

Press **Save changes**.

**Screen 2 — click the `Email` provider row to open its panel:**

| Setting | Set to |
|---|---|
| **Enable email provider** | **ON** |
| Secure email change | ON |
| Email OTP expiration | `3600` (one hour) is fine — it matches what the app tells people |

Everything else in that panel is about **passwords**, and this app has none:
minimum length, password requirements, secure password change, leaked-password
checks. Ignore all of it. `Email OTP length` only applies to the six-digit-code
flow, which we do not use — we send links.

Press **Save** if anything changed. A greyed-out Save means nothing needed
changing, which is fine.

**Why signup off is enough.** With it off, a stranger who finds the URL types an
email and gets nothing back, because no account exists for it. No allowlist
table, no invite codes, no gating code to write or get wrong. Turning it back on
later is how this would go public — nothing is built for that now.

**Why anonymous sign-ins matter here.** They are a separate door. An anonymous
sign-in creates a real row in `auth.users` with the `authenticated` role, so that
session would pass every check in this app — row level security included, since
RLS answers "is this your row", not "who are you". It would get its own profile
and settings rows from the trigger and could spend the shared Adzuna allowance.
Signup being off does not close it. It must be off too.

### 5b · Redirect URLs

**Authentication → URL Configuration**:

| Field | Value |
|---|---|
| **Site URL** | `https://<your-project>.vercel.app` |
| **Redirect URLs** | `https://<your-project>.vercel.app/auth/callback` |
| | `http://localhost:3000/auth/callback` |
| | `https://<your-project>-*.vercel.app/auth/callback` |

Add all three. The third covers Vercel preview deploys, which get a new
hostname per push.

> **Add localhost now or you will debug this later.** A magic link landing on a
> URL not in this list is rejected, and what reaches the user reads as *"this
> link expired"* — confusing, and pointing at the wrong problem entirely.

---

## 6 · Email — the step that actually decides whether this works

**Supabase's built-in email service sends 2 messages per hour, across the whole
project.** Not per user. Two.

Five friends signing in on the same evening is five magic links, so three of them
get nothing and no explanation. Supabase says plainly that the built-in sender is
for testing and carries no delivery guarantee. **Custom SMTP is not optional.**
Setting one up also raises the auth limit from 2/hour to 30/hour.

### 6a · Get an app password from Google

**We use Gmail's own SMTP.** For five people it beats a transactional provider on
every axis that matters here:

| | Gmail SMTP | Brevo / Resend |
|---|---|---|
| Extra account to create | **none** | one |
| Phone number to a third party | **no** | Brevo demands one before issuing a key |
| Daily limit | **500 recipients** | 300/day (Brevo free) |
| Deliverability from your gmail address | **proper — Google signs it** | mediocre |

That last row is the real argument, and it is easy to get backwards. Sending *as*
`you@gmail.com` *through Google* is correctly signed. Sending as that same
address through a relay is not, because the relay does not own `gmail.com` — which
is exactly what Brevo's *"DKIM: Default"* and *"DMARC: freemail domain is not
recommended"* warnings are telling you.

**Steps:**

1. **Google Account → Security → 2-Step Verification** — must be on. App
   passwords do not exist without it.
2. **Security → App passwords**
   ([myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords))
   → name it `Job Sifter` → **Create**
3. Copy the **16 characters** it shows. Shown once. Spaces in it do not matter.

> Google retired plain-password SMTP login in 2022, so an app password is the
> only way in short of full OAuth. It is scoped to sending mail and can be
> revoked from that same page without touching your Google password.

### 6b · Put it into Supabase

**Authentication → Emails → SMTP Settings** → **Enable custom SMTP**.

> It is under **Authentication**, not Project Settings — Project Settings →
> General has no SMTP section and is the easy wrong turn. Direct URL:
> `https://supabase.com/dashboard/project/<project-id>/auth/smtp`

| Field | Value |
|---|---|
| Sender email | your Gmail address |
| Sender name | `Job Sifter` |
| Host | `smtp.gmail.com` |
| Port | `587` |
| Username | the same Gmail address |
| Password | the 16-character app password — **not** your Google password |
| Minimum interval between emails | `60` seconds |

**Save**, then **Authentication → Rate Limits** and raise **emails per hour** —
`30` is plenty for five people.

**The trade, stated plainly:** replies land in your personal inbox, and 500 a day
is Gmail's ceiling. This does not scale past friends — the same thing §14 of the
PRD says about the whole free stack. If it ever needs to, move to a real
transactional provider with a domain you own.

<details>
<summary><strong>If you would rather not use your personal Google account</strong></summary>

Brevo is the fallback: free, 300 emails/day, and it will verify a single sender
address so you do not need a domain. Two things to expect:

- It **requires phone verification** before it will issue an SMTP key.
- Its signup demands an "Organization name" and a "Website", both required and
  neither verified. Put anything in the first and tick **"I don't have a
  website"** for the second. Worth noticing that this is the same wall PRD §08
  describes on Adzuna's signup.

Then: **Senders, Domains & Dedicated IPs → Senders → Add a sender**, verify by
clicking the link it emails you — Brevo refuses to relay from an unverified
sender. Then **Settings → SMTP & API → SMTP → Generate a new SMTP key**, copy it
(shown once), and note the **Login** on that page.

In 6b use host `smtp-relay.brevo.com`, port `587`, username the Brevo Login,
password the SMTP key. Expect the DKIM and DMARC warnings described above; mail
still sends, it is just likelier to land in spam.

</details>

### 6c · Fix the email wording

The default template says **"Confirm your signup"**, which is wrong here and
actively misleading: nobody is signing up, signup is switched off, and a message
about confirming an account you did not create reads like phishing.

**Authentication → Emails → Templates → Magic Link.**

**Subject:**

```
Your Job Sifter sign-in link
```

**Body** — paste this exactly, `{{ .SiteURL }}` and `{{ .TokenHash }}` included:

```html
<h2>Sign in to Job Sifter</h2>
<p>Press the link below to sign in. It works once and expires in an hour.</p>
<p><a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=magiclink">Sign in to Job Sifter</a></p>
<p>If you did not ask for this, ignore it — nothing happens until the link is used.</p>
```

Save.

> **⚠ Do NOT use `{{ .ConfirmationURL }}`, which is what the default template
> contains.** It is the single most confusing failure in this whole setup, and
> this project hit it on its first real sign-in.
>
> `ConfirmationURL` points at Supabase's own `/auth/v1/verify`, which answers by
> putting the result in the URL **fragment** — `#access_token=…` when it works,
> `#error=…` when it does not. **A fragment is never sent to a server.** So a
> server-rendered app like this one receives an empty query string, renders the
> signed-out page, and the browser sits there holding either a perfectly good
> session or a perfectly good explanation in a part of the URL that nothing is
> reading. What you see is the sign-in screen again, with no error, having done
> everything right.
>
> `{{ .TokenHash }}` pointed at our own route fixes it: the token arrives in the
> query string, `/auth/callback` verifies it **on the server** with
> `verifyOtp`, and the session is written as a cookie the way every other
> request expects to find it.
>
> The route accepts `?code=` as well, so an older link that is already in
> somebody's inbox still works, and the sign-in screen now reads a fragment
> error and explains it rather than shrugging.

> **"Works once and expires in an hour" has to stay true.** It matches the
> app's own sign-in screen and the `Email OTP expiration` of 3600 seconds from
> step 5a. If you ever change that number, change these words with it — a
> promise the product quietly breaks is worse than no promise.

### 6d · Send yourself one

**Authentication → Users → your own row → ⋯ → Send magic link.**

It should arrive within a minute.

- **Check the spam folder** before concluding anything. A first send from a new
  configuration often lands there once; marking it "not spam" settles it.
- **Nothing at all?** Look in your Gmail **Sent** folder. If the message is
  there, Supabase and Google are both fine and it is a delivery problem at the
  far end. If it is not, the app password or the host/port in 6b is wrong.
- **Do not click the link yet.** Until step 7 the app has no Supabase
  configuration, so the link has nowhere to land. Getting the email is the whole
  test here.

---

## 7 · Environment variables

**Project Settings → API** (or **API Keys**) — copy two values:

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the **Publishable key** — starts `sb_publishable_` |

> **"Publishable key" is the new name for the anon key.** Supabase renamed them:
> `anon` → **Publishable** (`sb_publishable_…`), `service_role` → **Secret**
> (`sb_secret_…`), with the legacy JWT-shaped keys deprecated by the end of 2026.
> The new format is a drop-in — any version of the client libraries accepts it
> with no code change — so take the Publishable one even if a legacy `anon` key
> is still listed.
>
> Our environment variable keeps the name `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
> because a variable name is just a label and renaming it buys nothing but a
> chance to mistype it. The value goes in the same place either way.
>
> Supabase's own description of that key is the argument this project already
> made: *"safe to use in a browser if you have enabled Row Level Security for
> your tables and configured policies."* Both are true here, and step 4 proved
> it rather than assuming it.

Put both in **Vercel → Settings → Environment Variables**, ticking **all three**
environments, and in `job-sifter/.env.local` for local work.

`NEXT_PUBLIC_` means both are visible in the browser. That is correct and safe:
the publishable key grants nothing on its own, because every table denies access
until RLS matches a row to the signed-in user.

> **Never put the `service_role` / Secret key in this project.** It bypasses RLS
> entirely, and nothing here needs it. It is the one on that page you do not
> touch. If you have already pasted it somewhere, rotate it.

**Also:** `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` stay as they are.
**Delete `APP_PASSPHRASE`** — the passphrase gate is gone.

---

## 8 · Deploy

```bash
git add -A && git commit -m "Phase 3: accounts and server-side storage" && git push
```

Vercel redeploys on push. A **redeploy is required** for newly added environment
variables to be picked up — if you added them after the last deploy, trigger one
from the Vercel dashboard.

---

## 9 · Test it end to end, in this order

- [ ] Open the URL in a **private window** — you should see the **sign-in box**,
      not the app and not a passphrase screen
- [ ] Enter an address with **no account** — it should say a link is on its way,
      and nothing should arrive. *The same message either way is deliberate:*
      anything else would let a stranger test who uses this tool, one address at
      a time
- [ ] Enter **your own** address — the link arrives, and signing in shows the app
- [ ] **Reload** — you stay signed in
- [ ] Press the same link **again** — it should refuse, saying it was already
      used. Links are single-use
- [ ] Upload a resume, check the profile appears
- [ ] Run one small search — **Results per country: 10** — and check the line
      under the results says which allowance it spent
- [ ] **Sign out**, sign back in — the profile is still there
- [ ] Open it on your **phone** and sign in — the profile is there, and the key
      screen says **"Welcome back"** with a paste box, *not* an error and not the
      three-step setup walkthrough
- [ ] On the phone, check the contact block is simply absent rather than shown as
      a gap — it is device-local by design
- [ ] Create a friend's account (step 3) and have them sign themselves in

> **Open the link in the same browser you asked for it from.** Sign-in uses PKCE,
> so part of the handshake is held by the browser that requested the link.
> Requesting on a laptop and opening on a phone will fail — ask for a fresh link
> on the phone instead.

---

## What is in the database, and what is deliberately not

| Stored on the server | Never leaves the device |
|---|---|
| Job titles, skills, summary, years, seniority | Name, email, phone, address, links |
| Resume text, contact block already stripped | The Google AI (Gemini) key |
| Saved, applied and hidden jobs | |
| Search history — job ids only | |
| Search settings and dealbreakers | |
| A user's own Adzuna credentials, if they added any | |

The contact block is absent because **nothing in the app reads it** — it is
extracted only so it can be removed — so a column for it would add the only
genuinely sensitive rows in the database and buy nothing. The Gemini key is
absent because it is spent by its owner's browser and we never want to hold a
friend's credential.

Both are enforced by `toAccountProfile` in `src/lib/account/types.ts`, which
names every field that travels rather than spreading an object, and by a test
asserting no contact **value** survives it — not merely no field called `phone`.

> **The one credential that does live in the database** is a user's own Adzuna
> application key, when they add one. It has to: Adzuna is called from the
> server, so unlike Gemini it cannot be spent from a browser. It is protected by
> the same RLS as everything else, and the account API never sends it back down —
> only whether one exists.

---

## Adding or removing someone later

**Add**: Authentication → Users → Add user, Auto Confirm on. Send them the URL.
There is no passphrase to pass on.

**Remove**: delete their row. Their profile, resume text, saved jobs and history
go with it — every table cascades from `auth.users`.

---

## Known limits

- **Supabase pauses a free project after 7 days with no database activity.** The
  first person back then waits about 30 seconds while it wakes. Phase 4's daily
  cron removes the cause; a keep-alive hack now would be code with no reason to
  exist by then.
- **Auth emails are rate limited** — 30/hour after step 6, 2/hour without it. The
  sign-in screen says so when it happens rather than claiming an email is on its
  way.
- **Magic links are single-use and expire in an hour.**
- **Vercel's free plan forbids commercial use.** Unchanged from phase 2.

## When something goes wrong

| Symptom | Cause |
|---|---|
| "This link expired" on a link you just received | Redirect URL missing from 5b |
| No email at all | Check your Gmail **Sent** folder — if it is there, delivery is the problem, not the config. If not, the app password or host/port in 6b is wrong. Or the 2/hour built-in limit, if you skipped step 6 |
| Email lands in spam | Expected once from a new sender. Mark it "not spam" |
| No SMTP section in Project Settings | It is under **Authentication → Emails → SMTP Settings**, not Project Settings |
| Signed in, but the account is empty and there is no error | The grants in step 2 — re-run `0001_phase3.sql` |
| Sign-in box never appears, app loads straight away | The two variables in step 7 are missing, or you have not redeployed |
| Anyone can create an account | 5a — signup is still on, or anonymous sign-ins are on |
| Link works on desktop, fails on phone | PKCE — request a fresh link on the phone |
| Sign-in screen reappears after clicking the link, with no error | The email template still uses `{{ .ConfirmationURL }}` — see 6c. Check the address bar for `#error=` |
| `syntax error at or near "supabase"` | You pasted the file path instead of the file's contents. Nothing ran; open the file and copy what is inside it |
| `Success. No rows returned` and you expected a message | That IS success. The editor hides `notice` output but shows errors — run `supabase/status.sql` to see the state as rows |
