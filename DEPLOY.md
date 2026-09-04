# Deploying to Vercel

For handing the link to a friend. No accounts, no database — everything each
person accumulates stays in their own browser.

## 1 · Environment variables

Set these in **Vercel → your project → Settings → Environment Variables**, for
**all three environments** (Production, Preview, Development).

| Variable | Value | What it is for |
|---|---|---|
| `ADZUNA_APP_ID` | from developer.adzuna.com | Your Adzuna Application ID. **Server only** — never sent to a browser. |
| `ADZUNA_APP_KEY` | from developer.adzuna.com | Your Adzuna Application Key. **Server only.** This is the shared job-board allowance everyone draws on. |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | Which Supabase project holds the accounts. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the same page, the `anon` key | Lets a browser sign in. Safe to expose — every table denies access until row level security matches a row to the signed-in user. **Never the `service_role` key.** |

`APP_PASSPHRASE` is gone. Phase 3 replaced the shared passphrase with real accounts
(PRD §16), so delete that variable. Full account setup, including turning public signup
off and proving row level security works, is in [SUPABASE.md](SUPABASE.md).

With the two Supabase variables unset the app runs the phase 2 way — no sign-in,
everything in the browser — rather than failing to start.

Copy the two Adzuna values out of your local `job-sifter/.env.local` — they are
the same ones.

> **⚠ With the Supabase variables unset there is no sign-in and the URL is open.**
> Set them before sharing the link. They are read per request, so a redeploy is
> enough — no rebuild trickery. And confirm public signup is **off** in Supabase,
> or anyone who finds the URL can make themselves an account.

### Optional, only if a Gemini model is retired

| Variable | Default |
|---|---|
| `NEXT_PUBLIC_GEMINI_SCREENING_MODEL` | `gemini-3.5-flash-lite` |
| `NEXT_PUBLIC_GEMINI_FALLBACK_MODEL` | `gemini-3.6-flash` |
| `NEXT_PUBLIC_GEMINI_TAILORING_MODEL` | `gemini-3.6-flash` |

These are model **names**, not secrets — `NEXT_PUBLIC_` means they are visible
in the browser, which is fine and intended. Leave them unset unless the **Test
key** button reports the model is unavailable.

**There is no environment variable for anyone's Gemini key.** Each person pastes
their own into the app, it is stored in their browser, and it never reaches the
server. That is deliberate (PRD §08) — you never hold a friend's credential.

## 2 · Deploy

The repository root *is* the Next.js app, so no "Root Directory" setting is
needed.

```bash
git add -A && git commit -m "Passphrase gate and deploy config" && git push
```

Then at [vercel.com/new](https://vercel.com/new): **Import** `job-shifter`,
add the three variables above, and **Deploy**. Framework and build command are
detected automatically.

Afterwards, on every push to the default branch Vercel redeploys.

## 3 · Before sharing the link

- [ ] Run `0002_verify_rls.sql` in Supabase — it must print **RLS verified**.
- [ ] Open the URL in a **private window** — you should see the sign-in box.
- [ ] Enter an address with **no account** — it should say a link is on its way, and
      nothing should arrive. Same message either way is deliberate: anything else
      would let a stranger test who uses the tool.
- [ ] Enter your own address — the link should arrive and sign you in.
- [ ] Reload — you should stay signed in.
- [ ] Run one small search (Results per country: **10**) and confirm results, and
      that the line under them says which allowance it spent.
- [ ] Sign in on a phone — your profile should be there and it should ask for your
      Gemini key with **Welcome back**, not an error.
- [ ] Send your friend the URL. There is no passphrase to send: create their
      account by hand first, then they sign themselves in.

## 4 · What to tell your friend

> Put in your email and it sends you a sign-in link — no password. Then add your
> resume and connect a free Google AI key: the app walks you through it, takes two
> minutes, no card.
>
> Your profile and saved jobs follow your account, so they are there on your phone
> too. Your name and phone number, and your Google AI key, stay on whichever device
> you are using — I never see them. On a new device you paste the key once more.

## 5 · Known limits of this setup

- **Access control is "public signup is off", and nothing else.** No allowlist
  table, no invite codes. Removing someone is deleting their row in Supabase,
  which takes their data with it. Turning signup back on is how this would go
  public — and it is not built for that.
- **Supabase pauses a free project after 7 days idle.** The first person back
  then waits about 30 seconds. Phase 4's daily cron removes the cause.
- **The Adzuna allowance is now shared.** ~1,000 calls a month, about 33 a day,
  between all of you. When it runs out the app says so plainly and says it
  resets tomorrow.
- **Vercel's free plan forbids commercial use.** Fine for a few friends; the day
  this earns money it has to move (PRD §15).
- **Browser storage is per device.** Your friend clearing their browser data
  loses their profile and their key, and pastes the key again. There is no
  server-side copy to restore from — that is the trade for holding nothing.
