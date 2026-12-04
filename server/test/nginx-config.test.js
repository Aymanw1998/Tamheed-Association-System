// deploy/nginx-tamheed.conf (2026-12-04): nginx refuses a location regex that
// holds { } or ; unless it is in quotes ("unknown directive" on the server).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const CONF = fs.readFileSync(path.join(__dirname, "../../deploy/nginx-tamheed.conf"), "utf8");

test("every location regex with { } or ; is quoted", () => {
  const lines = CONF.split(/\r?\n/).filter((line) => /^\s*location\s+~\*?\s/.test(line));
  assert.ok(lines.length > 0);
  for (const line of lines) {
    const pattern = line.replace(/^\s*location\s+~\*?\s+/, "").replace(/\s*\{\s*$/, "");
    if (/[{};]/.test(pattern)) assert.match(pattern, /^"[^"]+"$/, line.trim());
  }
});
