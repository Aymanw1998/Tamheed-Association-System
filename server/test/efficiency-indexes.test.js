// Codex efficiency review, 2026-12-03: indexes for the reads that run most,
// created at startup like the others. Synthetic collections only.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const made = () => {
  const list = [];
  return { list, coll: { indexes: async () => [], createIndex: async (key, options) => { list.push([key, options || {}]); } } };
};
const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");

test("SportAttendance keeps its unique index and adds a player's history and a day's rows", async () => {
  const { ensureSportAttendanceIndexes } = require("../Entities/Sport/SportAttendance.model");
  const m = made();
  await ensureSportAttendanceIndexes(m.coll);
  assert.deepEqual(m.list, [
    [{ sportLessonId: 1, studentId: 1, date: 1 }, { unique: true }],
    [{ studentId: 1, date: -1 }, {}],
    [{ date: 1 }, {}],
  ]);
});

test("Lessons get indexes on teacher and helper (the scope reads), created at startup", async () => {
  const { ensureLessonIndexes } = require("../Entities/Lesson/Lesson.model");
  const m = made();
  await ensureLessonIndexes(m.coll);
  assert.deepEqual(m.list, [[{ teacher: 1 }, {}], [{ helper: 1 }, {}]]);
  assert.match(server, /ensureLessonIndexes\(\)/);
});
