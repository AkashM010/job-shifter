import assert from "node:assert/strict";
import { test } from "node:test";
import { readDegreeRequirement, type DegreeVerdict } from "./degree";

/**
 * The degree read is the constraint the tool exists for, so its failure modes
 * are pinned here. A false "required" hides a job the user could have got.
 */

function verdict(description: string, title = "Support Engineer"): DegreeVerdict {
  return readDegreeRequirement(title, description);
}

test("a hard requirement is caught in its usual phrasings", () => {
  for (const text of [
    "Bachelor's degree in Computer Science is required.",
    "B.Tech degree mandatory for this role.",
    "Candidates must have a Master's degree in engineering.",
    "Minimum qualification: bachelors degree.",
    "A degree in a technical discipline is essential.",
  ]) {
    assert.equal(verdict(text), "required", text);
  }
});

test("experience offered instead of a degree beats the requirement", () => {
  // "Required, or equivalent experience" is a job you can apply for. Reading
  // it as a hard gate would hide exactly the postings this tool is for.
  for (const text of [
    "Bachelor's degree required, or equivalent practical experience.",
    "BS/MS or equivalent experience in a related field.",
    "Degree in Computer Science or relevant experience.",
    "Five years of experience in lieu of a degree is acceptable.",
  ]) {
    assert.equal(verdict(text), "equivalent", text);
  }
});

test("a labelled eligibility field is a requirement even with no verb", () => {
  // Verbatim shapes from a real Adzuna India response.
  for (const text of [
    "Location: Ahmedabad Experience: 5 Years Eligibility: B.E / B.Tech (Graduate)",
    "Qualification: B.Tech / MCA",
    "Educational Qualification: Bachelors in Computer Science",
  ]) {
    assert.equal(verdict(text), "required", text);
  }
});

test("a soft mention is not a hard gate", () => {
  for (const text of [
    "A bachelor's degree is preferred.",
    "Degree in IT desirable but not essential.",
    "An MBA is a plus.",
    "Ideally you hold a B.Tech.",
  ]) {
    assert.equal(verdict(text), "preferred", text);
  }
});

test("a hard requirement outranks a softer one elsewhere in the posting", () => {
  assert.equal(
    verdict("Bachelor's degree required. A Master's degree is preferred."),
    "required",
  );
});

test("an explicit no-degree statement is recognised", () => {
  for (const text of [
    "No degree required — we hire on skills.",
    "A degree is not required for this position.",
    "We do not require a degree.",
    "Self-taught engineers without a degree are welcome.",
  ]) {
    assert.equal(verdict(text), "not_required", text);
  }
});

test("a posting that never raises education says so", () => {
  assert.equal(
    verdict("Handle escalations, own root cause analysis, work with Linux and SQL."),
    "unmentioned",
  );
});

test("education raised without a qualifier is reported as unclear, not as a gate", () => {
  // Better to tell the user to read it than to guess wrong in either direction.
  assert.equal(verdict("Bachelor's degree in Computer Science or related field."), "unclear");
});

test("a distant 'required' does not attach itself to an unrelated degree mention", () => {
  const text =
    "Degree-level candidates often thrive here. " +
    "We work across many teams and products in a fast-moving environment, and you will " +
    "own customer escalations end to end across several time zones and regions. " +
    "Fluent written English is required.";
  assert.notEqual(verdict(text), "required");
});

test("the verb 'be' is never read as a B.E. degree", () => {
  assert.equal(
    verdict("You will be responsible for support tickets and will be on call."),
    "unmentioned",
  );
});

test("the title is read as well as the body", () => {
  assert.equal(
    verdict("Apply online today.", "Graduate Support Engineer (degree required)"),
    "required",
  );
});
