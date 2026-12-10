"use strict";

const fs = require("node:fs");

const RULES = new Map([
  ["audit=off", ["audit-disabled", "critical", "Audit logging must remain enabled."]],
  ["validation=off", ["validation-disabled", "high", "Input validation must remain enabled."]],
  ["verbose=on", ["verbose-logging", "low", "Check whether verbose logging is needed."]]
]);
const ANNOTATION_LIMIT = 50;
const validPath = path => typeof path === "string" && path.length <= 300
  && path.split("/").every(part => /^[a-zA-Z0-9._-]+$/.test(part) && ![".", ".."].includes(part));

function addedLines(patch) {
  if (typeof patch !== "string" || !patch.length || Buffer.byteLength(patch) > 131072) return null;
  const lines = patch.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  let hunk = null, previousEnd = 0;
  const added = [];
  for (const line of lines) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(line);
    if (header) {
      if (hunk && (hunk.oldLeft || hunk.newLeft)) return null;
      const oldLeft = Number(header[2] ?? 1), next = Number(header[3]), newLeft = Number(header[4] ?? 1);
      if (![Number(header[1]), oldLeft, next, newLeft, next + newLeft].every(Number.isSafeInteger)
          || (newLeft && (!next || next < previousEnd))) return null;
      hunk = { oldLeft, newLeft, next };
      previousEnd = Math.max(previousEnd, next + newLeft);
      continue;
    }
    if (!hunk) return null;
    if (line === "\\ No newline at end of file") continue;
    const kind = line[0];
    if (kind !== "+" && kind !== "-" && kind !== " ") return null;
    if (kind !== "+") hunk.oldLeft--;
    if (kind !== "-") {
      if (kind === "+") added.push({ line: hunk.next, text: line.slice(1) });
      hunk.next++;
      hunk.newLeft--;
    }
    if (hunk.oldLeft < 0 || hunk.newLeft < 0) return null;
  }
  return hunk && !hunk.oldLeft && !hunk.newLeft ? added : null;
}

function reviewStatic(input) {
  const valid = input?.schemaVersion === 1 && input.mode === "static-only"
    && /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(input.repository ?? "")
    && Number.isSafeInteger(input.number) && input.number > 0
    && typeof input.headSha === "string" && /^[a-f0-9]{40}$/.test(input.headSha)
    && Array.isArray(input.files) && input.files.length <= 100
    && Number.isSafeInteger(input.changedFiles) && input.changedFiles >= 0;
  if (!valid) return { status: "incomplete", reason: "invalid-metadata", check: null };
  const findings = [], skipped = [], seen = new Set();
  for (const file of input.files) {
    if (!validPath(file?.path) || seen.has(file.path)) {
      skipped.push("invalid-or-duplicate-path");
      continue;
    }
    seen.add(file.path);
    if (file.status === "removed") continue;
    if (!["added", "modified", "renamed"].includes(file.status)) {
      skipped.push(file.path);
      continue;
    }
    if (file.path !== "review-guard.conf") continue;
    const additions = addedLines(file.patch);
    if (!additions) {
      skipped.push(file.path);
      continue;
    }
    for (const addition of additions) {
      const rule = RULES.get(addition.text.trim());
      if (!rule) continue;
      const [ruleId, severity, message] = rule;
      findings.push({ ruleId, severity, message, path: file.path, line: addition.line });
    }
  }
  const incomplete = input.diffComplete !== true || input.changedFiles !== input.files.length || skipped.length > 0;
  const blocking = findings.filter(f => ["critical", "high"].includes(f.severity)).length;
  const conclusion = incomplete || blocking ? "failure" : "success";
  const annotations = findings.slice(0, ANNOTATION_LIMIT).map(f => ({
    path: f.path, start_line: f.line, end_line: f.line,
    annotation_level: f.severity === "low" ? "notice" : "failure",
    title: f.ruleId, message: f.message
  }));
  const summary = (incomplete ? "Incomplete diff; review cannot pass. " : "")
    + findings.length + " finding(s); " + blocking + " blocking. "
    + "Only supported review-guard.conf directives were checked.";
  return { status: incomplete ? "incomplete" : "complete", mode: "static-only", findings, skipped,
    check: { name: "Static PR review", head_sha: input.headSha, status: "completed", conclusion,
      output: { title: "Static PR review", summary, annotations } } };
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error("Expected one synthetic PR JSON path");
    const path = process.argv[2];
    if (fs.statSync(path).size > 1048576) throw new Error("Fixture exceeds 1 MiB");
    const report = reviewStatic(JSON.parse(fs.readFileSync(path, "utf8")));
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    process.exitCode = report.status === "incomplete" ? 2 : report.check.conclusion === "failure" ? 1 : 0;
  } catch {
    console.error("Cannot read or parse the synthetic PR fixture.");
    process.exitCode = 2;
  }
}

module.exports = { reviewStatic };
