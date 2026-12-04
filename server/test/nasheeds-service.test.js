// The nasheed library (owner, 2026-11-27): a title and ordered lines (a verse
// with its صدر and عجز, a centered line, or a break), versioned edits, an
// audit row for every change, and delete to the recycle bin.
// Synthetic titles and words only.
const assert = require("node:assert/strict");
const test = require("node:test");
const { auditStub } = require("./helpers/auditStub");
const { matches } = require("./helpers/memoryModel");
const { createNasheeds, normalizeArabic, LIMITS, isMp3, AUDIO_MAX_BYTES } = require("../services/nasheeds");

function store(seed = []) {
  let docs = seed.map((d) => JSON.parse(JSON.stringify(d)));
  let next = 1;
  const copy = (d) => JSON.parse(JSON.stringify(d));
  return {
    async get(filter = {}) { return { success: true, result: docs.filter((d) => matches(d, filter)).map(copy) }; },
    async create(data) {
      const doc = { _id: data._id ? String(data._id) : String(next++).padStart(24, "e"), ...copy(data) };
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

function binStub() {
  const rows = [];
  return {
    rows,
    async put(kind, { refId, label, data, actor }) {
      const id = String(rows.length + 1).padStart(24, "b");
      rows.push({ _id: id, kind, refId: String(refId), label, data: JSON.parse(JSON.stringify(data)), actor });
      return id;
    },
    async drop(id) { const i = rows.findIndex((r) => r._id === id); if (i >= 0) rows.splice(i, 1); },
  };
}

// The Drive store of the recordings (owner, 2026-12-03): records its calls.
function audioStoreStub({ ready = true, failRemove = false, failUpload = null } = {}) {
  const calls = [];
  let n = 0;
  return {
    calls,
    async ready() { return ready; },
    async upload({ name }) { if (failUpload) throw failUpload; n += 1; const fileId = `file${n}`; calls.push(`upload:${fileId}`); return { fileId }; },
    async remove(fileId) { calls.push(`remove:${fileId}`); if (failRemove) throw new Error("drive down"); },
  };
}

function setup(seed = [], { audioStore = audioStoreStub(), youtube = null } = {}) {
  const nasheeds = store(seed);
  const audit = auditStub();
  const bin = binStub();
  let clock = Date.parse("2026-11-27T10:00:00Z");
  const svc = createNasheeds({
    nasheeds, bin, audit: audit.deps["../../utils/audit"].audit, store: audioStore, youtube,
    now: () => new Date((clock += 1000)),
  });
  return { svc, nasheeds, audit, bin, audioStore };
}

const req = () => ({ actor: { id: "f".repeat(24), tz: "900000009", name: "منشد" }, headers: {} });
const verse = (sadr, ajuz) => ({ kind: "verse", sadr, ajuz });
const LINES = [{ kind: "center", text: "الله الله" }, verse("أَوْقَدْتَ فِي قَلْبِي هَوَاكْ", "وَقُلْتَ لِي إِيَّاكَ تَبُوحْ"), { kind: "break" }];

const status = async (promise) => {
  try { await promise; return 200; } catch (error) { return `${error.status} ${error.code}`; }
};

test("create trims, keeps tashkeel and the order, and drops empty rows", async () => {
  const { svc, audit } = setup();
  const doc = await svc.create({ title: "  أوقدت  ", lines: [{ kind: "center", text: "  " }, ...LINES, verse(" ", "")] }, req());
  assert.equal(doc.title, "أوقدت");
  assert.deepEqual(doc.lines, LINES);
  assert.ok(doc.updatedAt);
  assert.equal(audit.find({ module: "nasheeds", action: "create", targetLabel: "أوقدت" }).length, 1);
});

test("create refuses an empty or too-long title, a half-verse, an unknown kind, too many lines, or no text", async () => {
  const { svc, nasheeds } = setup();
  const long = "ا".repeat(LIMITS.text + 1);
  for (const body of [
    { title: "", lines: LINES },
    { title: "ا".repeat(LIMITS.title + 1), lines: LINES },
    { title: "ن", lines: [verse("صدر", "")] },
    { title: "ن", lines: [verse(long, "عجز")] },
    { title: "ن", lines: [{ kind: "center", text: long }] },
    { title: "ن", lines: [{ kind: "picture", text: "x" }] },
    { title: "ن", lines: [{ kind: "break" }] },
    { title: "ن", lines: [] },
    { title: "ن", lines: "not a list" },
    { title: "ن", lines: Array.from({ length: LIMITS.lines + 1 }, () => ({ kind: "center", text: "س" })) },
  ]) assert.equal(await status(svc.create(body, req())), "400 BAD_INPUT", JSON.stringify(body).slice(0, 80));
  assert.equal(nasheeds.all().length, 0);
});

test("only the known fields are stored", async () => {
  const { svc, nasheeds } = setup();
  await svc.create({ title: "ن", lines: [{ kind: "center", text: "س", color: "red" }], createdBy: "x", _id: "1".repeat(24) }, req());
  const [stored] = nasheeds.all();
  assert.deepEqual(stored.lines, [{ kind: "center", text: "س" }]);
  assert.notEqual(stored._id, "1".repeat(24));
  assert.equal(stored.createdBy?.tz, "900000009");
});

test("update refuses a stale updatedAt with 409 STALE and changes nothing", async () => {
  const { svc, nasheeds } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  await svc.update(doc._id, { title: "ن2", lines: LINES, updatedAt: doc.updatedAt }, req());
  assert.equal(await status(svc.update(doc._id, { title: "ن3", lines: LINES, updatedAt: doc.updatedAt }, req())), "409 STALE");
  assert.equal(nasheeds.all()[0].title, "ن2");
});

test("update stamps a later updatedAt and writes an audit row with the title", async () => {
  const { svc, audit } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const after = await svc.update(doc._id, { title: "جديد", lines: LINES, updatedAt: doc.updatedAt }, req());
  assert.ok(new Date(after.updatedAt) > new Date(doc.updatedAt));
  assert.equal(audit.find({ module: "nasheeds", action: "update", targetLabel: "جديد" }).length, 1);
  assert.equal(await status(svc.update("9".repeat(24), { title: "x", lines: LINES, updatedAt: doc.updatedAt }, req())), "404 NOT_FOUND");
  assert.equal(await status(svc.get("not-an-id")), "404 NOT_FOUND");
});

test("remove puts the nasheed in the bin and deletes it; restore brings back the same _id", async () => {
  const { svc, nasheeds, bin, audit } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const { trashId } = await svc.remove(doc._id, req());
  assert.equal(nasheeds.all().length, 0);
  assert.equal(bin.rows[0]._id, trashId);
  assert.equal(bin.rows[0].kind, "nasheed");
  assert.equal(audit.find({ module: "nasheeds", action: "delete" }).length, 1);
  assert.deepEqual(await svc.trashHooks.restore(bin.rows[0], req()), { ok: true });
  assert.equal(nasheeds.all()[0]._id, doc._id);
  assert.deepEqual(nasheeds.all()[0].lines, LINES);
});

test("restore refuses when the _id already exists; purge has nothing to remove", async () => {
  const { svc, bin } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  await svc.remove(doc._id, req());
  await svc.trashHooks.restore(bin.rows[0], req());
  const again = await svc.trashHooks.restore(bin.rows[0], req());
  assert.equal(again.ok, false);
  assert.equal(again.status, 409);
  assert.deepEqual(await svc.trashHooks.purge(bin.rows[0]), { failed: 0 });
});

test("list sorts by title and sends only _id, title, lines, updatedAt and audio", async () => {
  const { svc } = setup();
  for (const title of ["يا", "أوقدت", "بدر"]) await svc.create({ title, lines: LINES }, req());
  const list = await svc.list();
  assert.deepEqual(list.map((n) => n.title), ["أوقدت", "بدر", "يا"]);
  assert.deepEqual(Object.keys(list[0]).sort(), ["_id", "audio", "lines", "title", "updatedAt"]);
  assert.deepEqual(Object.keys(await svc.get(list[0]._id)).sort(), ["_id", "audio", "lines", "title", "updatedAt"]);
});

test("normalizeArabic folds hamza, ta marbuta and alif maqsura and drops tashkeel", () => {
  assert.equal(normalizeArabic("أُنشودة"), normalizeArabic("انشوده"));
  assert.equal(normalizeArabic("إِلَى"), normalizeArabic("الي"));
  assert.equal(normalizeArabic("آمـــين"), normalizeArabic("امين"));
  assert.equal(normalizeArabic("ABC"), "abc");
  // Owner, 2026-12-04: ؤ and ئ count as ء, as in the app's copy.
  assert.equal(normalizeArabic("مسئول"), "مسءول");
  assert.equal(normalizeArabic("مسؤول"), "مسءول");
});

// Codex, 2026-11-28, finding 6: «تراجع» on the nasheed site and a restore in
// «سلة المحذوفات» at the same moment both see the nasheed missing; MongoDB's
// unique _id lets one insert win, and the other is answered as "already
// there" (409), not as a server error.
test("two restores at the same moment: one restores, the other answers 409 EXISTS", async () => {
  const { svc, bin, nasheeds } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  await svc.remove(doc._id, req());
  const create = nasheeds.create.bind(nasheeds);
  nasheeds.create = async (data) => {
    if (nasheeds.all().some((d) => d._id === String(data._id))) throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
    return create(data);
  };
  const [a, b] = await Promise.all([svc.trashHooks.restore(bin.rows[0], req()), svc.trashHooks.restore(bin.rows[0], req())]);
  const results = [a, b].map((r) => (r.ok ? "ok" : `${r.status} ${r.code}`)).sort();
  assert.deepEqual(results, ["409 EXISTS", "ok"]);
  assert.equal(nasheeds.all().filter((d) => d._id === doc._id).length, 1);
});

// ---- The recording of a nasheed (owner, 2026-12-03) ----
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(61, 1)]);
const FRAME = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]);

test("isMp3 knows an ID3 tag or an MPEG frame, and nothing else", () => {
  assert.equal(isMp3(MP3), true);
  assert.equal(isMp3(FRAME), true);
  assert.equal(isMp3(Buffer.from("%PDF-1.7")), false);
  assert.equal(isMp3(Buffer.alloc(0)), false);
  assert.equal(isMp3(undefined), false);
});

test("setAudio stores the recording; the view shows size and updatedAt but never the Drive file", async () => {
  const { svc, nasheeds, audit } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  assert.equal(doc.audio, null);
  const after = await svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req());
  assert.deepEqual(after.audio, { size: MP3.length, updatedAt: after.updatedAt });
  assert.equal("fileId" in after.audio, false);
  assert.ok(new Date(after.updatedAt) > new Date(doc.updatedAt));
  assert.equal(nasheeds.all()[0].audio.fileId, "file1");
  assert.equal(nasheeds.all()[0].audio.mimeType, "audio/mpeg");
  assert.equal(nasheeds.all()[0].audio.by.tz, "900000009");
  assert.equal(audit.find({ module: "nasheeds", action: "audio", targetLabel: "ن" }).length, 1);
  assert.equal((await svc.list())[0].audio.size, MP3.length);
  assert.deepEqual(await svc.audioFile(doc._id), { fileId: "file1", size: MP3.length, mimeType: "audio/mpeg", updatedAt: after.updatedAt });
});

test("setAudio removes the old file only after the new one is recorded", async () => {
  const { svc, audioStore } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const one = await svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req());
  await svc.setAudio(doc._id, { buffer: FRAME, name: "b.mp3", updatedAt: one.updatedAt }, req());
  assert.deepEqual(audioStore.calls, ["upload:file1", "upload:file2", "remove:file1"]);
});

test("setAudio refuses what is not MP3 (400) or too big (413) and uploads nothing", async () => {
  const { svc, audioStore } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  assert.equal(await status(svc.setAudio(doc._id, { buffer: Buffer.from("%PDF-1.7"), name: "x.mp3", updatedAt: doc.updatedAt }, req())), "400 BAD_AUDIO");
  const big = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(AUDIO_MAX_BYTES)]);
  assert.equal(await status(svc.setAudio(doc._id, { buffer: big, name: "x.mp3", updatedAt: doc.updatedAt }, req())), "413 TOO_BIG");
  assert.deepEqual(audioStore.calls, []);
});

test("setAudio on a stale updatedAt is 409 and leaves no orphan file in Drive", async () => {
  const { svc, nasheeds, audioStore } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  await svc.update(doc._id, { title: "ن2", lines: LINES, updatedAt: doc.updatedAt }, req());
  assert.equal(await status(svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req())), "409 STALE");
  assert.equal(nasheeds.all()[0].audio, undefined);
  assert.equal(audioStore.calls.filter((c) => c.startsWith("upload")).length, audioStore.calls.filter((c) => c.startsWith("remove")).length);
});

test("setAudio when Drive is not connected is 503 «التخزين غير متصل»", async () => {
  const { svc } = setup([], { audioStore: audioStoreStub({ ready: false }) });
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  await assert.rejects(svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req()),
    (e) => e.status === 503 && e.code === "STORAGE_OFF" && e.message === "التخزين غير متصل");
});

test("removeAudio clears the recording, deletes the file and writes an audit row; audioFile then 404 NO_AUDIO", async () => {
  const { svc, nasheeds, audioStore, audit } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const one = await svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req());
  const after = await svc.removeAudio(doc._id, { updatedAt: one.updatedAt }, req());
  assert.equal(after.audio, null);
  assert.equal(nasheeds.all()[0].audio, null);
  assert.deepEqual(audioStore.calls, ["upload:file1", "remove:file1"]);
  assert.equal(audit.find({ module: "nasheeds", action: "audio-remove" }).length, 1);
  assert.equal(await status(svc.audioFile(doc._id)), "404 NO_AUDIO");
  assert.equal(await status(svc.removeAudio(doc._id, { updatedAt: one.updatedAt }, req())), "409 STALE");
});

test("editing the words keeps the recording", async () => {
  const { svc } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const one = await svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req());
  const after = await svc.update(doc._id, { title: "ن2", lines: LINES, updatedAt: one.updatedAt }, req());
  assert.equal(after.audio.size, MP3.length);
});

test("purge deletes the Drive file of a nasheed with a recording; a Drive failure counts as failed", async () => {
  const { svc, bin, audioStore } = setup();
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const one = await svc.setAudio(doc._id, { buffer: MP3, name: "a.mp3", updatedAt: doc.updatedAt }, req());
  await svc.remove(doc._id, req());
  assert.deepEqual(await svc.trashHooks.purge(bin.rows[0]), { failed: 0 });
  assert.ok(audioStore.calls.includes("remove:file1"));
  assert.equal(one.audio.size, MP3.length);

  const broken = setup([], { audioStore: audioStoreStub({ failRemove: true }) });
  const d2 = await broken.svc.create({ title: "ن", lines: LINES }, req());
  await broken.svc.setAudio(d2._id, { buffer: MP3, name: "a.mp3", updatedAt: d2.updatedAt }, req());
  await broken.svc.remove(d2._id, req());
  assert.deepEqual(await broken.svc.trashHooks.purge(broken.bin.rows[0]), { failed: 1 });
});

test("a Drive failure while uploading answers 503 with an Arabic message, and Drive's own Arabic reason when it gives one", async () => {
  const plain = setup([], { audioStore: audioStoreStub({ failUpload: new Error("socket hang up") }) });
  const d1 = await plain.svc.create({ title: "ن", lines: LINES }, req());
  await assert.rejects(plain.svc.setAudio(d1._id, { buffer: MP3, name: "a.mp3", updatedAt: d1.updatedAt }, req()),
    (e) => e.status === 503 && e.code === "STORAGE_ERROR" && e.message === "تعذّر حفظ التسجيل في Google Drive. حاول مرة أخرى.");
  const reason = "مجلد الحفظ في Google مشارك على نطاق عام";
  const shared = setup([], { audioStore: audioStoreStub({ failUpload: Object.assign(new Error(reason), { code: "DRIVE_PUBLIC_PARENT" }) }) });
  const d2 = await shared.svc.create({ title: "ن", lines: LINES }, req());
  await assert.rejects(shared.svc.setAudio(d2._id, { buffer: MP3, name: "a.mp3", updatedAt: d2.updatedAt }, req()),
    (e) => e.status === 503 && e.message === reason);
});

// A recording from a YouTube link (owner, 2026-12-04).
function youtubeStub({ buffer = MP3, title = "أوقدت النار", error = null } = {}) {
  const calls = [];
  return { calls, async toMp3(id) { calls.push(id); if (error) throw error; return { buffer, title }; } };
}
const LINK = "https://youtu.be/gcWzMyFBa7Y?si=x";

test("setAudioFromYoutube saves the video's sound like an upload, named after its title, with the video in the audit", async () => {
  const youtube = youtubeStub();
  const { svc, nasheeds, audit } = setup([], { youtube });
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  const after = await svc.setAudioFromYoutube(doc._id, { url: LINK, updatedAt: doc.updatedAt }, req());
  assert.deepEqual(youtube.calls, ["gcWzMyFBa7Y"]);
  assert.deepEqual(after.audio, { size: MP3.length, updatedAt: after.updatedAt });
  assert.equal(nasheeds.all()[0].audio.name, "أوقدت النار.mp3");
  const row = audit.find({ module: "nasheeds", action: "audio" })[0];
  assert.equal(row.after.youtube, "gcWzMyFBa7Y");
});

test("setAudioFromYoutube checks the link, the version and Drive before converting anything", async () => {
  const youtube = youtubeStub();
  const { svc } = setup([], { youtube });
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  assert.equal(await status(svc.setAudioFromYoutube(doc._id, { url: "https://evil.example/watch?v=gcWzMyFBa7Y", updatedAt: doc.updatedAt }, req())), "400 BAD_LINK");
  assert.equal(await status(svc.setAudioFromYoutube(doc._id, { url: LINK, updatedAt: "2020-01-01T00:00:00.000Z" }, req())), "409 STALE");
  assert.equal(await status(svc.setAudioFromYoutube("b".repeat(24), { url: LINK, updatedAt: doc.updatedAt }, req())), "404 NOT_FOUND");
  const off = setup([], { youtube, audioStore: audioStoreStub({ ready: false }) });
  const other = await off.svc.create({ title: "ن", lines: LINES }, req());
  assert.equal(await status(off.svc.setAudioFromYoutube(other._id, { url: LINK, updatedAt: other.updatedAt }, req())), "503 STORAGE_OFF");
  assert.deepEqual(youtube.calls, []);
});

test("setAudioFromYoutube passes the converter's own error on and stores nothing", async () => {
  const error = Object.assign(new Error("رفض YouTube"), { status: 503, code: "YOUTUBE_BLOCKED" });
  const { svc, nasheeds, audioStore } = setup([], { youtube: youtubeStub({ error }) });
  const doc = await svc.create({ title: "ن", lines: LINES }, req());
  assert.equal(await status(svc.setAudioFromYoutube(doc._id, { url: LINK, updatedAt: doc.updatedAt }, req())), "503 YOUTUBE_BLOCKED");
  assert.equal(nasheeds.all()[0].audio, undefined);
  assert.deepEqual(audioStore.calls, []);
});
