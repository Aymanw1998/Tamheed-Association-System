// The nasheed library (owner, 2026-11-27). A nasheed is a title and ordered
// lines: a verse with its صدر and عجز side by side, a centered line, or the
// *** break between stanzas. Tashkeel is kept as typed. Every create, edit and
// delete writes an audit row; an edit is saved only over the version it was
// read from; a delete goes to the recycle bin («سلة المحذوفات») for 30 days.
const fs = require("fs");
const { nextStamp } = require("../middleware/lockGuard");

const LIMITS = { title: 120, text: 200, lines: 300 };
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

const rows = (res) => (Array.isArray(res?.result) ? res.result : []);
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const badInput = (message) => fail(400, "BAD_INPUT", message);
const notFound = () => fail(404, "NOT_FOUND", "الأنشودة غير موجودة");
const stale = () => fail(409, "STALE", "تغيّرت الأنشودة في هذه الأثناء. أعد التحميل.");

// For search: no tashkeel or tatweel, one alif, ي for ى, ه for ة, ء for ؤ and
// ئ (owner, 2026-12-04), lower case.
// The app keeps a copy (apps/nasheed/src/arabic.js).
function normalizeArabic(value) {
  return String(value ?? "")
    .replace(/[ً-ٰٟۖ-ۭـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ؤئ]/g, "ء")
    .toLowerCase();
}

const clean = (value) => (typeof value === "string" ? value.trim() : "");

function cleanText(value, what) {
  const text = clean(value);
  if (text.length > LIMITS.text) throw badInput(`${what} أطول من ${LIMITS.text} حرفًا`);
  return text;
}

function cleanTitle(value) {
  const title = clean(value);
  if (!title || title.length > LIMITS.title) throw badInput(`العنوان مطلوب (حتى ${LIMITS.title} حرفًا)`);
  return title;
}

// Empty rows are dropped; only the known fields of each kind are kept.
function cleanLines(value) {
  if (!Array.isArray(value)) throw badInput("أبيات الأنشودة مطلوبة");
  if (value.length > LIMITS.lines) throw badInput(`الأنشودة أطول من ${LIMITS.lines} سطرًا`);
  const out = [];
  value.forEach((line, i) => {
    const n = i + 1;
    switch (line?.kind) {
      case "verse": {
        const sadr = cleanText(line.sadr, `صدر البيت ${n}`);
        const ajuz = cleanText(line.ajuz, `عجز البيت ${n}`);
        if (!sadr && !ajuz) return;
        if (!sadr || !ajuz) throw badInput(`البيت ${n} يحتاج الصدر والعجز`);
        out.push({ kind: "verse", sadr, ajuz });
        return;
      }
      case "center": {
        const text = cleanText(line.text, `السطر ${n}`);
        if (text) out.push({ kind: "center", text });
        return;
      }
      case "break":
        out.push({ kind: "break" });
        return;
      default:
        throw badInput(`نوع السطر ${n} غير معروف`);
    }
  });
  if (!out.some((line) => line.kind !== "break")) throw badInput("اكتب سطرًا واحدًا على الأقل");
  return out;
}

// The recording (owner, 2026-12-03) shows only its size and version: the
// Drive file id stays on the server.
const audioView = (audio) => (audio?.fileId ? { size: audio.size, updatedAt: audio.updatedAt } : null);
const view = (doc) => ({
  _id: String(doc._id), title: doc.title, lines: doc.lines || [], updatedAt: doc.updatedAt || null, audio: audioView(doc.audio),
});

// One MP3 per nasheed (owner, 2026-12-03), of any size (owner, 2026-12-05).
// Known by its content: an ID3 tag or an MPEG layer III frame (not AAC).
const isMp3 = (b) => Buffer.isBuffer(b) && b.length >= 3
  && ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) === 0x02));
// The first bytes of a file, to know an MP3 without reading all of it.
async function headOf(file) {
  const handle = await fs.promises.open(file, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
    return buffer.subarray(0, bytesRead);
  } finally { await handle.close(); }
}
const twoDigits = (n) => String(n).padStart(2, "0");
const clock = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${twoDigits(m)}:${twoDigits(s)}` : `${m}:${twoDigits(s)}`;
};
// "11:40–17:05", "0:30–" (to the end); undefined for no cut.
const cutText = (cut) => (cut ? `${clock(cut.from)}–${cut.to === null ? "" : clock(cut.to)}` : undefined);
// "حفلة المولد.mp4" → "حفلة المولد.mp3".
const mp3Name = (name) => `${String(name || "audio").replace(/\.[^./\\]{1,5}$/, "") || "audio"}.mp3`;
const who = (req) => ({ tz: String(req?.actor?.tz || ""), name: req?.actor?.name || "" });
const auditEntry = (action, doc, extra = {}) => ({
  module: "nasheeds", action, targetType: "nasheed", targetId: String(doc._id), targetLabel: doc.title, ...extra,
});
const byTitle = (a, b) => String(a.title).localeCompare(String(b.title), "ar");

function createNasheeds({ nasheeds, bin, audit, store, convert, now = () => new Date() }) {
  const record = (req, entry) => Promise.resolve(audit.record(req, entry)).catch(() => {});

  async function find(id) {
    if (!OBJECT_ID.test(String(id))) throw notFound();
    const doc = rows(await nasheeds.get({ _id: String(id) }))[0];
    if (!doc) throw notFound();
    return doc;
  }

  async function list() {
    return rows(await nasheeds.get({})).map(view).sort(byTitle);
  }

  async function get(id) {
    return view(await find(id));
  }

  async function create(body = {}, req) {
    const title = cleanTitle(body.title);
    const lines = cleanLines(body.lines);
    const at = now();
    const created = await nasheeds.create({ title, lines, createdBy: who(req), updatedBy: who(req), createdAt: at, updatedAt: at });
    const doc = created?.result;
    if (!doc?._id) throw new Error("nasheed was not created");
    await record(req, auditEntry("create", doc));
    return view(doc);
  }

  async function update(id, body = {}, req) {
    const current = await find(id);
    const title = cleanTitle(body.title);
    const lines = cleanLines(body.lines);
    if (!body.updatedAt || new Date(body.updatedAt).getTime() !== new Date(current.updatedAt).getTime()) throw stale();
    const patch = { title, lines, updatedBy: who(req), updatedAt: nextStamp(current, now().getTime()) };
    const saved = await nasheeds.updateExisting({ _id: String(current._id), updatedAt: current.updatedAt }, patch);
    if (!saved?.result) throw stale();
    await record(req, auditEntry("update", saved.result, { before: view(current), after: view(saved.result) }));
    return view(saved.result);
  }

  // To the bin, only if it is still the version read (409 otherwise).
  async function removeDoc(current, req) {
    const trashId = await bin.put("nasheed", { refId: current._id, label: current.title, data: current, actor: req?.actor });
    const deleted = await nasheeds.delete({ _id: String(current._id), updatedAt: current.updatedAt });
    if (!deleted?.result?.deletedCount) {
      await bin.drop(trashId);
      throw stale();
    }
    await record(req, auditEntry("delete", current));
    return trashId;
  }

  async function remove(id, req) {
    return { trashId: await removeDoc(await find(id), req) };
  }

  // Merging nasheeds (owner, 2026-12-05): two or more that are really one,
  // in the order picked, become one new nasheed with a new title and no
  // recording; the old ones go to the bin, each with its own recording, so
  // any can be restored. Everything is checked first; if an old one changed
  // meanwhile, the ones already deleted come back and the new one goes.
  async function merge(body = {}, req) {
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length < 2) throw badInput("اختر أنشودتين على الأقل للدمج");
    const ids = items.map((item) => String(item?._id || ""));
    if (new Set(ids).size !== ids.length) throw badInput("الأنشودة نفسها مختارة مرتين");
    const title = cleanTitle(body.title);
    const docs = [];
    for (const item of items) {
      const doc = await find(item?._id);
      if (!sameVersion(item, doc)) throw stale();
      docs.push(doc);
    }
    const lines = cleanLines(docs.flatMap((doc) => doc.lines || []));
    const merged = await create({ title, lines }, req);
    const removed = [];
    try {
      for (const doc of docs) removed.push({ doc, trashId: await removeDoc(doc, req) });
    } catch (error) {
      for (const { doc, trashId } of removed.reverse()) {
        await trashHooks.restore({ data: doc });
        await bin.drop(trashId);
      }
      await nasheeds.delete({ _id: merged._id });
      throw error;
    }
    await record(req, auditEntry("merge", { _id: merged._id, title: merged.title }, {
      after: { from: docs.map((doc) => ({ _id: String(doc._id), title: doc.title })) },
    }));
    return merged;
  }

  const sameVersion = (body, current) => body?.updatedAt && new Date(body.updatedAt).getTime() === new Date(current.updatedAt).getTime();

  // Saves the audio field over the version it was read from; null when it changed meanwhile.
  // The recording carries the nasheed's own new stamp as its version.
  async function saveAudio(current, audio, req) {
    const updatedAt = nextStamp(current, now().getTime());
    const patch = { audio: audio && { ...audio, updatedAt }, updatedBy: who(req), updatedAt };
    const saved = await nasheeds.updateExisting({ _id: String(current._id), updatedAt: current.updatedAt }, patch);
    return saved?.result || null;
  }
  const dropFile = (fileId) => Promise.resolve(store.remove(fileId)).catch(() => {});

  // Attach or replace the recording: an MP3 as a buffer, or as a file on the
  // server ({ path, size }) sent to Drive as a stream (any size, owner
  // 2026-12-05). The old Drive file goes only after the new one is recorded;
  // a failed save removes the new one again.
  async function setAudio(id, { buffer, file, name, updatedAt, source = {} } = {}, req) {
    const current = await find(id);
    const head = file ? await headOf(file.path) : buffer;
    if (!isMp3(head)) throw fail(400, "BAD_AUDIO", "الملف ليس تسجيلًا بصيغة MP3");
    if (!sameVersion({ updatedAt }, current)) throw stale();
    if (!(await store.ready())) throw fail(503, "STORAGE_OFF", "التخزين غير متصل");
    const size = file ? file.size : buffer.length;
    const safeName = String(name || "audio.mp3").replace(/[\\/\r\n]/g, "_").slice(0, 120);
    let fileId;
    // A stream Drive never read must not throw later, when its file is gone.
    const body = file ? fs.createReadStream(file.path) : null;
    body?.on("error", () => {});
    try {
      ({ fileId } = await store.upload({ ...(body ? { body } : { buffer }), name: `${current._id}-${safeName}`, mimeType: "audio/mpeg" }));
    } catch (error) {
      body?.destroy();
      // Drive's own reason when it gives one in Arabic (a shared folder), else a plain one.
      const own = error?.code === "DRIVE_PUBLIC_PARENT" && error.message;
      throw fail(503, "STORAGE_ERROR", own || "تعذّر حفظ التسجيل في Google Drive. حاول مرة أخرى.");
    }
    const audio = { fileId, name: safeName, size, mimeType: "audio/mpeg", by: who(req) };
    const saved = await saveAudio(current, audio, req).catch(async (error) => { await dropFile(fileId); throw error; });
    if (!saved) { await dropFile(fileId); throw stale(); }
    if (current.audio?.fileId) await dropFile(current.audio.fileId);
    await record(req, auditEntry("audio", saved, { after: { name: safeName, size, ...source } }));
    return view(saved);
  }

  // Everything that is cheap to check, before a conversion is spent: the cut,
  // the nasheed, its version, Drive.
  async function readyFor(id, { from, to, updatedAt }) {
    const { cutOf } = require("./audioConvert");
    const cut = cutOf({ from, to });
    const current = await find(id);
    if (!sameVersion({ updatedAt }, current)) throw stale();
    if (!(await store.ready())) throw fail(503, "STORAGE_OFF", "التخزين غير متصل");
    return cut;
  }

  // Saves a converted MP3 and always removes it from the server afterwards.
  async function saveConverted(id, out, fields, req) {
    try {
      return await setAudio(id, { file: out, ...fields }, req);
    } finally {
      await out.done();
    }
  }

  // An uploaded file of any kind (owner, 2026-12-05): an MP3 is kept as it
  // is; anything else, or any file with a cut, is turned into MP3 first.
  async function setAudioFromFile(id, { path: input, name, from, to, updatedAt } = {}, req) {
    const cut = await readyFor(id, { from, to, updatedAt });
    if (!cut && isMp3(await headOf(input))) {
      const { size } = await fs.promises.stat(input);
      return setAudio(id, { file: { path: input, size }, name, updatedAt }, req);
    }
    const out = await convert.fromFile(input, cut);
    return saveConverted(id, out, { name: mp3Name(name), updatedAt, source: { converted: true, cut: cutText(cut) } }, req);
  }

  // The sound of one video on a known site (YouTube since 2026-12-04, the
  // others since 2026-12-05). The link, the cut, the version and Drive are
  // checked first, so a stale screen or a disconnected Drive spends no
  // conversion; setAudio then checks the version again.
  async function setAudioFromLink(id, { url, from, to, updatedAt } = {}, req) {
    const { videoLink } = require("./audioConvert");
    const link = videoLink(url);
    if (!link) throw fail(400, "BAD_LINK", "الصق رابط فيديو واحد من YouTube أو فيسبوك أو إنستغرام أو تيك توك أو SoundCloud أو X أو Vimeo");
    const cut = await readyFor(id, { from, to, updatedAt });
    const out = await convert.fromLink(link, cut);
    const source = link.site === "youtube" ? { site: "youtube", youtube: link.key } : { site: link.site, link: link.url };
    return saveConverted(id, out, { name: `${out.title}.mp3`, updatedAt, source: { ...source, cut: cutText(cut) } }, req);
  }

  async function removeAudio(id, body = {}, req) {
    const current = await find(id);
    if (!sameVersion(body, current)) throw stale();
    const saved = await saveAudio(current, null, req);
    if (!saved) throw stale();
    if (current.audio?.fileId) await dropFile(current.audio.fileId);
    await record(req, auditEntry("audio-remove", saved, { before: { name: current.audio?.name || "", size: current.audio?.size || 0 } }));
    return view(saved);
  }

  // For the listen route: where the recording is. 404 NO_AUDIO without one.
  async function audioFile(id) {
    const { audio } = await find(id);
    if (!audio?.fileId) throw fail(404, "NO_AUDIO", "لا يوجد تسجيل لهذه الأنشودة");
    return { fileId: audio.fileId, size: audio.size, mimeType: audio.mimeType || "audio/mpeg", updatedAt: audio.updatedAt };
  }

  // The recycle bin's steps for this kind (services/recycleBin.js).
  const trashHooks = {
    async restore(entry) {
      const doc = entry?.data || {};
      const exists = { ok: false, status: 409, code: "EXISTS", message: "الأنشودة موجودة مسبقًا" };
      if (rows(await nasheeds.get({ _id: String(doc._id) })).length) return exists;
      try {
        await nasheeds.create(doc);
      } catch (error) {
        // Two restores at once (the site's «تراجع» and «سلة المحذوفات»): the
        // unique _id let the other one win (Codex, 2026-11-28).
        if (error?.code === 11000 || /E11000/.test(String(error?.message))) return exists;
        throw error;
      }
      return { ok: true };
    },
    // Deleting for good also deletes the recording from Drive (a restore
    // before that brings it back with the nasheed).
    async purge(entry) {
      const fileId = entry?.data?.audio?.fileId;
      if (!fileId) return { failed: 0 };
      try {
        await store.remove(fileId);
        return { failed: 0 };
      } catch {
        return { failed: 1 };
      }
    },
  };

  return { list, get, create, update, remove, merge, setAudio, setAudioFromFile, setAudioFromLink, removeAudio, audioFile, trashHooks };
}

function defaultDeps() {
  const { NasheedModelDef } = require("../Entities/Nasheed/Nasheed.model");
  const { recycleBin } = require("./recycleBin");
  const { audit } = require("../utils/audit");
  const { nasheedAudioStore } = require("./nasheedAudioStore");
  const { audioConvert } = require("./audioConvert");
  return { nasheeds: NasheedModelDef, bin: recycleBin, audit, store: nasheedAudioStore(), convert: audioConvert() };
}

let shared = null;
const nasheedLibrary = () => {
  if (!shared) shared = createNasheeds(defaultDeps());
  return shared;
};

module.exports = { createNasheeds, nasheedLibrary, normalizeArabic, LIMITS, isMp3 };
