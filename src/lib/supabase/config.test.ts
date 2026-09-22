import assert from "node:assert/strict";
import { test } from "node:test";
import { projectRef } from "./config";

/**
 * Which database a build is pointed at.
 *
 * This is shown in the footer of every build so the question "am I about to
 * search against the live project?" is answerable by looking. A run of 129
 * scored postings was destroyed because it was not, so the failure mode that
 * matters here is printing a ref that is wrong or reassuring: better to print
 * nothing than to name the wrong project.
 */

test("reads the project ref out of a Supabase URL", () => {
  assert.equal(projectRef("https://gneviatcfuclfankbozy.supabase.co"), "gneviatcfuclfankbozy");
});

test("tolerates the surrounding whitespace an env file collects", () => {
  assert.equal(projectRef("  https://abcdef.supabase.co  "), "abcdef");
});

test("handles the .supabase.in region domain", () => {
  assert.equal(projectRef("https://abcdef.supabase.in"), "abcdef");
});

test("says nothing rather than guessing, when there is no database", () => {
  assert.equal(projectRef(""), "");
});

test("says nothing for a local stack rather than inventing a ref", () => {
  // The local Supabase stack answers on a port, not a project subdomain. A
  // made-up ref here would be worse than a blank.
  assert.equal(projectRef("http://127.0.0.1:54321"), "");
});

test("refuses a lookalike host that is not Supabase", () => {
  // A ref lifted from supabase.co.evil.example would name a project that is
  // not the one being queried — precisely the misleading case.
  assert.equal(projectRef("https://abcdef.supabase.co.evil.example"), "");
  assert.equal(projectRef("https://abcdef.supabase.net"), "");
});

test("refuses plain http to a Supabase host", () => {
  // Nothing legitimate reaches a hosted project over http, and printing a ref
  // for one would dress up a misconfiguration as normal.
  assert.equal(projectRef("http://abcdef.supabase.co"), "");
});

test("does not mistake a path or query for part of the ref", () => {
  assert.equal(projectRef("https://abcdef.supabase.co/rest/v1"), "");
});
