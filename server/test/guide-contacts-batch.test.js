// Codex efficiency review, 2026-12-03: the teachers of a list are read in one
// query, not one per teacher; the visibility rules of guideContact stay.
const assert = require("node:assert/strict");
const test = require("node:test");
const { contactsByIds } = require("../utils/guideContact");

const A = "a".repeat(24);
const B = "b".repeat(24);
const H = "c".repeat(24);

function users(docs) {
  const calls = [];
  return {
    calls,
    async get(filter, room) {
      calls.push([filter, room]);
      const want = filter?._id?.$in || [];
      return { success: true, result: docs.filter((d) => want.includes(d._id)) };
    },
  };
}

test("one query for all ids; malformed and empty ids are skipped", async () => {
  const model = users([{ _id: A, firstname: "أ", lastname: "ب", phone: "050", tz: "1" }, { _id: B, firstname: "ج", lastname: "", phone: "", tz: "2" }]);
  const map = await contactsByIds(model, [A, B, A, "bad", "", null], { permissions: new Set() });
  assert.equal(model.calls.length, 1);
  assert.deepEqual(model.calls[0], [{ _id: { $in: [A, B] } }, "active"]);
  assert.deepEqual(map.get(A), { name: "أ ب", phone: "050" });
  assert.deepEqual(map.get(B), { name: "ج", phone: "" });
  assert.equal(map.has("bad"), false);
});

test("a hidden user is left out; the tz goes only to users.view", async () => {
  const model = users([{ _id: A, firstname: "أ", tz: "1" }, { _id: H, firstname: "خفي", tz: "9", hidden: true }]);
  const map = await contactsByIds(model, [A, H], { permissions: new Set(["users.view"]) });
  assert.equal(map.get(A).tz, "1");
  const { isHiddenUser } = require("../utils/permissions");
  assert.equal(map.has(H), !isHiddenUser({ _id: H, firstname: "خفي", tz: "9", hidden: true }));
});

test("no ids, no query", async () => {
  const model = users([]);
  const map = await contactsByIds(model, [], {});
  assert.equal(map.size, 0);
  assert.equal(model.calls.length, 0);
});
