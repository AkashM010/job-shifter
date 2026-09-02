import { NextResponse } from "next/server";
import {
  GATE_COOKIE,
  gateToken,
  isUnlocked,
  passphraseMatches,
  passphraseRequired,
} from "@/lib/server/gate";

/**
 * The passphrase gate.
 *
 * GET  — is a passphrase configured, and does this device already have it?
 * POST — check one, and if it matches set the cookie that /api/search requires.
 *
 * The passphrase itself never leaves the server: the cookie holds a hash, and
 * it is httpOnly so page scripts cannot read it back out.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A month. Long enough that a friend is asked once, not once a week. */
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export async function GET(request: Request) {
  return NextResponse.json({
    required: passphraseRequired(),
    unlocked: isUnlocked(request),
  });
}

export async function POST(request: Request) {
  if (!passphraseRequired()) {
    // Nothing configured, so nothing to check. Local development runs open.
    return NextResponse.json({ ok: true, required: false });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "That request was malformed." }, { status: 400 });
  }

  const candidate =
    typeof (body as { passphrase?: unknown })?.passphrase === "string"
      ? (body as { passphrase: string }).passphrase
      : "";

  if (!passphraseMatches(candidate)) {
    return NextResponse.json(
      { ok: false, error: "That passphrase doesn't match. Check with whoever sent you the link." },
      { status: 401 },
    );
  }

  const response = NextResponse.json({ ok: true, required: true });
  response.cookies.set(GATE_COOKIE, gateToken(), {
    httpOnly: true,
    sameSite: "lax",
    // Vercel serves over HTTPS; localhost does not.
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
  return response;
}
