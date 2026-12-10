"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { analyze } = require("./analyze.cjs");
const cli = (expected) => spawnSync(process.execPath, [path.join(__dirname, "benchmark.cjs"), ...(expected ? [expected] : [])], { encoding: "utf8" });

test("clean and seeded cases pass identically across two processes", () => {
  const first = cli(), second = cli();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(first.stdout, second.stdout);
  const data = JSON.parse(first.stdout);
  assert.equal(data.fixtureVersion, 1);
  assert.equal(data.results.length, 4);
  assert.deepEqual(data.results.find(x => x.fixture === "clean.json").actual, []);
  assert.deepEqual(data.results.flatMap(x => x.actual.map(y => y.rule)).sort(),
    ["blank-title", "duplicate-id", "invalid-weight"]);
});

test("wrong ground truth fails with exit 1; missing ground truth fails with exit 2", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t01-test-"));
  try {
    for (const name of fs.readdirSync(path.join(__dirname, "expected"))) {
      fs.copyFileSync(path.join(__dirname, "expected", name), path.join(tmp, name));
    }
    fs.writeFileSync(path.join(tmp, "blank-title.json"), "[]");
    const mismatch = cli(tmp);
    assert.equal(mismatch.status, 1, mismatch.stderr);
    assert.equal(JSON.parse(mismatch.stdout).results.find(x => x.fixture === "blank-title.json").pass, false);
    fs.unlinkSync(path.join(tmp, "clean.json"));
    const missing = cli(tmp);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /names differ/);
  } finally {
    for (const name of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, name));
    fs.rmdirSync(tmp);
  }
});

test("unsupported fixture input fails closed", () => {
  assert.throws(() => analyze({ schemaVersion: 9, records: [] }), TypeError);
  assert.throws(() => analyze({ schemaVersion: 1, records: [null] }), TypeError);
});
