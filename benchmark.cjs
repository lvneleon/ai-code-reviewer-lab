"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { analyze } = require("./analyze.cjs");

function run(expectedDir = path.join(__dirname, "expected")) {
  const inputDir = path.join(__dirname, "input");
  const fixtures = fs.readdirSync(inputDir).filter(n => n.endsWith(".json")).sort();
  const oracle = fs.readdirSync(expectedDir).filter(n => n.endsWith(".json")).sort();
  if (!fixtures.length || !isDeepStrictEqual(fixtures, oracle)) {
    throw new Error("Fixture set is empty or input/expected names differ");
  }
  const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
  return fixtures.map((fixture) => {
    const actual = analyze(read(inputDir, fixture));
    const expected = read(expectedDir, fixture);
    if (!Array.isArray(expected)) throw new TypeError("Expected findings must be an array");
    return { fixture, pass: isDeepStrictEqual(actual, expected), actual, expected };
  });
}

if (require.main === module) {
  try {
    const results = run(process.argv[2]);
    process.stdout.write(JSON.stringify({ fixtureVersion: 1, results }, null, 2) + "\n");
    if (results.some(row => !row.pass)) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

module.exports = { run };
