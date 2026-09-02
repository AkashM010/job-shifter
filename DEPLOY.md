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
| `APP_PASSPHRASE` | a phrase you choose | The single shared passphrase. Anyone with it can use the app. |

Copy the two Adzuna values out of your local `job-sifter/.env.local` — they are
the same ones.

> **⚠ Set `APP_PASSPHRASE` before the first deploy, or redeploy after adding it.**
> With it unset there is no gate and the URL is open to anyone who finds it.
> The app reads it per request, so a redeploy is enough — no rebuild trickery.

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

- [ ] Open the URL in a **private window** — you should see the passphrase screen.
- [ ] Enter a wrong passphrase — it should refuse.
- [ ] Enter the right one — the app appears, and stays unlocked on reload.
- [ ] Run one small search (Results per country: **10**) and confirm results.
- [ ] Send your friend the URL **and the passphrase, separately**.

## 4 · What to tell your friend

> It'll ask for a passphrase once. Then add your resume and connect a free
> Google AI key — the app walks you through it, takes two minutes, no card.
> Everything you do stays in your own browser; I can't see your resume, your
> key, or which jobs you looked at.

## 5 · Known limits of this setup

- **The passphrase is not security.** One shared word, no accounts, no
  revocation. It stops a stray URL being usable; it would not stop anyone
  determined. Changing it logs everyone out.
- **The Adzuna allowance is now shared.** ~1,000 calls a month, about 33 a day,
  between all of you. When it runs out the app says so plainly and says it
  resets tomorrow.
- **Vercel's free plan forbids commercial use.** Fine for a few friends; the day
  this earns money it has to move (PRD §15).
- **Browser storage is per device.** Your friend clearing their browser data
  loses their profile and their key, and pastes the key again. There is no
  server-side copy to restore from — that is the trade for holding nothing.
