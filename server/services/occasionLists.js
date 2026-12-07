// «قوائم المناسبات» (owner, 2026-12-06): a saved list of nasheeds for an
// occasion, with its name (required) and date, shown to every guest. Only the
// nasheed ids are stored, in order, so a nasheed corrected in the library
// comes out corrected; one deleted since comes back as { _id, deleted: true }
// in its place. An edit or a delete acts only on the version it was shown
// (409 otherwise); a delete is for good (the bin is for nasheeds). Every change
// writes an audit row.
const { nextStamp } = require("../middleware/lockGuard");

const LIMITS = { name: 120, items: 200 };
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const rows = (res) => (Array.isArray(res?.result) ? res.result : []);
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const badInput = (message) => fail(400, "BAD_INPUT", message);
const notFound = () => fail(404, "NOT_FOUND", "القائمة غير موجودة");
const stale = () => fail(409, "STALE", "تغيّرت القائمة في هذه الأثناء. أعد التحميل.");

function cleanName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > LIMITS.name) throw badInput(`اسم المناسبة مطلوب (حتى ${LIMITS.name} حرفًا)`);
  return name;
}

// A real day: 2026-02-30 is refused.
function cleanDate(value) {
  const m = DAY.exec(typeof value === "string" ? value : "");
  const day = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (!day || day.toISOString().slice(0, 10) !== value) throw badInput("اختر تاريخًا صحيحًا");
  return value;
}

// The same nasheed twice is kept twice: it may be sung twice.
function cleanItems(value) {
  if (!Array.isArray(value)) throw badInput("أضف أنشودة واحدة على الأقل");
  if (!value.length) throw badInput("أضف أنشودة واحدة على الأقل");
  if (value.length > LIMITS.items) throw badInput(`القائمة أطول من ${LIMITS.items} أنشودة`);
  if (!value.every((id) => typeof id === "string" && OBJECT_ID.test(id))) throw badInput("أنشودة غير معروفة في القائمة");
  // Kept in lower case, as the library's ids are (review 2026-12-07).
  return value.map((id) => id.toLowerCase());
}

const who = (req) => ({ tz: String(req?.actor?.tz || ""), name: req?.actor?.name || "" });
const auditEntry = (action, doc, extra = {}) => ({
  module: "nasheeds", action, targetType: "occasion", targetId: String(doc._id), targetLabel: doc.name, ...extra,
});
const summary = (doc) => ({ _id: String(doc._id), name: doc.name, date: doc.date, items: doc.items || [], updatedAt: doc.updatedAt || null });

function createOccasionLists({ occasions, nasheeds, audit, now = () => new Date() }) {
  const record = (req, entry) => Promise.resolve(audit.record(req, entry)).catch(() => {});

  async function find(id) {
    if (!OBJECT_ID.test(String(id))) throw notFound();
    const doc = rows(await occasions.get({ _id: String(id) }))[0];
    if (!doc) throw notFound();
    return doc;
  }

  async function liveNasheeds() {
    return new Map(rows(await nasheeds.get({})).map((n) => [String(n._id), n]));
  }

  const withItems = (doc, live) => ({
    ...summary(doc),
    items: (doc.items || []).map((id) => {
      const n = live.get(String(id));
      return n ? { _id: String(n._id), title: n.title, lines: n.lines || [] } : { _id: String(id), deleted: true };
    }),
  });

  // Latest occasion first; the same day, the latest changed first.
  async function list() {
    const live = await liveNasheeds();
    return rows(await occasions.get({}))
      .map((doc) => {
        const { items, ...rest } = summary(doc);
        return { ...rest, count: items.filter((id) => live.has(String(id))).length };
      })
      .sort((a, b) => String(b.date).localeCompare(String(a.date))
        || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  async function get(id) {
    const doc = await find(id);
    return withItems(doc, await liveNasheeds());
  }

  const fields = (body) => ({ name: cleanName(body.name), date: cleanDate(body.date), items: cleanItems(body.items) });

  async function create(body = {}, req) {
    const data = fields(body);
    const at = now();
    const created = await occasions.create({ ...data, createdBy: who(req), updatedBy: who(req), createdAt: at, updatedAt: at });
    const doc = created?.result;
    if (!doc?._id) throw new Error("occasion list was not created");
    await record(req, auditEntry("create", doc));
    return withItems(doc, await liveNasheeds());
  }

  const sameVersion = (body, current) => Boolean(body.updatedAt) && new Date(body.updatedAt).getTime() === new Date(current.updatedAt).getTime();

  async function update(id, body = {}, req) {
    const current = await find(id);
    const data = fields(body);
    if (!sameVersion(body, current)) throw stale();
    const patch = { ...data, updatedBy: who(req), updatedAt: nextStamp(current, now().getTime()) };
    const saved = await occasions.updateExisting({ _id: String(current._id), updatedAt: current.updatedAt }, patch);
    if (!saved?.result) throw stale();
    await record(req, auditEntry("update", saved.result, { before: summary(current), after: summary(saved.result) }));
    return withItems(saved.result, await liveNasheeds());
  }

  async function remove(id, body = {}, req) {
    const current = await find(id);
    if (!sameVersion(body, current)) throw stale();
    const deleted = await occasions.delete({ _id: String(current._id), updatedAt: current.updatedAt });
    if (!deleted?.result?.deletedCount) throw stale();
    await record(req, auditEntry("delete", current, { before: summary(current) }));
    return {};
  }

  // Only a saved list is locked for editing.
  const exists = async (id) => Boolean(await find(id));

  return { list, get, create, update, remove, exists };
}

function defaultDeps() {
  const { OccasionModelDef, NasheedModelDef } = require("../Entities/Nasheed/Nasheed.model");
  const { audit } = require("../utils/audit");
  return { occasions: OccasionModelDef, nasheeds: NasheedModelDef, audit };
}

let shared = null;
const occasionLists = () => {
  if (!shared) shared = createOccasionLists(defaultDeps());
  return shared;
};

module.exports = { createOccasionLists, occasionLists, LIMITS };
