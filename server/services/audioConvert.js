// A nasheed's recording from any video or audio (owner, 2026-12-05; YouTube
// links since 2026-12-04). Two ways in:
//  - a file of any kind (a phone video, a WhatsApp voice note, m4a, wav…),
//    turned into MP3 by ffmpeg;
//  - a link to one video on a fixed list of sites, fetched by yt-dlp
//    (server/bin/yt-dlp, refreshed by deploy/update.sh; YTDLP_PATH overrides)
//    and then turned into MP3 by ffmpeg the same way.
// Optionally cut («من» / «إلى»). No limit on size or length (owner,
// 2026-12-05); only a stuck conversion is stopped, after 30 minutes. One
// conversion at a time, files and links together.
//
// Safety: a link is accepted only on the hosts of SITES (https or http, no
// user, password or port), and yt-dlp is told to use only that site's
// extractors, never the generic one, so a link can never make the server
// fetch any other address. One video only (--no-playlist, --playlist-items 1).
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TIMEOUT_MS = 30 * 60 * 1000;
const OUTPUT_CAP = 64 * 1024;
// Below this an "MP3" holds no sound: a cut past the end, or a silent file.
const EMPTY_MP3_BYTES = 1024;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

// The sites a link may come from (owner, 2026-12-05). extractors are yt-dlp's
// extractor names (regexes) for that site alone.
const SITES = [
  { site: "youtube", hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"], extractors: ["youtube"] },
  { site: "facebook", hosts: ["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.watch"], extractors: ["facebook.*"] },
  { site: "instagram", hosts: ["instagram.com", "www.instagram.com"], extractors: ["instagram.*"] },
  { site: "tiktok", hosts: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"], extractors: ["tiktok.*", "vm\\.tiktok"] },
  { site: "soundcloud", hosts: ["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com", "on.soundcloud.com"], extractors: ["soundcloud.*"] },
  { site: "x", hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"], extractors: ["twitter.*"] },
  { site: "vimeo", hosts: ["vimeo.com", "www.vimeo.com", "player.vimeo.com"], extractors: ["vimeo.*"] },
];
const siteOf = (host) => SITES.find((s) => s.hosts.includes(host)) || null;

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const UPLOAD_INSTEAD = "نزّل الفيديو وارفعه كملف بدل الرابط.";

// The 11-character id of one YouTube video, or null.
function youtubeIdOf(url, host) {
  const parts = url.pathname.split("/").filter(Boolean);
  let id = null;
  if (host === "youtu.be") id = parts.length === 1 ? parts[0] : null;
  else if (parts.length === 1 && parts[0] === "watch") id = url.searchParams.get("v");
  else if (parts.length === 2 && ["shorts", "live", "embed"].includes(parts[0])) id = parts[1];
  return id && VIDEO_ID.test(id) ? id : null;
}

// { site, url, key } for one video on a known site, or null for anything else.
// A YouTube link becomes the plain watch address of its id; another site's
// link is kept as typed, without its #part.
function videoLink(value) {
  if (typeof value !== "string") return null;
  let text = value.trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const site = siteOf(host);
  if (!site) return null;
  if (site.site === "youtube") {
    const id = youtubeIdOf(url, host);
    return id ? { site: "youtube", url: `https://www.youtube.com/watch?v=${id}`, key: id } : null;
  }
  if (url.pathname === "/" && !url.search) return null;
  url.hash = "";
  return { site: site.site, url: url.toString(), key: url.toString() };
}

// Seconds from "45", "m:ss" or "h:mm:ss" (Western or Arabic-Indic digits);
// null when empty. Anything else is 400 BAD_TIME.
const BAD_TIME = "اكتب الوقت هكذا: 1:30 أو 1:02:03";
function parseTime(value) {
  const text = String(value ?? "").trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  if (!text) return null;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(text)) throw fail(400, "BAD_TIME", BAD_TIME);
  const parts = text.split(":").map(Number);
  if (parts.slice(1).some((n) => n >= 60)) throw fail(400, "BAD_TIME", BAD_TIME);
  return parts.reduce((total, n) => total * 60 + n, 0);
}

// { from, to } in seconds (to null = to the end), or null for no cut.
function cutOf({ from, to } = {}) {
  const start = parseTime(from);
  const end = parseTime(to);
  if (start === null && end === null) return null;
  if (end !== null && end <= (start || 0)) throw fail(400, "BAD_CUT", "«إلى» يجب أن يكون بعد «من»");
  return { from: start || 0, to: end };
}

// Runs a program without a shell; never throws. { code, stdout, stderr } or
// { missing: true } or { timedOut: true }.
function runTool(bin, args, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    } catch (error) {
      resolve(error?.code === "ENOENT" ? { missing: true } : { code: -1, stdout: "", stderr: String(error?.message || error) });
      return;
    }
    const out = [];
    const err = [];
    let size = 0;
    const keep = (list) => (chunk) => { if (size < OUTPUT_CAP) { list.push(chunk); size += chunk.length; } };
    child.stdout.on("data", keep(out));
    child.stderr.on("data", keep(err));
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve(error?.code === "ENOENT" ? { missing: true } : { code: -1, stdout: "", stderr: String(error?.message || error) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return resolve({ timedOut: true });
      return resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    });
  });
}

const OFF = fail(503, "CONVERT_OFF", "التحويل غير مُعدّ على الخادم بعد.");
const TIMEOUT = () => fail(503, "CONVERT_TIMEOUT", "استغرق التحويل أكثر من 30 دقيقة فتوقّف. حاول مرة أخرى.");

// What went wrong with a link, for the person who pasted it.
function linkFailure(result) {
  if (result.missing) return fail(OFF.status, OFF.code, OFF.message);
  if (result.timedOut) return TIMEOUT();
  const stderr = result.stderr || "";
  // A refusal first: Instagram says "not available, rate-limit reached or login required".
  if (/Sign in to confirm|not a bot|HTTP Error 429|HTTP Error 403|login required|log in|rate-limit|cookies/i.test(stderr)) {
    return fail(503, "SITE_BLOCKED", "رفض الموقع التنزيل من الخادم الآن. " + UPLOAD_INSTEAD);
  }
  if (/Video unavailable|Private video|confirm your age|members[- ]only|has been removed|is not available|does not exist|not found/i.test(stderr)) {
    return fail(400, "VIDEO_UNAVAILABLE", "الفيديو غير متاح: خاص أو محذوف أو مقيّد.");
  }
  return fail(503, "CONVERT_ERROR", "تعذّر تنزيل الفيديو. حاول مرة أخرى، أو " + UPLOAD_INSTEAD);
}

// What went wrong while turning a file into MP3.
function fileFailure(result) {
  if (result.missing) return fail(OFF.status, OFF.code, OFF.message);
  if (result.timedOut) return TIMEOUT();
  const stderr = result.stderr || "";
  if (/matches no streams|does not contain any stream|Output file .* does not contain/i.test(stderr)) {
    return fail(400, "NO_SOUND", "لا يوجد صوت في هذا الملف.");
  }
  return fail(400, "BAD_FILE", "تعذّرت قراءة الملف: ليس تسجيلًا صوتيًا أو فيديو معروفًا.");
}

function createAudioConvert({
  run = runTool,
  ytdlp = process.env.YTDLP_PATH || path.join(__dirname, "..", "bin", "yt-dlp"),
  ffmpeg = process.env.FFMPEG_PATH || "ffmpeg",
  tmpRoot = os.tmpdir(),
  timeoutMs = TIMEOUT_MS,
} = {}) {
  let busy = false;

  // Runs work(dir) in a fresh temp folder, one at a time. The folder is
  // removed on failure; on success the caller removes it with done().
  async function oneAtATime(work) {
    if (busy) throw fail(429, "BUSY", "يجري تحويل تسجيل آخر الآن. حاول مرة أخرى بعد قليل.");
    busy = true;
    let dir = null;
    const remove = () => (dir ? fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}) : Promise.resolve());
    try {
      dir = await fs.promises.mkdtemp(path.join(tmpRoot, "nasheed-audio-"));
      const result = await work(dir);
      return { ...result, done: remove };
    } catch (error) {
      await remove();
      throw error;
    } finally {
      busy = false;
    }
  }

  // input → dir/audio.mp3: sound only, mono 128 kbps, cut when asked.
  async function toMp3(input, cut, dir) {
    const out = path.join(dir, "audio.mp3");
    const args = [
      "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
      ...(cut?.from ? ["-ss", String(cut.from)] : []),
      "-i", input,
      ...(cut && cut.to !== null ? ["-t", String(cut.to - (cut.from || 0))] : []),
      "-map", "0:a:0", "-vn", "-ac", "1", "-b:a", "128k", "-f", "mp3",
      out,
    ];
    const result = await run(ffmpeg, args, { timeoutMs });
    if (result.missing || result.timedOut || result.code !== 0) throw fileFailure(result);
    const size = fs.existsSync(out) ? (await fs.promises.stat(out)).size : 0;
    if (size < EMPTY_MP3_BYTES) {
      throw cut?.from
        ? fail(400, "CUT_PAST_END", "بداية المقطع بعد نهاية التسجيل.")
        : fail(400, "NO_SOUND", "لا يوجد صوت في هذا الملف.");
    }
    return { path: out, size };
  }

  // { path, size, done } of a file's sound as MP3.
  const fromFile = (input, cut) => oneAtATime((dir) => toMp3(input, cut, dir));

  // { path, size, title, done } of one video's sound as MP3.
  function fromLink(link, cut) {
    const site = link && SITES.find((s) => s.site === link.site);
    if (!site || videoLink(link.url)?.url !== link.url) return Promise.reject(fail(400, "BAD_LINK", "رابط غير صالح"));
    return oneAtATime(async (dir) => {
      const args = [
        "--no-config", "--no-playlist", "--playlist-items", "1", "--no-progress", "--encoding", "utf-8",
        "--use-extractors", site.extractors.join(","),
        ...(site.site === "youtube" ? ["--js-runtimes", `node:${process.execPath}`] : []),
        "-f", "bestaudio/best",
        "-o", path.join(dir, "src.%(ext)s"),
        "--print", "after_move:title",
        "--", link.url,
      ];
      const result = await run(ytdlp, args, { timeoutMs });
      if (result.missing || result.timedOut || result.code !== 0) throw linkFailure(result);
      const source = (await fs.promises.readdir(dir)).find((name) => name.startsWith("src."));
      if (!source) throw fail(400, "VIDEO_UNAVAILABLE", "لم يُعثر على فيديو في هذا الرابط.");
      const title = String(result.stdout || "").split(/\r?\n/).map((line) => line.trim()).find(Boolean) || site.site;
      return { ...(await toMp3(path.join(dir, source), cut, dir)), title };
    });
  }

  return { fromFile, fromLink };
}

let shared = null;
const audioConvert = () => shared || (shared = createAudioConvert());

module.exports = { videoLink, parseTime, cutOf, runTool, createAudioConvert, audioConvert, SITES, TIMEOUT_MS };
