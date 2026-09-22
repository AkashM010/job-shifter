/**
 * What this build is.
 *
 * Lived in the header as a "Phase 3" badge, which was a note to ourselves about
 * the build order rather than anything a user of the tool needs at the top of
 * the page. Phases are how it got made; a version is what they are running.
 *
 * Bump the number when something ships that a user would notice.
 *
 * v3.1 — three things a user sees:
 *   · the database this build talks to is named on screen, so development and
 *     live can be told apart at a glance rather than from memory
 *   · a sign-in link that cannot be sent now says so, instead of claiming one
 *     is on its way
 *   · the list-wide open/collapse control no longer skips cards you had
 *     already toggled by hand
 * v3.0 — accounts, server-side storage and cross-device sync (phase 3).
 */
export const APP_VERSION = "v3.1";
