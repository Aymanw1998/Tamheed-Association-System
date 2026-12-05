// The Drive store of the nasheed recordings (owner, 2026-12-03): private files
// in one folder, removed by id, streamed by byte range. A fake Drive service.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createAudioStore } = require("../services/nasheedAudioStore");

function fakeDrive({ connected = true } = {}) {
  const calls = [];
  return {
    calls,
    async getStatus() { return { connected }; },
    async uploadPrivateFile(args) { calls.push(["upload", args]); return { id: "drive-file-1", name: args.name }; },
    async deleteByIdIfExists(id) { calls.push(["delete", id]); },
    async downloadStream(id, range) { calls.push(["download", id, range]); return "stream"; },
  };
}

test("ready is true only when Drive is connected; a status failure is not ready", async () => {
  assert.equal(await createAudioStore({ drive: fakeDrive(), folder: "F" }).ready(), true);
  assert.equal(await createAudioStore({ drive: fakeDrive({ connected: false }), folder: "F" }).ready(), false);
  const broken = { ...fakeDrive(), async getStatus() { throw new Error("db down"); } };
  assert.equal(await createAudioStore({ drive: broken, folder: "F" }).ready(), false);
});

test("upload sends a private MP3 into the folder and answers the file id", async () => {
  const drive = fakeDrive();
  const buffer = Buffer.from("ID3abc");
  const out = await createAudioStore({ drive, folder: "Tamheed-Anasheed/audio" }).upload({ buffer, name: "x.mp3", mimeType: "audio/mpeg" });
  assert.deepEqual(out, { fileId: "drive-file-1" });
  assert.deepEqual(drive.calls[0], ["upload", { buffer, body: undefined, name: "x.mp3", mimeType: "audio/mpeg", folderPath: "Tamheed-Anasheed/audio" }]);
});

test("upload passes a stream on as it is, for a recording of any size (owner, 2026-12-05)", async () => {
  const drive = fakeDrive();
  const { Readable } = require("node:stream");
  const body = Readable.from([Buffer.from("ID3")]);
  await createAudioStore({ drive, folder: "F" }).upload({ body, name: "x.mp3", mimeType: "audio/mpeg" });
  assert.equal(drive.calls[0][1].body, body);
  assert.equal(drive.calls[0][1].buffer, undefined);
});

test("remove deletes by id", async () => {
  const drive = fakeDrive();
  await createAudioStore({ drive, folder: "F" }).remove("f9");
  assert.deepEqual(drive.calls, [["delete", "f9"]]);
});

test("stream passes the byte range to Drive", async () => {
  const drive = fakeDrive();
  assert.equal(await createAudioStore({ drive, folder: "F" }).stream("f1", { start: 10, end: 19 }), "stream");
  assert.deepEqual(drive.calls, [["download", "f1", { start: 10, end: 19 }]]);
});
