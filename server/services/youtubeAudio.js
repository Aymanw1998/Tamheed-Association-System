// A nasheed's recording from a YouTube link (owner, 2026-12-04). The server
// runs yt-dlp (server/bin/yt-dlp, refreshed by deploy/update.sh; YTDLP_PATH
// overrides) with ffmpeg to take one video's sound as an MP3. Only a YouTube
// video id ever reaches yt-dlp, in an address the server writes itself, so a
// link can never make the server fetch another site or a playlist. One
// conversion at a time; each is stopped after 4 minutes.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const MAX_MINUTES = 20;
const TIMEOUT_MS = 4 * 60 * 1000;
const OUTPUT_CAP = 64 * 1024;
const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const UPLOAD_INSTEAD = "نزّل التسجيل وارفعه كملف MP3 بدل الرابط.";

// The 11-character id of one YouTube video, or null for anything else.
function youtubeId(value) {
  if (typeof value !== "string") return null;
  let text = value.trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  let id = null;
  if (host === "youtu.be") id = parts.length === 1 ? parts[0] : null;
  else if (parts.length === 1 && parts[0] === "watch") id = url.searchParams.get("v");
  else if (parts.length === 2 && ["shorts", "live", "embed"].includes(parts[0])) id = parts[1];
  return id && VIDEO_ID.test(id) ? id : null;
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

// What went wrong, for the person who pasted the link.
function failure(result) {
  if (result.missing || /ffmpeg|ffprobe/i.test(result.stderr || "")) {
    return fail(503, "YOUTUBE_OFF", "التحويل من YouTube غير مُعدّ على الخادم بعد. " + UPLOAD_INSTEAD);
  }
  if (result.timedOut) return fail(503, "YOUTUBE_TIMEOUT", "استغرق التحويل وقتًا طويلًا فتوقّف. " + UPLOAD_INSTEAD);
  const stderr = result.stderr || "";
  if (/Video unavailable|Private video|confirm your age|members[- ]only|has been removed|is not available/i.test(stderr)) {
    return fail(400, "YOUTUBE_UNAVAILABLE", "الفيديو غير متاح: خاص أو محذوف أو مقيّد.");
  }
  if (/Sign in to confirm|not a bot|HTTP Error 429|HTTP Error 403/i.test(stderr)) {
    return fail(503, "YOUTUBE_BLOCKED", "رفض YouTube التنزيل من الخادم الآن. " + UPLOAD_INSTEAD);
  }
  return fail(503, "YOUTUBE_ERROR", "تعذّر تحويل الفيديو. حاول مرة أخرى، أو " + UPLOAD_INSTEAD);
}

function createYoutubeAudio({
  run = runTool,
  bin = process.env.YTDLP_PATH || path.join(__dirname, "..", "bin", "yt-dlp"),
  tmpRoot = os.tmpdir(),
  timeoutMs = TIMEOUT_MS,
} = {}) {
  let busy = false;

  // { buffer, title } of one video's sound as MP3.
  async function toMp3(videoId) {
    if (!VIDEO_ID.test(String(videoId))) throw fail(400, "BAD_LINK", "رابط YouTube غير صالح");
    if (busy) throw fail(429, "BUSY", "يجري تحويل تسجيل آخر الآن. حاول مرة أخرى بعد دقيقة.");
    busy = true;
    let dir = null;
    try {
      dir = await fs.promises.mkdtemp(path.join(tmpRoot, "nasheed-yt-"));
      const args = [
        "--no-config", "--no-playlist", "--no-progress", "--encoding", "utf-8",
        "--use-extractors", "youtube",
        "--js-runtimes", `node:${process.execPath}`,
        "--match-filter", `duration <= ${MAX_MINUTES * 60}`,
        "-f", "bestaudio", "-x", "--audio-format", "mp3", "--audio-quality", "128K",
        "-o", path.join(dir, "audio.%(ext)s"),
        "--print", "after_move:title",
        "--", `https://www.youtube.com/watch?v=${videoId}`,
      ];
      const result = await run(bin, args, { timeoutMs });
      if (result.missing || result.timedOut || result.code !== 0) throw failure(result);
      const file = path.join(dir, "audio.mp3");
      // yt-dlp skips a video that fails --match-filter and still exits 0.
      if (!fs.existsSync(file)) throw fail(400, "TOO_LONG", `الفيديو أطول من ${MAX_MINUTES} دقيقة`);
      const title = String(result.stdout || "").split(/\r?\n/).map((line) => line.trim()).find(Boolean) || videoId;
      return { buffer: await fs.promises.readFile(file), title };
    } finally {
      busy = false;
      if (dir) await fs.promises.rm(dir,{ recursive: true, force: true }).catch(() => {});
    }
  }

  return { toMp3 };
}

let shared = null;
const youtubeAudio = () => shared || (shared = createYoutubeAudio());

module.exports = { youtubeId, runTool, createYoutubeAudio, youtubeAudio, MAX_MINUTES };
