import { createHash, timingSafeEqual } from "node:crypto";

/**
 * A single shared passphrase, so a link handed to one friend is not a link
 * open to anyone who finds it.
 *
 * THIS IS NOT SECURITY, and it is not pretending to be. There are no accounts,
 * no per-person secrets and no revocation: everyone shares one word, and anyone
 * who has it has everything. What it does is stop a stray URL being usable by a
 * stranger or a crawler.
 *
 * It is enforced on the SERVER as well as in the UI, and that part matters.
 * Hiding the screen alone would leave /api/search open, so a stranger could
 * still burn the ~33-a-day Adzuna allowance we all share. The cookie is
 * httpOnly, so page scripts cannot read or forge it.
 *
 * When APP_PASSPHRASE is unset there is no gate at all — local development
 * should not need a password. The deploy checklist makes it required, because
 * unset on a public URL means open to the world.
 */

export const GATE_COOKIE = "js_gate";

export function passphraseRequired(): boolean {
  return Boolean(process.env.APP_PASSPHRASE?.trim());
}

/** The value stored in the cookie: never the passphrase itself. */
export function gateToken(): string {
  return createHash("sha256")
    .update(process.env.APP_PASSPHRASE?.trim() ?? "")
    .digest("hex");
}

/** Constant-time, so the comparison leaks nothing about how close a guess was. */
function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function passphraseMatches(candidate: string): boolean {
  const expected = process.env.APP_PASSPHRASE?.trim() ?? "";
  if (!expected) return false;
  return sameString(candidate.trim(), expected);
}

/** Reads the gate cookie off a request without pulling in next/headers. */
export function isUnlocked(request: Request): boolean {
  if (!passphraseRequired()) return true;
  const header = request.headers.get("cookie") ?? "";
  const found = header
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${GATE_COOKIE}=`));
  if (!found) return false;
  return sameString(decodeURIComponent(found.slice(GATE_COOKIE.length + 1)), gateToken());
}

export const LOCKED_MESSAGE =
  "This link is locked. Enter the passphrase again to carry on.";
