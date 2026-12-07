// «قوائم المناسبات» (owner, 2026-12-06): saved lists of nasheeds for an
// occasion, a name and a date, public to every guest. Only nasheed ids are
// stored; a nasheed deleted since shows as deleted. Synthetic values only.
const assert = require("node:assert/strict");
const test = require("node:test");
const { auditStub } = require("./helpers/auditStub");
const { matches } = require("./helpers/memoryModel");
const { createOccasionLists, LIMITS } = require("../services/occasionLists");

function store(seed = []) {
  let docs = seed.map((d) => JSON.parse(JSON.stringify(d)));
  let next = 1;
  const copy = (d) => JSON.parse(JSON.stringify(d));
  return {
    async get(filter = {}) { return { success: true, result: docs.filter((d) => matches(d, filter)).map(copy) }; },
    async create(data) {
      const doc = { _id: String(next++).padStart(24, "e"), ...copy(data) };
      docs.push(doc);
      return { success: true, result: copy(doc) };
    },
    async updateExisting(filter, patch) {
      let hit = null;
      docs = docs.map((d) => (!hit && matches(d, filter) ? (hit = { ...d, ...copy(patch) }) : d));
      return { success: true, result: hit && copy(hit) };
    },
    async delete(filter) {
      const before = docs.length;
      docs = docs.filter((d) => !matches(d, filter));
      return { success: true, result: { deletedCount: before - docs.length } };
    },
    all: () => docs,
  };
}

const A = "a".repeat(24);
const B = "b".repeat(24);
const GONE = "c".repeat(24);
const LINES = [{ kind: "center", text: "الله الله" }];
const NASHEEDS = [
  { _id: A, title: "أوقدت", lines: LINES, updatedAt: "2026-11-27T10:00:00.000Z" },
  { _id: B, title: "يا طيبة", lines: LINES, updatedAt: "2026-11-27T10:00:00.000Z" },
];

function setup(seed = []) {
  const occasions = store(seed);
  const audit = auditStub();
  let clock = Date.parse("2026-12-06T10:00:00Z");
  const svc = createOccasionLists({
    occasions, nasheeds: store(NASHEEDS), audit: audit.deps["../../utils/audit"].audit,
    now: () => new Date((clock += 1000)),
  });
  return { svc, occasions, audit };
}

const req = () => ({ actor: { tz: "900000009", name: "منشد" }, headers: {} });
const status = async (promise) => {
  try { await promise; return 200; } catch (error) { return `${error.status} ${error.code}: ${error.message}`; }
};
const body = (extra = {}) => ({ name: "  حفل الختام  ", date: "2026-12-06", items: [A, B], ...extra });

test("create keeps a trimmed name, the date and the ids in order", async () => {
  const { svc, occasions, audit } = setup();
  const made = await svc.create(body({ items: [B, A, B] }), req());
  assert.equal(made.name, "حفل الختام");
  assert.equal(made.date, "2026-12-06");
  assert.deepEqual(made.items.map((i) => i._id), [B, A, B]);
  assert.equal(made.items[0].title, "يا طيبة");
  const stored = occasions.all()[0];
  assert.deepEqual(stored.items, [B, A, B]);
  assert.equal(stored.createdBy.tz, "900000009");
  assert.equal(audit.find({ action: "create", targetType: "occasion" }).length, 1);
});

test("the name is required and at most LIMITS.name characters", async () => {
  const { svc } = setup();
  assert.equal(LIMITS.name, 120);
  assert.equal(await status(svc.create(body({ name: "   " }), req())), "400 BAD_INPUT: اسم المناسبة مطلوب (حتى 120 حرفًا)");
  assert.match(await status(svc.create(body({ name: "ا".repeat(121) }), req())), /^400 BAD_INPUT/);
  assert.equal(await status(svc.create(body({ name: "ا".repeat(120) }), req())), 200);
});

test("the date is a real day as YYYY-MM-DD", async () => {
  const { svc } = setup();
  for (const date of ["2026-02-30", "06/12/2026", "", undefined, "2026-13-01"]) {
    assert.equal(await status(svc.create(body({ date }), req())), "400 BAD_INPUT: اختر تاريخًا صحيحًا", String(date));
  }
  assert.equal(await status(svc.create(body({ date: "2028-02-29" }), req())), 200);
});

test("items are 1 to LIMITS.items nasheed ids", async () => {
  const { svc } = setup();
  assert.equal(LIMITS.items, 200);
  assert.equal(await status(svc.create(body({ items: [] }), req())), "400 BAD_INPUT: أضف أنشودة واحدة على الأقل");
  assert.match(await status(svc.create(body({ items: "x" }), req())), /^400 BAD_INPUT/);
  assert.match(await status(svc.create(body({ items: [A, "not-an-id"] }), req())), /^400 BAD_INPUT/);
  assert.match(await status(svc.create(body({ items: Array(201).fill(A) }), req())), /^400 BAD_INPUT/);
});

test("a nasheed deleted since stays in its place, marked deleted, and is not counted", async () => {
  const { svc } = setup([{ _id: "1".repeat(24), name: "ليلة", date: "2026-12-06", items: [A, GONE, B], updatedAt: "2026-12-06T09:00:00.000Z" }]);
  const got = await svc.get("1".repeat(24));
  assert.deepEqual(got.items[1], { _id: GONE, deleted: true });
  assert.equal(got.items[2].title, "يا طيبة");
  const [row] = await svc.list();
  assert.equal(row.count, 2);
  assert.equal(row.items, undefined);
});

test("list puts the latest occasion first", async () => {
  const { svc } = setup([
    { _id: "1".repeat(24), name: "أولى", date: "2026-12-06", items: [A], updatedAt: "2026-12-06T09:00:00.000Z" },
    { _id: "2".repeat(24), name: "ثانية", date: "2026-12-20", items: [A], updatedAt: "2026-12-01T09:00:00.000Z" },
    { _id: "3".repeat(24), name: "ثالثة", date: "2026-12-06", items: [A], updatedAt: "2026-12-06T11:00:00.000Z" },
  ]);
  assert.deepEqual((await svc.list()).map((o) => o.name), ["ثانية", "ثالثة", "أولى"]);
});

test("update is saved only over the version it was read from", async () => {
  const { svc, audit } = setup();
  const made = await svc.create(body(), req());
  assert.equal(await status(svc.update(made._id, body({ name: "جديد", updatedAt: "2020-01-01T00:00:00.000Z" }), req())),
    "409 STALE: تغيّرت القائمة في هذه الأثناء. أعد التحميل.");
  const saved = await svc.update(made._id, body({ name: "جديد", items: [B], updatedAt: made.updatedAt }), req());
  assert.equal(saved.name, "جديد");
  assert.deepEqual(saved.items.map((i) => i._id), [B]);
  const [row] = audit.find({ action: "update", targetType: "occasion" });
  assert.equal(row.before.name, "حفل الختام");
  assert.equal(row.after.name, "جديد");
});

test("remove deletes for good with an audit row; an unknown id is 404", async () => {
  const { svc, occasions, audit } = setup();
  const made = await svc.create(body(), req());
  assert.deepEqual(await svc.remove(made._id, { updatedAt: made.updatedAt }, req()), {});
  assert.equal(occasions.all().length, 0);
  assert.equal(audit.find({ action: "delete", targetType: "occasion" }).length, 1);
  assert.equal(await status(svc.remove(made._id, { updatedAt: made.updatedAt }, req())), "404 NOT_FOUND: القائمة غير موجودة");
  assert.equal(await status(svc.get("nope")), "404 NOT_FOUND: القائمة غير موجودة");
});

// Review 2026-12-07: a delete is for good, so it removes only the version the
// deleter was shown; one saved meanwhile is kept (409).
test("remove deletes only the version it was shown", async () => {
  const { svc, occasions } = setup();
  const made = await svc.create(body(), req());
  const saved = await svc.update(made._id, body({ name: "أحدث", updatedAt: made.updatedAt }), req());
  assert.equal(await status(svc.remove(made._id, { updatedAt: made.updatedAt }, req())), "409 STALE: تغيّرت القائمة في هذه الأثناء. أعد التحميل.");
  assert.equal(await status(svc.remove(made._id, {}, req())), "409 STALE: تغيّرت القائمة في هذه الأثناء. أعد التحميل.");
  assert.equal(occasions.all().length, 1);
  assert.deepEqual(await svc.remove(made._id, { updatedAt: saved.updatedAt }, req()), {});
});

test("ids are kept in lower case, so an upper-case id is the same nasheed", async () => {
  const { svc } = setup();
  const made = await svc.create(body({ items: [A.toUpperCase()] }), req());
  assert.deepEqual(made.items, [{ _id: A, title: "أوقدت", lines: LINES }]);
});

test("exists: a saved list yes, an unknown one 404", async () => {
  const { svc } = setup();
  const made = await svc.create(body(), req());
  assert.equal(await svc.exists(made._id), true);
  assert.equal(await status(svc.exists("d".repeat(24))), "404 NOT_FOUND: القائمة غير موجودة");
});
