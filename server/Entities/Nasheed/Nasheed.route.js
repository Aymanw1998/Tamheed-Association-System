const express = require("express");
const multer = require("multer");
const { parseRange } = require("../../utils/byteRange");
const { repairMisencodedText } = require("../../utils/textEncoding");
const { requireNasheedHost } = require("../../middleware/requireNasheed");
const { rateLimit } = require("../../middleware/rateLimit");
const { requirePermission } = require("../../middleware/permissionMiddleware");
const { logWithSource } = require("../../middleware/logger");
const { lockedMessage } = require("../../middleware/lockGuard");
const { lockOwner } = require("../../utils/permissions");

// The nasheed site's API (owner, 2026-11-27), only on NASHEED_HOST.
// Guests read: the list and one nasheed, title and lines only. Adding,
// editing, deleting and the undo need the nasheed session and each its own
// key: nasheeds.create, .edit, .delete (Codex, 2026-11-28).
// Nothing is cached, and search engines are asked not to list the site.
const publicView = (n) => ({ _id: n._id, title: n.title, lines: n.lines, updatedAt: n.updatedAt, audio: n.audio || null });

// Per IP, and a band on one Wi-Fi shares one address: 600 a minute lets
// thirty phones open page after page, and still stops a scraper.
const limitPublic = rateLimit({ windowMs: 60 * 1000, max: 600, scope: "nasheed-public" });
const limitLogin = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, scope: "nasheed-login" });

// The longest nasheed the service accepts (300 lines, 200 characters a half,
// Arabic with tashkeel at two bytes a letter) is about 250 KB of JSON, past
// the site-wide 100 KB (Codex, 2026-11-28). Mounted on /api/nasheed before
// the site-wide parser, which then leaves the parsed body alone.
const nasheedJson = express.json({ limit: "512kb" });

const SERVER_ERROR = "حدث خطأ غير متوقع، حاول مرة أخرى";
const DRIVE_DOWN = "تعذّر الوصول إلى التسجيل الآن. حاول مرة أخرى بعد قليل.";
const NO_FILE = "اختر ملف صوت أو فيديو";

// One file per upload (owner, 2026-12-03): any audio or video of any size
// (owner, 2026-12-05), so it is written to a temporary file, never held in
// memory, and removed when the request ends, whatever happened.
function audioUpload() {
  const os = require("os");
  const fs = require("fs");
  const upload = multer({ dest: os.tmpdir(), limits: { files: 1 } }).single("audio");
  return (req, res, next) => {
    res.on("close", () => { if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {}); });
    upload(req, res, (error) => {
      if (!error) return next();
      return res.status(400).json({ ok: false, code: "BAD_AUDIO", message: NO_FILE });
    });
  };
}

const NOT_IN_BIN = { ok: false, code: "NOT_FOUND", message: "الأنشودة غير موجودة في سلة المحذوفات" };

const handle = (work) => async (req, res) => {
  try {
    return res.status(200).json({ ok: true, ...((await work(req)) || {}) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, code: error.code, message: error.message });
    logWithSource("Nasheed", error);
    return res.status(500).json({ ok: false, message: SERVER_ERROR });
  }
};

const OCCASION_ID = /^[0-9a-fA-F]{24}$/;
const NOT_A_LIST = { ok: false, code: "NOT_FOUND", message: "القائمة غير موجودة" };
const NO_CLIENT = { ok: false, code: "NO_CLIENT", message: "معرّف المتصفح مفقود" };
const lockedBody = (holder) => ({ ok: false, code: "LOCKED", holder, message: lockedMessage(holder) });
const clientIdOf = (req) => {
  const id = req.get("X-Client-Id") || (typeof req.body?.clientId === "string" ? req.body.clientId : "");
  return id && id.length <= 100 ? id : "";
};
// The list's lock key and the tab; the lock routes need the tab, a save or a
// delete from a tab without one (opened before this change) is checked as nobody's.
const occasionLock = (req, res, next) => {
  if (!OCCASION_ID.test(String(req.params.id))) return res.status(404).json(NOT_A_LIST);
  req.lockKey = `occasion:${String(req.params.id).toLowerCase()}`;
  req.clientId = clientIdOf(req);
  if (!req.clientId && /\/lock(\/|$)/.test(req.path)) return res.status(400).json(NO_CLIENT);
  return next();
};
const lockRoute = (work) => async (req, res, next) => {
  try {
    return await work(req, res, next);
  } catch (error) {
    logWithSource("Nasheed.lock", error);
    return res.status(500).json({ ok: false, message: SERVER_ERROR });
  }
};

function createNasheedRouter({ library, bin, trash, auth, requireNasheed, audit, store, occasions, locks }) {
  const router = express.Router();
  // A save or a delete while another tab holds the list's lock is refused (423).
  const freeOrMine = lockRoute(async (req, res, next) => {
    const holder = await locks().holderOf(req.lockKey, req.clientId || null);
    return holder ? res.status(423).json(lockedBody(holder)) : next();
  });
  router.use(requireNasheedHost, (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Robots-Tag", "noindex");
    next();
  });

  router.get("/public", limitPublic, handle(async () => ({ nasheeds: (await library().list()).map(publicView) })));
  // A nasheed's recording for anyone (owner, 2026-12-03), streamed from Drive
  // by byte range; the browser may keep it a day, and the ?v= in its address
  // changes with each new recording.
  router.get("/public/:id/audio", limitPublic, async (req, res) => {
    let file;
    try {
      file = await library().audioFile(req.params.id);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ ok: false, code: error.code, message: error.message });
      logWithSource("Nasheed.audio", error);
      return res.status(500).json({ ok: false, message: SERVER_ERROR });
    }
    const etag = `"${new Date(file.updatedAt).getTime()}"`;
    res.set({ "Cache-Control": "private, max-age=86400", ETag: etag, "Accept-Ranges": "bytes", "Content-Type": file.mimeType });
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    const range = parseRange(req.headers.range, file.size);
    if (range === "unsatisfiable") {
      res.set("Content-Range", `bytes */${file.size}`);
      return res.status(416).end();
    }
    const { start, end } = range || { start: 0, end: file.size - 1 };
    let stream;
    try {
      stream = await store().stream(file.fileId, { start, end });
    } catch (error) {
      logWithSource("Nasheed.audio.stream", error);
      res.set("Cache-Control", "no-store");
      return res.status(503).json({ ok: false, code: "DRIVE_DOWN", message: DRIVE_DOWN });
    }
    res.status(range ? 206 : 200);
    res.set("Content-Length", String(end - start + 1));
    if (range) res.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
    stream.on("error", (error) => { logWithSource("Nasheed.audio.stream", error); res.destroy(error); });
    // A listener who seeks or leaves closes the answer: stop reading from Drive too.
    res.on("close", () => { if (!stream.destroyed) stream.destroy(); });
    return stream.pipe(res);
  });
  router.get("/public/:id", limitPublic, handle(async (req) => ({ nasheed: publicView(await library().get(req.params.id)) })));

  router.post("/login", limitLogin, auth.login);
  router.post("/logout", auth.logout);
  router.get("/me", requireNasheed, auth.me);

  // «قوائم المناسبات» (owner, 2026-12-06): every saved list is public; anyone
  // signed in to the nasheed site creates, edits and deletes them, as anyone
  // signed in built the one-off «بناء قائمة» before. Declared before "/:id".
  router.get("/occasions", limitPublic, handle(async () => ({ occasions: await occasions().list() })));
  router.get("/occasions/:id", limitPublic, handle(async (req) => ({ occasion: await occasions().get(req.params.id) })));
  router.post("/occasions", requireNasheed, handle(async (req) => ({ occasion: await occasions().create(req.body || {}, req) })));
  router.put("/occasions/:id", requireNasheed, occasionLock, freeOrMine, handle(async (req) => ({ occasion: await occasions().update(req.params.id, req.body || {}, req) })));
  router.delete("/occasions/:id", requireNasheed, occasionLock, freeOrMine, handle((req) => occasions().remove(req.params.id, req.body || {}, req)));
  // One tab edits a list at a time, as in the main system (owner, 2026-12-06):
  // the same lock service and timings (services/locks.js: lapses 120 s after
  // the last heartbeat), held by the browser tab (X-Client-Id; the tab
  // closing sends it in the body, as sendBeacon sets no headers).
  router.post("/occasions/:id/lock", requireNasheed, occasionLock, lockRoute(async (req, res) => {
    try { await occasions().exists(req.params.id); } catch (error) {
      if (error.status === 404) return res.status(404).json(NOT_A_LIST);
      throw error;
    }
    const result = await locks().acquire(req.lockKey, { clientId: req.clientId, userId: req.actor.id, ...lockOwner(req.actor) });
    if (result.ok) return res.status(200).json({ ok: true });
    return res.status(423).json(lockedBody(result.holder));
  }));
  router.post("/occasions/:id/lock/heartbeat", requireNasheed, occasionLock, lockRoute(async (req, res) => (
    (await locks().heartbeat(req.lockKey, req.clientId)) ? res.status(200).json({ ok: true }) : res.status(410).json({ ok: false, code: "LOST" })
  )));
  router.post("/occasions/:id/lock/release", requireNasheed, occasionLock, lockRoute(async (req, res) => {
    await locks().release(req.lockKey, req.clientId);
    return res.status(200).json({ ok: true });
  }));

  // requireNasheed lets in anyone holding one of the keys; each write checks
  // its own here (and stays visible to test/route-guards.test.js).
  router.post("/", requireNasheed, requirePermission("nasheeds.create"), handle(async (req) => ({ nasheed: await library().create(req.body || {}, req) })));
  // Merging nasheeds into one (owner, 2026-12-05): it changes content and
  // deletes, so it needs both keys.
  router.post("/merge", requireNasheed, requirePermission("nasheeds.delete"), requirePermission("nasheeds.edit"), handle(async (req) => ({ nasheed: await library().merge(req.body || {}, req) })));
  router.put("/:id", requireNasheed, requirePermission("nasheeds.edit"), handle(async (req) => ({ nasheed: await library().update(req.params.id, req.body || {}, req) })));
  // A nasheed's recording (owner, 2026-12-03): whoever may edit the nasheed.
  router.put("/:id/audio", requireNasheed, requirePermission("nasheeds.edit"), audioUpload(), handle(async (req) => {
    if (!req.file) throw Object.assign(new Error(NO_FILE), { status: 400, code: "BAD_AUDIO" });
    const { path, originalname } = req.file;
    const { updatedAt, from, to } = req.body || {};
    // multer reads the file name as latin1; an Arabic name comes back whole.
    return { nasheed: await library().setAudioFromFile(req.params.id, { path, name: repairMisencodedText(originalname), updatedAt, from, to }, req) };
  }));
  // Or the sound of one video from a link (YouTube 2026-12-04, other sites
  // 2026-12-05), optionally cut: converted on the server, which may take
  // minutes (nginx gives these paths 30). /youtube is the old name, kept for
  // a screen still open from before.
  const fromLink = handle(async (req) => {
    const { url, updatedAt, from, to } = req.body || {};
    return { nasheed: await library().setAudioFromLink(req.params.id, { url, updatedAt, from, to }, req) };
  });
  router.put("/:id/audio/link", requireNasheed, requirePermission("nasheeds.edit"), fromLink);
  router.put("/:id/audio/youtube", requireNasheed, requirePermission("nasheeds.edit"), fromLink);
  router.delete("/:id/audio", requireNasheed, requirePermission("nasheeds.edit"), handle(async (req) => ({ nasheed: await library().removeAudio(req.params.id, req.body || {}, req) })));
  router.delete("/:id", requireNasheed, requirePermission("nasheeds.delete"), handle((req) => library().remove(req.params.id, req)));

  // «سلة المحذوفات» of the nasheed site (owner, 2026-11-30): nasheeds only, and
  // no longer in the main system's bin. Seeing and restoring need
  // nasheeds.delete; deleting for good also needs nasheeds.purge (the
  // controller checks both). "/:id" above takes one segment, so never these.
  router.get("/trash", requireNasheed, requirePermission("nasheeds.delete"), (req, res) => trash().list(req, res));
  router.post("/trash/:id/restore", requireNasheed, requirePermission("nasheeds.delete"), (req, res) => trash().restore(req, res));
  router.delete("/trash/:id", requireNasheed, requirePermission("nasheeds.purge"), (req, res) => trash().purge(req, res));

  // The «تراجع» right after a delete; older ones are restored from the bin above.
  router.post("/restore/:trashId", requireNasheed, requirePermission("nasheeds.delete"), async (req, res) => {
    try {
      const entry = await bin().get(req.params.trashId);
      if (!entry || entry.kind !== "nasheed") return res.status(404).json(NOT_IN_BIN);
      const result = await bin().restore(entry, req);
      if (!result?.ok) return res.status(result?.status || 500).json({ ok: false, code: result?.code, message: result?.message || SERVER_ERROR });
      await Promise.resolve(audit.record(req, {
        module: "nasheeds", action: "restore", targetType: "nasheed", targetId: String(entry.refId), targetLabel: entry.label,
      })).catch(() => {});
      return res.json({ ok: true, id: String(entry.refId) });
    } catch (error) {
      logWithSource("Nasheed.restore", error);
      return res.status(500).json({ ok: false, message: SERVER_ERROR });
    }
  });

  return router;
}

// Loaded on first use, so requiring this router does not pull in the database layer.
let nasheedTrash = null;
function defaultRouter() {
  const { requireNasheed } = require("../../middleware/requireNasheed");
  return createNasheedRouter({
    library: () => require("../../services/nasheeds").nasheedLibrary(),
    occasions: () => require("../../services/occasionLists").occasionLists(),
    // The main system's lock service (one Locks collection, its timings).
    locks: () => require("../Lock/Lock.route").locks,
    bin: () => require("../../services/recycleBin").recycleBin,
    trash: () => nasheedTrash || (nasheedTrash = require("../Trash/Trash.controller").createTrashController({ kinds: ["nasheed"] })),
    auth: require("./Nasheed.auth"),
    requireNasheed,
    store: () => require("../../services/nasheedAudioStore").nasheedAudioStore(),
    audit: require("../../utils/audit").audit,
  });
}

module.exports = { createNasheedRouter, defaultRouter, nasheedJson };
