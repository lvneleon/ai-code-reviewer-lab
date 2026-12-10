"use strict";

function analyze(input) {
  if (!input || input.schemaVersion !== 1 || !Array.isArray(input.records)) {
    throw new TypeError("Expected schemaVersion 1 with records array");
  }
  const findings = [];
  const seen = new Set();
  input.records.forEach((row, record) => {
    if (!row || typeof row.id !== "string" || !row.id.trim()) {
      throw new TypeError("Invalid record ID at index " + record);
    }
    if (seen.has(row.id)) findings.push({ rule: "duplicate-id", record });
    seen.add(row.id);
    if (typeof row.title !== "string" || !row.title.trim()) {
      findings.push({ rule: "blank-title", record });
    }
    if (!Number.isInteger(row.weight) || row.weight < 0 || row.weight > 10) {
      findings.push({ rule: "invalid-weight", record });
    }
  });
  return findings;
}

module.exports = { analyze };
