"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { reviewStatic } = require("./static-review.cjs");

const file = name => path.join(__dirname, "pr-" + name + ".json");
const load = name => JSON.parse(fs.readFileSync(file(name), "utf8"));
const run = name => spawnSync(process.execPath, [path.join(__dirname, "static-review.cjs"), file(name)],
  { encoding: "utf8", timeout: 10000, env: { ...process.env, NODE_OPTIONS: "" } });

test("clean PR passes and CLI leaves its input unchanged", () => {
  const before = fs.readFileSync(file("clean"));
  const result = run("clean");
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.check.conclusion, "success");
  assert.equal(report.check.head_sha, load("clean").headSha);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(fs.readFileSync(file("clean")), before);
});

test("critical and high findings block with valid new-side line locations", () => {
  const result = run("blocking");
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.findings.map(f => [f.severity, f.line]), [["critical", 5], ["high", 6]]);
  assert.deepEqual(report.check.output.annotations.map(a => [a.path, a.start_line, a.end_line, a.annotation_level]),
    [["review-guard.conf", 5, 5, "failure"], ["review-guard.conf", 6, 6, "failure"]]);
  assert.equal(report.check.conclusion, "failure");
});

test("advisories do not block", () => {
  const result = run("advisory");
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).check.output.annotations[0].annotation_level, "notice");
});

test("truncated patches are incomplete and produce no made-up location", () => {
  const result = run("truncated");
  assert.equal(result.status, 2);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "incomplete");
  assert.equal(report.check.conclusion, "failure");
  assert.deepEqual(report.check.output.annotations, []);
});

test("missing pages, mismatched counts, malformed metadata and AI mode cannot pass", () => {
  const input = load("clean");
  assert.equal(reviewStatic({ ...input, diffComplete: false }).status, "incomplete");
  assert.equal(reviewStatic({ ...input, changedFiles: 2 }).status, "incomplete");
  assert.equal(reviewStatic({ ...input, headSha: "bad" }).check, null);
  assert.equal(reviewStatic({ ...input, mode: "ai" }).check, null);
});

test("multiple hunks and CRLF count only added new-side lines", () => {
  const input = load("clean");
  input.files[0].patch = "@@ -3 +3,2 @@\r\n audit=off\r\n+verbose=on\r\n@@ -9 +10 @@\r\n-validation=off\r\n+audit=off\r\n";
  assert.deepEqual(reviewStatic(input).findings.map(f => [f.ruleId, f.line]),
    [["verbose-logging", 4], ["audit-disabled", 10]]);
});

test("reader never follows a patch path or leaks unrecognized line contents", () => {
  const input = load("clean");
  input.files[0].path = "../outside.conf";
  assert.equal(reviewStatic(input).status, "incomplete");
  assert.deepEqual(reviewStatic(input).findings, []);
  input.files[0].path = "review-guard.conf";
  input.files[0].patch = "@@ -1 +1 @@\n-audit=on\n+unrecognized=example-placeholder\n";
  assert.doesNotMatch(JSON.stringify(reviewStatic(input)), /example-placeholder/);
});
