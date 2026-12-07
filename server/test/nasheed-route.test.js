// /api/nasheed (owner, 2026-11-27): only on NASHEED_HOST; guests read titles
// and lines; every write needs the nasheed session; nothing is cached or
// listed by search engines. Synthetic values only.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const cookieParser = require("cookie-parser");

process.env.NASHEED_HOST = "nasheed.example.test";
const { createNasheedRouter, nasheedJson } = require("../Entities/Nasheed/Nasheed.route");
const { createLocks } = require("../services/locks");
const { lockModel } = require("./helpers/lockModel");
const ALL_KEYS = ["nasheeds.create", "nasheeds.edit", "nasheeds.delete", "nasheeds.purge"];

const ID = "a".repeat(24);
const NASHEED = { _id: ID, title: "أوقدت", lines: [{ kind: "verse", sadr: "ص", ajuz: "ع" }], updatedAt: "2026-11-27T10:00:00.000Z", audio: null };
// A recording of 1000 synthetic bytes (owner, 2026-12-03).
const SOUND = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
const WITH_AUDIO = "c".repeat(24);
const AUDIO_AT = "2026-12-03T10:00:00.000Z";

async function setup({ keys = ALL_KEYS, driveDown = false, endless = null, failUpload = false } = {}) {
  const calls = [];
  const uploads = [];
  const audits = [];
  const fail = (status, code) => Object.assign(new Error(code), { status, code });
  const library = {
    async list() { calls.push("list"); return [{ ...NASHEED, createdBy: { tz: "1" } }]; },
    async get(id) { calls.push("get"); if (id !== ID) throw fail(404, "NOT_FOUND"); return { ...NASHEED, updatedBy: { tz: "1" } }; },
    async create(body) { calls.push("create"); return { ...NASHEED, title: body.title }; },
    async update(id, body) { calls.push("update"); return { ...NASHEED, title: body.title }; },
    async remove() { calls.push("remove"); return { trashId: "t1" }; },
    async merge(body, req) { calls.push(`merge:${body.title}:${body.items.map((i) => i._id).join(",")}:${req.actor.tz}`); return { ...NASHEED, title: body.title }; },
    // The upload reaches the service as a file on the server, read here.
    async setAudioFromFile(id, file, req) {
      const bytes = require("node:fs").readFileSync(file.path);
      uploads.push(file.path);
      calls.push(`setAudio:${id}:${file.name}:${bytes.length}:${file.updatedAt}:${file.from || ""}-${file.to || ""}:${req.actor.tz}`);
      if (failUpload) throw fail(400, "BAD_FILE");
      return { ...NASHEED, audio: { size: bytes.length, updatedAt: AUDIO_AT } };
    },
    async setAudioFromLink(id, body, req) {
      calls.push(`link:${id}:${body.url}:${body.updatedAt}:${body.from || ""}-${body.to || ""}:${req.actor.tz}`);
      return { ...NASHEED, audio: { size: 9, updatedAt: AUDIO_AT } };
    },
    async removeAudio(id, body) { calls.push(`removeAudio:${id}:${body.updatedAt}`); return { ...NASHEED, audio: null }; },
    async audioFile(id) {
      if (id !== WITH_AUDIO) throw fail(404, "NO_AUDIO");
      return { fileId: "drive-1", size: SOUND.length, mimeType: "audio/mpeg", updatedAt: AUDIO_AT };
    },
  };
  const { Readable } = require("node:stream");
  const store = {
    async stream(fileId, { start, end }) {
      calls.push(`stream:${fileId}:${start}-${end}`);
      if (driveDown) throw new Error("drive down");
      if (endless) return endless;
      return Readable.from([SOUND.subarray(start, end + 1)]);
    },
  };
  const bin = {
    async get(id) { return { t1: { _id: "t1", kind: "nasheed", refId: ID, label: "أوقدت" }, t2: { _id: "t2", kind: "student", refId: "s" } }[id] || null; },
    async restore(entry) { calls.push(`restore:${entry._id}`); return { ok: true }; },
  };
  // The nasheed site's own bin (owner, 2026-11-30): the trash controller
  // limited to nasheeds; here a stub that records what reached it.
  const trash = {
    list: (req, res) => { calls.push("trash.list"); res.json({ ok: true, items: [] }); },
    restore: (req, res) => { calls.push(`trash.restore:${req.params.id}`); res.json({ ok: true }); },
    purge: (req, res) => { calls.push(`trash.purge:${req.params.id}`); res.json({ ok: true }); },
  };
  // «قوائم المناسبات» (owner, 2026-12-06): a stub that records what reached it.
  const occasions = {
    async list() { calls.push("occasions.list"); return [{ _id: ID, name: "حفل", date: "2026-12-06", count: 1 }]; },
    async get(id) { calls.push(`occasions.get:${id}`); if (id !== ID) throw fail(404, "NOT_FOUND"); return { _id: ID, name: "حفل", items: [] }; },
    async create(body, req) { calls.push(`occasions.create:${body.name}:${req.actor.tz}`); return { _id: ID, name: body.name }; },
    async update(id, body, req) {
      calls.push(`occasions.update:${id}:${body.updatedAt}:${req.actor.tz}`);
      if (body.updatedAt === "old") throw Object.assign(new Error("تغيّرت القائمة في هذه الأثناء. أعد التحميل."), { status: 409, code: "STALE" });
      return { _id: id, name: body.name };
    },
    async remove(id, body, req) { calls.push(`occasions.remove:${id}:${body.updatedAt}:${req.actor.tz}`); return {}; },
    async exists(id) { calls.push(`occasions.exists:${id}`); if (id !== ID) throw fail(404, "NOT_FOUND"); return true; },
  };
  const signedIn = (req, res, next) => {
    if (!req.cookies?.nasheed_session) return res.status(401).json({ ok: false, code: "NASHEED_SIGNED_OUT" });
    req.actor = { tz: "900000002", name: "منشد", permissions: new Set(keys) };
    return next();
  };
  const auth = {
    login: (req, res) => res.json({ ok: true }),
    logout: (req, res) => res.json({ ok: true }),
    me: (req, res) => res.json({ ok: true, user: { name: req.actor.name } }),
  };
  const app = express();
  // As in server.js: the nasheed parser first, then the site-wide one.
  app.use("/api/nasheed", nasheedJson);
  app.use(express.json());
  app.use(cookieParser());
  // The real lock service over an in-memory collection (owner, 2026-12-06).
  const lockClock = { now: Date.parse("2026-12-06T10:00:00Z") };
  const locks = createLocks({ model: lockModel(), hub: { broadcastStaff: () => {} }, now: () => lockClock.now });
  app.use("/api/nasheed", createNasheedRouter({ locks: () => locks, occasions: () => occasions, library: () => library, bin: () => bin, trash: () => trash, auth, requireNasheed: signedIn, store: () => store, audit: { record: async (req, entry) => audits.push(entry) } }));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const port = server.address().port;
  // fetch() drops a Host header, so plain http.request.
  const call = (method, path, { body, host = "nasheed.example.test", session = false, headers: extra = {}, raw } = {}) => new Promise((resolve, reject) => {
    const headers = { Host: host, "Content-Type": "application/json", ...extra };
    if (session) headers.Cookie = "nasheed_session=x";
    const data = raw || (body && method !== "GET" ? JSON.stringify(body) : "");
    headers["Content-Length"] = Buffer.byteLength(data);
    const request = http.request({ host: "127.0.0.1", port, method, path: `/api/nasheed${path}`, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => { chunks.push(chunk); });
      res.on("end", () => {
        const bytes = Buffer.concat(chunks);
        let parsed = null;
        try { parsed = JSON.parse(bytes.toString("utf8")); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: { get: (name) => res.headers[name] }, body: parsed, bytes });
      });
    });
    request.on("error", reject);
    request.end(data);
  });
  return { call, calls, uploads, audits, port, lockClock, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

test("every route answers 404 on another host and without NASHEED_HOST", async () => {
  const w = await setup();
  try {
    for (const [method, path] of [["GET", "/public"], ["GET", `/public/${ID}`], ["POST", "/login"], ["GET", "/me"], ["POST", "/"], ["PUT", `/${ID}`], ["DELETE", `/${ID}`], ["POST", "/restore/t1"], ["GET", "/trash"], ["POST", "/trash/t1/restore"], ["DELETE", "/trash/t1"]]) {
      assert.equal((await w.call(method, path, { host: "example.test", session: true })).status, 404, `${method} ${path}`);
    }
    const saved = process.env.NASHEED_HOST;
    delete process.env.NASHEED_HOST;
    try {
      assert.equal((await w.call("GET", "/public")).status, 404);
    } finally {
      process.env.NASHEED_HOST = saved;
    }
    assert.deepEqual(w.calls, []);
  } finally { await w.close(); }
});

test("the public read sends exactly _id, title, lines, updatedAt and audio", async () => {
  const w = await setup();
  try {
    const list = await w.call("GET", "/public");
    assert.equal(list.status, 200);
    assert.deepEqual(Object.keys(list.body.nasheeds[0]).sort(), ["_id", "audio", "lines", "title", "updatedAt"]);
    const one = await w.call("GET", `/public/${ID}`);
    assert.deepEqual(Object.keys(one.body.nasheed).sort(), ["_id", "audio", "lines", "title", "updatedAt"]);
    assert.equal((await w.call("GET", `/public/${"b".repeat(24)}`)).status, 404);
    assert.equal(list.headers.get("cache-control"), "no-store");
  } finally { await w.close(); }
});

test("every write answers 401 without a session and works with one", async () => {
  const w = await setup();
  try {
    for (const [method, path] of [["GET", "/me"], ["POST", "/"], ["PUT", `/${ID}`], ["DELETE", `/${ID}`], ["POST", "/restore/t1"]]) {
      assert.equal((await w.call(method, path, { body: { title: "x" } })).status, 401, `${method} ${path}`);
    }
    assert.deepEqual(w.calls, []);
    assert.equal((await w.call("POST", "/", { body: { title: "جديد" }, session: true })).body.nasheed.title, "جديد");
    assert.equal((await w.call("PUT", `/${ID}`, { body: { title: "معدّل" }, session: true })).body.nasheed.title, "معدّل");
    assert.equal((await w.call("DELETE", `/${ID}`, { session: true })).body.trashId, "t1");
  } finally { await w.close(); }
});

test("restore brings back a nasheed from the bin, refuses another kind's entry, and is audited", async () => {
  const w = await setup();
  try {
    assert.equal((await w.call("POST", "/restore/t2", { session: true })).status, 404);
    assert.equal((await w.call("POST", "/restore/nope", { session: true })).status, 404);
    const ok = await w.call("POST", "/restore/t1", { session: true });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { ok: true, id: ID });
    assert.deepEqual(w.calls, ["restore:t1"]);
    assert.equal(w.audits.filter((a) => a.module === "nasheeds" && a.action === "restore").length, 1);
  } finally { await w.close(); }
});

test("responses on the nasheed host carry X-Robots-Tag: noindex", async () => {
  const w = await setup();
  try {
    assert.equal((await w.call("GET", "/public")).headers.get("x-robots-tag"), "noindex");
    assert.equal((await w.call("POST", "/")).headers.get("x-robots-tag"), "noindex");
  } finally { await w.close(); }
});

test("a whole band on one Wi-Fi (one address) can read without being limited", async () => {
  const w = await setup();
  try {
    let last = 0;
    for (let i = 0; i < 300; i += 1) last = (await w.call("GET", `/public/${ID}`)).status;
    assert.equal(last, 200);
  } finally { await w.close(); }
});

// Codex, 2026-11-28, finding 3: one key per operation, so editing can be
// given without deleting.
test("each write needs its own key: create, edit, delete (and its undo)", async () => {
  const editOnly = await setup({ keys: ["nasheeds.edit"] });
  try {
    assert.equal((await editOnly.call("PUT", `/${ID}`, { body: { title: "ب", lines: [] }, session: true })).status, 200);
    assert.equal((await editOnly.call("POST", "/", { body: { title: "ب", lines: [] }, session: true })).status, 403);
    assert.equal((await editOnly.call("DELETE", `/${ID}`, { session: true })).status, 403);
    assert.equal((await editOnly.call("POST", "/restore/t1", { session: true })).status, 403);
    assert.deepEqual(editOnly.calls, ["update"]);
  } finally { await editOnly.close(); }
  const deleteOnly = await setup({ keys: ["nasheeds.delete"] });
  try {
    assert.equal((await deleteOnly.call("DELETE", `/${ID}`, { session: true })).status, 200);
    assert.equal((await deleteOnly.call("POST", "/restore/t1", { session: true })).status, 200);
    assert.equal((await deleteOnly.call("PUT", `/${ID}`, { body: { title: "ب", lines: [] }, session: true })).status, 403);
    assert.equal((await deleteOnly.call("POST", "/", { body: { title: "ب", lines: [] }, session: true })).status, 403);
  } finally { await deleteOnly.close(); }
  const createOnly = await setup({ keys: ["nasheeds.create"] });
  try {
    assert.equal((await createOnly.call("POST", "/", { body: { title: "ب", lines: [] }, session: true })).status, 200);
    assert.equal((await createOnly.call("PUT", `/${ID}`, { body: { title: "ب", lines: [] }, session: true })).status, 403);
  } finally { await createOnly.close(); }
});

// Codex, 2026-11-28, finding 4: the longest nasheed the service accepts (300
// lines, 200 characters a half, with tashkeel) must reach it; the site-wide
// parser stops at 100 KB.
test("a nasheed at the service's limits is accepted by the parser", async () => {
  const w = await setup();
  try {
    const half = "مُحَمَّدٌ رَسُولُ اللَّه ".repeat(9).slice(0, 200);
    const lines = Array.from({ length: 300 }, () => ({ kind: "verse", sadr: half, ajuz: half }));
    const body = { title: "ط".repeat(120), lines };
    assert.ok(Buffer.byteLength(JSON.stringify(body)) > 100 * 1024, "bigger than the site-wide limit");
    const r = await w.call("POST", "/", { body, session: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(w.calls, ["create"]);
  } finally { await w.close(); }
});

// Codex, 2026-11-28, finding 8: xss-clean stored "<" as "&lt;", shown as such.
// The nasheed site shows its text only as text, so its API is kept off it.
test("a line with < is stored as typed: xss-clean stays off /api/nasheed and its subpaths", async () => {
  const xss = require("xss-clean");
  const { skipFor } = require("../middleware/skipFor");
  const seen = [];
  const app = express();
  app.use(express.json());
  app.use(skipFor(["/api/ai/chat", "/api/nasheed/*"], xss()));
  app.post("/api/nasheed", (req, res) => { seen.push(req.body.t); res.json({}); });
  app.put("/api/nasheed/:id", (req, res) => { seen.push(req.body.t); res.json({}); });
  app.post("/api/other", (req, res) => { seen.push(req.body.t); res.json({}); });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const send = (method, path) => fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ t: "أ < ب" }) });
    await send("POST", "/api/nasheed");
    await send("PUT", `/api/nasheed/${ID}`);
    await send("POST", "/api/other");
    assert.deepEqual(seen.slice(0, 2), ["أ < ب", "أ < ب"]);
    assert.notEqual(seen[2], "أ < ب", "every other route is still cleaned");
  } finally { server.close(); }
  const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "server.js"), "utf8");
  assert.match(source, /skipFor\(\[\s*"\/api\/ai\/chat",\s*"\/api\/nasheed\/\*"\s*\],\s*xss\(\)\)/, "server.js keeps xss-clean off the nasheed API");
});

// Owner, 2026-11-30: «سلة المحذوفات» on the nasheed site, nasheeds only. Seeing
// and restoring need nasheeds.delete; deleting for good needs nasheeds.purge.
test("the nasheed bin: list and restore need nasheeds.delete, deleting for good needs nasheeds.purge", async () => {
  const guest = await setup();
  try {
    for (const [method, path] of [["GET", "/trash"], ["POST", "/trash/t1/restore"], ["DELETE", "/trash/t1"]]) {
      assert.equal((await guest.call(method, path)).status, 401, `${method} ${path}`);
    }
  } finally { await guest.close(); }

  const editOnly = await setup({ keys: ["nasheeds.edit"] });
  try {
    assert.equal((await editOnly.call("GET", "/trash", { session: true })).status, 403);
    assert.equal((await editOnly.call("POST", "/trash/t1/restore", { session: true })).status, 403);
    assert.equal((await editOnly.call("DELETE", "/trash/t1", { session: true })).status, 403);
    assert.deepEqual(editOnly.calls, []);
  } finally { await editOnly.close(); }

  const deleter = await setup({ keys: ["nasheeds.delete"] });
  try {
    assert.equal((await deleter.call("GET", "/trash", { session: true })).status, 200);
    assert.equal((await deleter.call("POST", "/trash/t1/restore", { session: true })).status, 200);
    assert.equal((await deleter.call("DELETE", "/trash/t1", { session: true })).status, 403);
    assert.deepEqual(deleter.calls, ["trash.list", "trash.restore:t1"]);
  } finally { await deleter.close(); }

  const purger = await setup({ keys: ["nasheeds.delete", "nasheeds.purge"] });
  try {
    assert.equal((await purger.call("DELETE", "/trash/t1", { session: true })).status, 200);
    assert.deepEqual(purger.calls, ["trash.purge:t1"]);
  } finally { await purger.close(); }
});

// ---- A nasheed's recording (owner, 2026-12-03) ----
function multipart(fields, file) {
  const b = "----nasheedtest";
  const parts = Object.entries(fields).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (file) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="audio"; filename="${file.name}"\r\nContent-Type: audio/mpeg\r\n\r\n`), file.buffer, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${b}--\r\n`));
  return { raw: Buffer.concat(parts), headers: { "Content-Type": `multipart/form-data; boundary=${b}` } };
}

test("a guest streams a recording by range, never gzipped and cacheable", async () => {
  const w = await setup();
  try {
    const part = await w.call("GET", `/public/${WITH_AUDIO}/audio`, { headers: { Range: "bytes=0-1", "Accept-Encoding": "gzip" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), `bytes 0-1/${SOUND.length}`);
    assert.equal(part.headers.get("content-length"), "2");
    assert.equal(part.headers.get("content-type"), "audio/mpeg");
    assert.equal(part.headers.get("accept-ranges"), "bytes");
    assert.equal(part.headers.get("content-encoding"), undefined);
    assert.equal(part.headers.get("cache-control"), "private, max-age=86400");
    assert.equal(part.headers.get("etag"), `"${Date.parse(AUDIO_AT)}"`);
    assert.deepEqual([...part.bytes], [...SOUND.subarray(0, 2)]);

    const open = await w.call("GET", `/public/${WITH_AUDIO}/audio`, { headers: { Range: "bytes=990-" } });
    assert.equal(open.status, 206);
    assert.equal(open.headers.get("content-range"), `bytes 990-999/${SOUND.length}`);
    assert.equal(open.bytes.length, 10);

    const whole = await w.call("GET", `/public/${WITH_AUDIO}/audio`);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("content-length"), String(SOUND.length));
    assert.ok(whole.bytes.equals(SOUND));
    assert.ok(w.calls.includes(`stream:drive-1:0-${SOUND.length - 1}`));
    assert.ok(!JSON.stringify(whole.headers.get("etag")).includes("drive-1"));
  } finally { await w.close(); }
});

test("a recording answers 304 for the same version, 416 past the end, 404 without one, 503 when Drive fails", async () => {
  const w = await setup();
  try {
    const same = await w.call("GET", `/public/${WITH_AUDIO}/audio`, { headers: { "If-None-Match": `"${Date.parse(AUDIO_AT)}"` } });
    assert.equal(same.status, 304);
    const past = await w.call("GET", `/public/${WITH_AUDIO}/audio`, { headers: { Range: "bytes=999999-" } });
    assert.equal(past.status, 416);
    assert.equal(past.headers.get("content-range"), `bytes */${SOUND.length}`);
    const none = await w.call("GET", `/public/${ID}/audio`);
    assert.equal(none.status, 404);
    assert.equal(none.body.code, "NO_AUDIO");
  } finally { await w.close(); }
  const down = await setup({ driveDown: true });
  try {
    const r = await down.call("GET", `/public/${WITH_AUDIO}/audio`);
    assert.equal(r.status, 503);
    assert.match(r.body.message, /[\u0600-\u06FF]/);
  } finally { await down.close(); }
});

test("uploading a recording needs nasheeds.edit and passes the file, name and version on", async () => {
  const only = await setup({ keys: ["nasheeds.create"] });
  try {
    const form = multipart({ updatedAt: NASHEED.updatedAt }, { name: "a.mp3", buffer: SOUND });
    assert.equal((await only.call("PUT", `/${ID}/audio`, { session: true, ...form })).status, 403);
    assert.equal((await only.call("DELETE", `/${ID}/audio`, { session: true, body: { updatedAt: NASHEED.updatedAt } })).status, 403);
    assert.equal((await only.call("PUT", `/${ID}/audio`, form)).status, 401);
    assert.deepEqual(only.calls, []);
  } finally { await only.close(); }
  const w = await setup();
  try {
    const form = multipart({ updatedAt: NASHEED.updatedAt }, { name: "a.mp3", buffer: SOUND });
    const up = await w.call("PUT", `/${ID}/audio`, { session: true, ...form });
    assert.equal(up.status, 200);
    assert.deepEqual(up.body.nasheed.audio, { size: SOUND.length, updatedAt: AUDIO_AT });
    assert.deepEqual(w.calls, [`setAudio:${ID}:a.mp3:${SOUND.length}:${NASHEED.updatedAt}:-:900000002`]);
    const missing = await w.call("PUT", `/${ID}/audio`, { session: true, ...multipart({ updatedAt: NASHEED.updatedAt }) });
    assert.equal(missing.status, 400);
    const gone = await w.call("DELETE", `/${ID}/audio`, { session: true, body: { updatedAt: NASHEED.updatedAt } });
    assert.equal(gone.status, 200);
    assert.equal(gone.body.nasheed.audio, null);
    assert.ok(w.calls.includes(`removeAudio:${ID}:${NASHEED.updatedAt}`));
  } finally { await w.close(); }
});

// Any file, any size, with an optional cut (owner, 2026-12-05). The upload
// is written to a temporary file, never held in memory, and always removed.
test("any file of any size is accepted, with the cut, and its temporary file is removed after", async () => {
  const fsx = require("node:fs");
  const w = await setup();
  try {
    const big = Buffer.alloc(45 * 1024 * 1024, 1);
    const r = await w.call("PUT", `/${ID}/audio`, { session: true, ...multipart({ updatedAt: NASHEED.updatedAt, from: "11:40", to: "17:05" }, { name: "\u062D\u0641\u0644\u0629.mp4", buffer: big }) });
    assert.equal(r.status, 200);
    assert.deepEqual(w.calls, [`setAudio:${ID}:\u062D\u0641\u0644\u0629.mp4:${big.length}:${NASHEED.updatedAt}:11:40-17:05:900000002`]);
    assert.equal(fsx.existsSync(w.uploads[0]), false);
  } finally { await w.close(); }
  const bad = await setup({ failUpload: true });
  try {
    const r = await bad.call("PUT", `/${ID}/audio`, { session: true, ...multipart({ updatedAt: NASHEED.updatedAt }, { name: "x.bin", buffer: SOUND }) });
    assert.equal(r.status, 400);
    assert.equal(fsx.existsSync(bad.uploads[0]), false);
  } finally { await bad.close(); }
});

test("an Arabic file name reaches the service whole", async () => {
  const w = await setup();
  try {
    const form = multipart({ updatedAt: NASHEED.updatedAt }, { name: "أوقدت.mp3", buffer: SOUND });
    assert.equal((await w.call("PUT", `/${ID}/audio`, { session: true, ...form })).status, 200);
    assert.ok(w.calls[0].includes(":أوقدت.mp3:"), w.calls[0]);
  } finally { await w.close(); }
});

test("a listener who leaves mid-recording stops the download from Drive", async () => {
  const { Readable } = require("node:stream");
  let destroyed = false;
  const endless = new Readable({ read() { this.push(Buffer.alloc(10, 1)); } });
  endless.on("close", () => { destroyed = true; });
  const w = await setup({ endless });
  try {
    await new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: w.port, method: "GET", path: `/api/nasheed/public/${WITH_AUDIO}/audio`, headers: { Host: "nasheed.example.test" } }, (res) => {
        res.once("data", () => { req.destroy(); resolve(); });
      });
      req.on("error", () => {});
      req.on("close", resolve);
      req.end();
    });
    for (let i = 0; i < 50 && !destroyed; i += 1) await new Promise((r) => setTimeout(r, 10));
    assert.equal(destroyed, true);
  } finally { await w.close(); }
});

test("a recording from a link needs nasheeds.edit and passes the link, the cut and the version on; the old YouTube path still works", async () => {
  const body = { url: "https://www.facebook.com/watch?v=1", updatedAt: NASHEED.updatedAt, from: "0:30", to: "" };
  const only = await setup({ keys: ["nasheeds.create"] });
  try {
    assert.equal((await only.call("PUT", `/${ID}/audio/link`, { session: true, body })).status, 403);
    assert.equal((await only.call("PUT", `/${ID}/audio/link`, { body })).status, 401);
    assert.equal((await only.call("PUT", `/${ID}/audio/youtube`, { session: true, body })).status, 403);
    assert.deepEqual(only.calls, []);
  } finally { await only.close(); }
  const w = await setup();
  try {
    const r = await w.call("PUT", `/${ID}/audio/link`, { session: true, body });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.nasheed.audio, { size: 9, updatedAt: AUDIO_AT });
    const old = await w.call("PUT", `/${ID}/audio/youtube`, { session: true, body: { url: "https://youtu.be/gcWzMyFBa7Y", updatedAt: NASHEED.updatedAt } });
    assert.equal(old.status, 200);
    assert.deepEqual(w.calls, [
      `link:${ID}:${body.url}:${body.updatedAt}:0:30-:900000002`,
      `link:${ID}:https://youtu.be/gcWzMyFBa7Y:${NASHEED.updatedAt}:-:900000002`,
    ]);
  } finally { await w.close(); }
});

// Merging nasheeds (owner, 2026-12-05): it changes content and deletes, so it
// needs both nasheeds.edit and nasheeds.delete.
test("merging needs both nasheeds.edit and nasheeds.delete and passes the title and the order on", async () => {
  const body = { title: "طلع البدر", items: [{ _id: "c".repeat(24), updatedAt: "x" }, { _id: ID, updatedAt: "y" }] };
  for (const keys of [["nasheeds.edit"], ["nasheeds.delete"]]) {
    const only = await setup({ keys });
    try {
      assert.equal((await only.call("POST", "/merge", { session: true, body })).status, 403, keys.join());
      assert.deepEqual(only.calls, []);
    } finally { await only.close(); }
  }
  const w = await setup();
  try {
    assert.equal((await w.call("POST", "/merge", { body })).status, 401);
    const r = await w.call("POST", "/merge", { session: true, body });
    assert.equal(r.status, 200);
    assert.equal(r.body.nasheed.title, "طلع البدر");
    assert.deepEqual(w.calls, [`merge:طلع البدر:${"c".repeat(24)},${ID}:900000002`]);
  } finally { await w.close(); }
});

// «قوائم المناسبات» (owner, 2026-12-06): anyone reads; anyone signed in to
// the nasheed site, whatever key they hold, creates, edits and deletes.
test("occasion lists: guests read, anyone signed in writes", async () => {
  const w = await setup({ keys: ["nasheeds.create"] });
  try {
    const list = await w.call("GET", "/occasions");
    assert.equal(list.status, 200);
    assert.equal(list.body.occasions[0].name, "حفل");
    assert.equal(list.headers.get("cache-control"), "no-store");
    assert.equal((await w.call("GET", `/occasions/${ID}`)).body.occasion._id, ID);
    assert.equal((await w.call("GET", `/occasions/${"b".repeat(24)}`)).status, 404);
    for (const [method, path] of [["POST", "/occasions"], ["PUT", `/occasions/${ID}`], ["DELETE", `/occasions/${ID}`]]) {
      assert.equal((await w.call(method, path, { body: { name: "x" } })).status, 401, `${method} ${path}`);
    }
    assert.equal((await w.call("POST", "/occasions", { session: true, body: { name: "ليلة" } })).body.occasion.name, "ليلة");
    assert.equal((await w.call("PUT", `/occasions/${ID}`, { session: true, body: { name: "ليلة", updatedAt: "now" } })).status, 200);
    const stale = await w.call("PUT", `/occasions/${ID}`, { session: true, body: { name: "ليلة", updatedAt: "old" } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, "STALE");
    assert.equal((await w.call("DELETE", `/occasions/${ID}`, { session: true, body: { updatedAt: "now" } })).status, 200);
    assert.deepEqual(w.calls.filter((c) => /^occasions\.(create|update|remove)/.test(c)), [
      "occasions.create:ليلة:900000002", `occasions.update:${ID}:now:900000002`, `occasions.update:${ID}:old:900000002`, `occasions.remove:${ID}:now:900000002`,
    ]);
    assert.equal(w.calls.some((c) => /^(update|remove)$/.test(c)), false);
  } finally { await w.close(); }
});

// «قوائم المناسبات», like the main system (owner, 2026-12-06): one browser
// tab at a time edits a list. The tab holds the lock while the edit page is
// open (heartbeat), another tab is told who holds it, and a save or delete
// from another tab is refused while it is held. A lock left without a
// heartbeat for 120 s lapses.
test("occasion lists: one tab edits at a time", async () => {
  const w = await setup();
  const tab = (id) => ({ session: true, headers: { "X-Client-Id": id } });
  const lock = `/occasions/${ID}/lock`;
  try {
    assert.equal((await w.call("POST", lock, { headers: { "X-Client-Id": "a" } })).status, 401);
    assert.equal((await w.call("POST", lock, { session: true })).status, 400);
    assert.equal((await w.call("POST", `/occasions/nope/lock`, tab("a"))).status, 404);
    // A list that does not exist is not locked (review 2026-12-07).
    assert.equal((await w.call("POST", `/occasions/${"b".repeat(24)}/lock`, tab("a"))).status, 404);
    // Nobody holds it: a save from a tab without an id passes.
    assert.equal((await w.call("PUT", `/occasions/${ID}`, { session: true, body: { name: "x", updatedAt: "now" } })).status, 200);
    assert.equal((await w.call("POST", lock, tab("a"))).status, 200);
    // The same tab again (a refresh) keeps it.
    assert.equal((await w.call("POST", lock, tab("a"))).status, 200);
    const other = await w.call("POST", lock, tab("b"));
    assert.equal(other.status, 423);
    assert.equal(other.body.code, "LOCKED");
    assert.equal(other.body.holder.name, "منشد");
    assert.match(other.body.message, /مفتوح الآن لدى منشد/);
    // Another tab cannot save or delete meanwhile; the holder can.
    assert.equal((await w.call("PUT", `/occasions/${ID}`, { ...tab("b"), body: { name: "x", updatedAt: "now" } })).status, 423);
    assert.equal((await w.call("DELETE", `/occasions/${ID}`, tab("b"))).status, 423);
    // A tab without an id is refused too while someone holds it.
    assert.equal((await w.call("PUT", `/occasions/${ID}`, { session: true, body: { name: "x", updatedAt: "now" } })).status, 423);
    assert.equal((await w.call("DELETE", `/occasions/${ID}`, { session: true })).status, 423);
    assert.equal((await w.call("PUT", `/occasions/${ID}`, { ...tab("a"), body: { name: "x", updatedAt: "now" } })).status, 200);
    // Heartbeat: the holder 200, another tab 410.
    assert.equal((await w.call("POST", `${lock}/heartbeat`, tab("a"))).status, 200);
    assert.equal((await w.call("POST", `${lock}/heartbeat`, tab("b"))).status, 410);
    // Release by another tab does nothing; by the holder frees it.
    await w.call("POST", `${lock}/release`, tab("b"));
    assert.equal((await w.call("POST", lock, tab("b"))).status, 423);
    assert.equal((await w.call("POST", `${lock}/release`, tab("a"))).status, 200);
    assert.equal((await w.call("POST", lock, tab("b"))).status, 200);
    // A tab closing sends its id in the body (sendBeacon sets no headers).
    assert.equal((await w.call("POST", `${lock}/release`, { session: true, body: { clientId: "b" } })).status, 200);
    assert.equal((await w.call("POST", lock, tab("a"))).status, 200);
    // No heartbeat for 120 s: the lock lapses and another tab gets it.
    w.lockClock.now += 121 * 1000;
    assert.equal((await w.call("POST", lock, tab("b"))).status, 200);
  } finally { await w.close(); }
});
