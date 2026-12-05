// A nasheed's recording from any video or audio (owner, 2026-12-05): a file
// of any kind or a link from a fixed list of sites, turned into MP3 by ffmpeg,
// optionally cut, no limit on size or length, one conversion at a time.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { videoLink, parseTime, cutOf, runTool, createAudioConvert, SITES } = require("../services/audioConvert");

const VID = "gcWzMyFBa7Y";
const arabic = /[؀-ۿ]/;

test("videoLink takes one YouTube video by its id from every YouTube link form", () => {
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
  ]) assert.deepEqual(videoLink(url), { site: "youtube", url: `https://www.youtube.com/watch?v=${VID}`, key: VID }, url);
});

test("videoLink takes a link of the other sites as it is, without its #part", () => {
  const cases = [
    ["https://www.facebook.com/watch?v=123456", "facebook"],
    ["https://fb.watch/abcDEF/", "facebook"],
    ["https://www.instagram.com/reel/Cx1yZ/?igsh=x", "instagram"],
    ["https://www.tiktok.com/@band/video/7300000000000000000", "tiktok"],
    ["https://vm.tiktok.com/ZMabc/", "tiktok"],
    ["https://soundcloud.com/band/nasheed-one", "soundcloud"],
    ["https://x.com/band/status/1790000000000000000", "x"],
    ["https://twitter.com/band/status/1790000000000000000", "x"],
    ["https://vimeo.com/123456789", "vimeo"],
  ];
  for (const [url, site] of cases) {
    assert.deepEqual(videoLink(`${url}#t=10`), { site, url, key: url }, url);
  }
  assert.equal(videoLink("instagram.com/reel/Cx1yZ/").url, "https://instagram.com/reel/Cx1yZ/");
});

test("videoLink refuses any other address, so the server never fetches one", () => {
  for (const url of [
    "", null, 42, "LINK",
    `https://evil.example/watch?v=${VID}`,
    `https://youtube.com.evil.example/watch?v=${VID}`,
    "https://facebook.com.evil.example/watch?v=1",
    "https://notfacebook.com/watch?v=1",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/watch?v=short",
    `http://127.0.0.1/watch?v=${VID}`,
    "http://localhost:5000/api",
    "http://169.254.169.254/latest/meta-data",
    `file:///etc/passwd?v=${VID}`,
    `ftp://youtube.com/watch?v=${VID}`,
    `https://user@youtube.com/watch?v=${VID}`,
    "https://user:pw@www.facebook.com/watch?v=1",
    "https://www.facebook.com:8443/watch?v=1",
    "https://www.youtube.com/@channel",
  ]) assert.equal(videoLink(url), null, String(url));
});

test("every site is told to use only its own extractors, never the generic one", () => {
  for (const site of SITES) {
    assert.ok(site.extractors.length > 0, site.site);
    assert.ok(!site.extractors.some((e) => /generic|all|default/i.test(e)), site.site);
  }
});

test("parseTime reads seconds, m:ss and h:mm:ss; empty is no time", () => {
  assert.equal(parseTime(""), null);
  assert.equal(parseTime("  "), null);
  assert.equal(parseTime(undefined), null);
  assert.equal(parseTime("45"), 45);
  assert.equal(parseTime("1:05"), 65);
  assert.equal(parseTime("11:40"), 700);
  assert.equal(parseTime("1:02:03"), 3723);
  assert.equal(parseTime("٢:٣٠"), 150); // Arabic-Indic digits from a phone keyboard
  for (const bad of ["1:60", "abc", "1:2:3:4", "-5", "1.5", ":30", "1:"]) {
    assert.throws(() => parseTime(bad), (e) => e.status === 400 && e.code === "BAD_TIME" && arabic.test(e.message), bad);
  }
});

test("cutOf needs «إلى» after «من»; either may be missing", () => {
  assert.equal(cutOf({}), null);
  assert.equal(cutOf({ from: "", to: "" }), null);
  assert.deepEqual(cutOf({ from: "1:00" }), { from: 60, to: null });
  assert.deepEqual(cutOf({ to: "2:00" }), { from: 0, to: 120 });
  assert.deepEqual(cutOf({ from: "0:10", to: "0:20" }), { from: 10, to: 20 });
  for (const cut of [{ from: "0:20", to: "0:10" }, { from: "0:20", to: "0:20" }]) {
    assert.throws(() => cutOf(cut), (e) => e.status === 400 && e.code === "BAD_CUT" && arabic.test(e.message));
  }
});

// Fake tools: yt-dlp writes src.webm into its -o folder and prints the title;
// ffmpeg writes an MP3 to its last argument.
function fakeRun({ title = "أوقدت النار\n", ytFail = null, ffFail = null, mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(4000, 1)]), seen = [] } = {}) {
  return async (bin, args) => {
    seen.push({ bin, args });
    if (bin === "yt-dlp") {
      if (ytFail) return ytFail;
      const out = args[args.indexOf("-o") + 1];
      fs.writeFileSync(path.join(path.dirname(out), "src.webm"), "video");
      return { code: 0, stdout: title, stderr: "" };
    }
    if (ffFail) return ffFail;
    fs.writeFileSync(args[args.length - 1], mp3);
    return { code: 0, stdout: "", stderr: "" };
  };
}
const convert = (opts = {}, more = {}) => createAudioConvert({ ytdlp: "yt-dlp", ffmpeg: "ffmpeg", run: fakeRun(opts), ...more });
const withInput = async (work) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "convert-in-"));
  const file = path.join(dir, "clip.mp4");
  fs.writeFileSync(file, "video");
  try { return await work(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

test("fromFile turns a file into a mono 128k MP3 with ffmpeg, cut when asked, and done() removes it", async () => {
  const seen = [];
  await withInput(async (input) => {
    const out = await convert({ seen }).fromFile(input, { from: 700, to: 1025 });
    assert.ok(fs.existsSync(out.path));
    assert.equal(out.size, fs.statSync(out.path).size);
    const { bin, args } = seen[0];
    assert.equal(bin, "ffmpeg");
    assert.equal(args[args.indexOf("-ss") + 1], "700");
    assert.equal(args[args.indexOf("-t") + 1], "325");
    assert.ok(args.indexOf("-ss") < args.indexOf("-i"), "-ss before -i seeks fast");
    assert.equal(args[args.indexOf("-i") + 1], input);
    assert.equal(args[args.indexOf("-ac") + 1], "1");
    assert.equal(args[args.indexOf("-b:a") + 1], "128k");
    assert.ok(args.includes("-vn"));
    await out.done();
    assert.equal(fs.existsSync(out.path), false);
  });
});

test("fromFile without a cut takes the whole file; only «إلى» cuts from the start", async () => {
  const seen = [];
  await withInput(async (input) => {
    await (await convert({ seen }).fromFile(input, null)).done();
    await (await convert({ seen }).fromFile(input, { from: 0, to: 90 })).done();
  });
  assert.equal(seen[0].args.includes("-ss"), false);
  assert.equal(seen[0].args.includes("-t"), false);
  assert.equal(seen[1].args.includes("-ss"), false);
  assert.equal(seen[1].args[seen[1].args.indexOf("-t") + 1], "90");
});

test("no limit on length: neither tool is given a length or size cap", async () => {
  const seen = [];
  await withInput(async (input) => { await (await convert({ seen }).fromFile(input, null)).done(); });
  await (await convert({ seen }).fromLink(videoLink(`https://youtu.be/${VID}`), null)).done();
  for (const { args } of seen) {
    assert.equal(args.includes("--match-filter"), false);
    assert.equal(args.some((a) => /max-filesize|duration/.test(a)), false);
  }
});

test("fromLink downloads one video's sound with yt-dlp limited to its site, then converts and cuts it", async () => {
  const seen = [];
  const out = await convert({ seen }).fromLink(videoLink("https://www.facebook.com/watch?v=123456"), { from: 10, to: null });
  assert.equal(out.title, "أوقدت النار");
  const [yt, ff] = seen;
  assert.equal(yt.bin, "yt-dlp");
  assert.deepEqual(yt.args.slice(-2), ["--", "https://www.facebook.com/watch?v=123456"]);
  for (const flag of ["--no-config", "--no-playlist"]) assert.ok(yt.args.includes(flag), flag);
  assert.equal(yt.args[yt.args.indexOf("--playlist-items") + 1], "1");
  assert.equal(yt.args[yt.args.indexOf("--use-extractors") + 1], SITES.find((s) => s.site === "facebook").extractors.join(","));
  assert.equal(ff.bin, "ffmpeg");
  assert.match(ff.args[ff.args.indexOf("-i") + 1], /src\.webm$/);
  assert.equal(ff.args[ff.args.indexOf("-ss") + 1], "10");
  await out.done();
  assert.equal(fs.existsSync(out.path), false);
});

test("YouTube still runs with node for its scripts and the video id as the address", async () => {
  const seen = [];
  await (await convert({ seen }).fromLink(videoLink(`https://youtu.be/${VID}`), null)).done();
  const { args } = seen[0];
  assert.deepEqual(args.slice(-2), ["--", `https://www.youtube.com/watch?v=${VID}`]);
  assert.equal(args[args.indexOf("--use-extractors") + 1], "youtube");
  assert.match(args[args.indexOf("--js-runtimes") + 1], /^node:/);
});

test("the title falls back to the link when none is printed", async () => {
  const link = videoLink("https://vimeo.com/123456789");
  const out = await convert({ title: "" }).fromLink(link, null);
  assert.equal(out.title, "vimeo");
  await out.done();
});

test("each failure answers its own code with an Arabic message", async () => {
  const link = videoLink(`https://youtu.be/${VID}`);
  const yt = [
    [{ missing: true }, 503, "CONVERT_OFF"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: Sign in to confirm you're not a bot." }, 503, "SITE_BLOCKED"],
    [{ code: 1, stdout: "", stderr: "ERROR: [Instagram] x: Requested content is not available, rate-limit reached or login required" }, 503, "SITE_BLOCKED"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: HTTP Error 429: Too Many Requests" }, 503, "SITE_BLOCKED"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: Video unavailable" }, 400, "VIDEO_UNAVAILABLE"],
    [{ code: 1, stdout: "", stderr: "ERROR: [youtube] x: Private video. Sign in if you've been granted access" }, 400, "VIDEO_UNAVAILABLE"],
    [{ timedOut: true }, 503, "CONVERT_TIMEOUT"],
    [{ code: 1, stdout: "", stderr: "ERROR: something new" }, 503, "CONVERT_ERROR"],
  ];
  for (const [ytFail, status, code] of yt) {
    await assert.rejects(convert({ ytFail }).fromLink(link, null), (e) => e.status === status && e.code === code && arabic.test(e.message), code);
  }
  const ff = [
    [{ missing: true }, 503, "CONVERT_OFF"],
    [{ code: 1, stdout: "", stderr: "clip.mp4: Invalid data found when processing input" }, 400, "BAD_FILE"],
    [{ code: 1, stdout: "", stderr: "Stream map '0:a:0' matches no streams." }, 400, "NO_SOUND"],
    [{ timedOut: true }, 503, "CONVERT_TIMEOUT"],
  ];
  await withInput(async (input) => {
    for (const [ffFail, status, code] of ff) {
      await assert.rejects(convert({ ffFail }).fromFile(input, null), (e) => e.status === status && e.code === code && arabic.test(e.message), code);
    }
  });
});

test("a cut that starts after the end of the recording says so", async () => {
  await withInput(async (input) => {
    await assert.rejects(convert({ mp3: Buffer.from("ID3") }).fromFile(input, { from: 9000, to: null }),
      (e) => e.status === 400 && e.code === "CUT_PAST_END" && arabic.test(e.message));
    await assert.rejects(convert({ mp3: Buffer.from("ID3") }).fromFile(input, null),
      (e) => e.status === 400 && e.code === "NO_SOUND");
  });
});

test("every temp folder is removed after a failure too", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "convert-test-"));
  try {
    const link = videoLink(`https://youtu.be/${VID}`);
    await assert.rejects(convert({ ytFail: { code: 1, stdout: "", stderr: "ERROR: boom" } }, { tmpRoot: root }).fromLink(link, null));
    await assert.rejects(convert({ ffFail: { code: 1, stdout: "", stderr: "boom" } }, { tmpRoot: root }).fromLink(link, null));
    await (await convert({}, { tmpRoot: root }).fromLink(link, null)).done();
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("one conversion at a time, files and links together: a second meanwhile answers 429 BUSY", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const fake = fakeRun();
  const c = createAudioConvert({ ytdlp: "yt-dlp", ffmpeg: "ffmpeg", run: async (...a) => { await gate; return fake(...a); } });
  const link = videoLink(`https://youtu.be/${VID}`);
  const first = c.fromLink(link, null);
  await withInput(async (input) => {
    await assert.rejects(c.fromFile(input, null), (e) => e.status === 429 && e.code === "BUSY" && arabic.test(e.message));
  });
  release();
  await (await first).done();
  await (await c.fromLink(link, null)).done();
});

test("a stuck conversion is stopped after 30 minutes by default", () => {
  const { TIMEOUT_MS } = require("../services/audioConvert");
  assert.equal(TIMEOUT_MS, 30 * 60 * 1000);
});

test("runTool reports a missing program, kills one that runs too long, and collects its output", async () => {
  assert.equal((await runTool(path.join(os.tmpdir(), "no-such-tool-here"), [], { timeoutMs: 5000 })).missing, true);
  const slow = await runTool(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 200 });
  assert.equal(slow.timedOut, true);
  const ok = await runTool(process.execPath, ["-e", "process.stdout.write('أ'); process.stderr.write('e'); process.exit(3)"], { timeoutMs: 5000 });
  assert.deepEqual([ok.code, ok.stdout, ok.stderr], [3, "أ", "e"]);
});

test("a temp folder that cannot be made does not leave the converter busy", async () => {
  const c = convert({}, { tmpRoot: path.join(os.tmpdir(), "no-such-folder-convert", "deeper") });
  const link = videoLink(`https://youtu.be/${VID}`);
  await assert.rejects(c.fromLink(link, null), (e) => e.code !== "BUSY");
  await assert.rejects(c.fromLink(link, null), (e) => e.code !== "BUSY");
});
