// Codex efficiency review, 2026-12-03: scheduled jobs never run twice at once.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { singleRun } = require("../utils/singleRun");

test("a tick during a run joins it; after it ends the next tick runs again", async () => {
  let calls = 0;
  let release;
  const run = singleRun(() => { calls += 1; return calls === 1 ? new Promise((r) => { release = r; }) : "again"; });
  const a = run();
  const b = run();
  assert.equal(a, b);
  assert.equal(calls, 1);
  release("done");
  assert.equal(await a, "done");
  assert.equal(await run(), "again");
  assert.equal(calls, 2);
});

test("a failed run ends too, so the next tick tries again", async () => {
  let calls = 0;
  const run = singleRun(async () => { calls += 1; if (calls === 1) throw new Error("boom"); return "ok"; });
  await assert.rejects(run(), /boom/);
  assert.equal(await run(), "ok");
});

test("the jobs that could overlap use it", () => {
  for (const file of ["sportPushJob.js", "monthlySummaryJob.js", "gradePromotionJob.js", "recycleBin.js"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", "services", file), "utf8");
    assert.match(src, /singleRun\(/, file);
  }
});
