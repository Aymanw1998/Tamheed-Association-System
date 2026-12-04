// A nasheed's recording from a YouTube link (owner, 2026-12-04): only one
// YouTube video by its id, one conversion at a time, errors in Arabic.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { youtubeId, runTool, createYoutubeAudio, MAX_MINUTES } = require("../services/youtubeAudio");

const VID = "gcWzMyFBa7Y";

test("youtubeId takes the video id from every YouTube link form", () => {
  for (const url of [
    `https://youtu.be/${VID}?si=UKmVcq5FP6bxivHh`,
    `https://www.youtube.com/watch?v=${VID}`,
    `https://youtube.com/watch?v=${VID}&list=PL123&index=2`,
    `https://m.youtube.com/watch?v=${VID}`,
    `https://music.youtube.com/watch?v=${VID}`,
    `https://www.youtube.com/shorts/${VID}`,
    `https://www.youtube.com/live/${VID}?feature=share`,
    `https://www.youtube.com/embed/${VID}`,
    `  www.youtube.com/watch?v=${VID}  `,
    `youtu.be/${VID}`,
  ]) assert.equal(youtubeId(url), VID, url);
});

test("youtubeId refuses anything that is not one YouTube video", () => {
  for (const url of [
    "", null, 42, "LINK",
    `https://evil.example/watch?v=${VID}`,
    `https://youtube.com.evil.example/watch?v=${VID}`,
    `https://notyoutube.com/watch?v=${VID}`,
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${VID}x`,
    `http://127.0.0.1/watch?v=${VID}`,
    `file:///etc/passwd?v=${VID}`,
    `ftp://youtube.com/watch?v=${VID}`,
    `https://user@youtube.com/watch?v=${VID}`,
    "https://www.youtube.com/@channel",
  ]) assert.equal(youtubeId(url), null, String(url));
});

// A fake yt-dlp: writes audio.mp3 into the -o folder and prints the title.
function fakeRun({ stdout = "أوقدت النار\n", write = true, fail = null, onArgs = () => {} } = {}) {
  return async (bin, args) => {
    onArgs(bin, args);
    if (fail) return fail;
    const out = args[args.indexOf("-o") + 1];
    if (write) fs.writeFileSync(path.join(path.dirname(out), "audio.mp3"), Buffer.from("ID3 sound"));
    return { code: 0, stdout, stderr: "" };
  };
}

test("toMp3 asks yt-dlp for one YouTube video's audio as MP3 and returns it with its title", async () => {
  let seen;
  const yt = createYoutubeAudio({ bin: "/opt/yt-dlp", run: fakeRun({ onArgs: (bin, args) => { seen = { bin, args }; } }) });
  const out = await yt.toMp3(VID);
  assert.equal(out.buffer.toString(), "ID3 sound");
  assert.equal(out.title, "أوقدت النار");
  assert.equal(seen.bin, "/opt/yt-dlp");
  const { args } = seen;
  assert.deepEqual(args.slice(-2), ["--", `https://www.youtube.com/watch?v=${VID}`]);
  for (const flag of ["--no-config", "--no-playlist", "-x"]) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf("--use-extractors") + 1], "youtube");
  assert.equal(args[args.indexOf("--audio-format") + 1], "mp3");
  assert.equal(args[args.indexOf("--match-filter") + 1], `duration <= ${MAX_MINUTES * 60}`);
  assert.match(args[args.indexOf("--js-runtimes") + 1], /^node:/);
});

test("toMp3 always removes its temp folder", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "yt-test-"));
  try {
    const yt = createYoutubeAudio({ bin: "x", tmpRoot: root, run: fakeRun() });
    await yt.toMp3(VID);
    await assert.rejects(createYoutubeAudio({ bin: "x", tmpRoot: root, run: fakeRun({ fail: { code: 1, stdout: "", stderr: "ERROR: boom" } }) }).toMp3(VID));
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("toMp3 falls back to the video id when no title is printed", async () => {
  const out = await createYoutubeAudio({ bin: "x", run: fakeRun({ stdout: "" }) }).toMp3(VID);
  assert.equal(out.title, VID);
});

const failWith = (fail) => createYoutubeAudio({ bin: "x", run: fakeRun({ fail }) }).toMp3(VID);
const arabic = /[؀-ۿ]/;

test("each failure answers its own code with an Arabic message", async () => {
  const cases = [
    [{ missing: true }, 503, "YOUTUBE_OFF"],
    [{ code: 1, stdout: "", stderr: "ERROR: Postprocessing: ffprobe and ffmpeg not found." }, 503, "YOUTUBE_OFF"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: Sign in to confirm you're not a bot." }, 503, "YOUTUBE_BLOCKED"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: HTTP Error 429: Too Many Requests" }, 503, "YOUTUBE_BLOCKED"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: Video unavailable" }, 400, "YOUTUBE_UNAVAILABLE"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: Private video. Sign in if you've been granted access" }, 400, "YOUTUBE_UNAVAILABLE"],
    [{ timedOut: true }, 503, "YOUTUBE_TIMEOUT"],
    [{ code: 1, stdout: "", stderr: "ERROR: something new" }, 503, "YOUTUBE_ERROR"],
  ];
  for (const [fail, status, code] of cases) {
    await assert.rejects(failWith(fail), (e) => e.status === status && e.code === code && arabic.test(e.message), code);
  }
});

test("a video past the length limit is refused as too long", async () => {
  const yt = createYoutubeAudio({ bin: "x", run: fakeRun({ write: false, stdout: "" }) });
  await assert.rejects(yt.toMp3(VID), (e) => e.status === 400 && e.code === "TOO_LONG" && e.message.includes(String(MAX_MINUTES)));
});

test("one conversion at a time: a second one meanwhile answers 429 BUSY, and the next one runs", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const slow = fakeRun();
  const yt = createYoutubeAudio({ bin: "x", run: async (...a) => { await gate; return slow(...a); } });
  const first = yt.toMp3(VID);
  await assert.rejects(yt.toMp3(VID), (e) => e.status === 429 && e.code === "BUSY" && arabic.test(e.message));
  release();
  await first;
  await yt.toMp3(VID);
});

test("runTool reports a missing program, kills one that runs too long, and collects its output", async () => {
  assert.equal((await runTool(path.join(os.tmpdir(), "no-such-yt-dlp-here"), [], { timeoutMs: 5000 })).missing, true);
  const slow = await runTool(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 200 });
  assert.equal(slow.timedOut, true);
  const ok = await runTool(process.execPath, ["-e", "process.stdout.write('أ'); process.stderr.write('e'); process.exit(3)"], { timeoutMs: 5000 });
  assert.deepEqual([ok.code, ok.stdout, ok.stderr], [3, "أ", "e"]);
});

test("a temp folder that cannot be made does not leave the converter busy", async () => {
  const yt = createYoutubeAudio({ bin: "x", tmpRoot: path.join(os.tmpdir(), "no-such-folder-yt", "deeper"), run: fakeRun() });
  await assert.rejects(yt.toMp3(VID), (e) => e.code !== "BUSY");
  await assert.rejects(yt.toMp3(VID), (e) => e.code !== "BUSY");
});
