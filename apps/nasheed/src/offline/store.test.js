// Downloads for listening without internet (owner, 2026-12-03): the
// recording and the words of each nasheed of a list, kept on the device.
import { downloadNasheeds, downloadState, removeDownloads, sourceFor, offlineNasheed, usage, downloadedIds, clearOfflineForTests } from "./store";

const at1 = "2026-12-03T10:00:00.000Z";
const at2 = "2026-12-03T11:00:00.000Z";
const nasheed = (id, at = at1) => ({ _id: id.repeat(24), title: `أنشودة ${id}`, lines: [{ kind: "center", text: "س" }], updatedAt: at, audio: { size: 4, updatedAt: at } });
const A = nasheed("a");
const B = nasheed("b");

let online = true;
beforeEach(async () => {
  await clearOfflineForTests();
  online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  global.fetch = jest.fn(async (url) => ({ ok: true, arrayBuffer: async () => Uint8Array.from(Buffer.from(`mp3:${url}`)).buffer }));
  URL.createObjectURL = jest.fn(() => "blob:offline");
  URL.revokeObjectURL = jest.fn();
});
afterEach(() => { delete global.fetch; });

test("a download keeps the recording and the words; a second one skips what is ready", async () => {
  const progress = jest.fn();
  expect(await downloadNasheeds([A, B], progress)).toEqual({ done: 2, failed: 0 });
  expect(progress).toHaveBeenLastCalledWith(2, 2);
  expect(await downloadState(A)).toBe("ready");
  expect((await offlineNasheed(A._id)).title).toBe(A.title);
  expect([...(await downloadedIds())].sort()).toEqual([A._id, B._id]);
  expect(await downloadNasheeds([A, B])).toEqual({ done: 2, failed: 0 });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test("a newer recording makes the download outdated, and the next download replaces it", async () => {
  await downloadNasheeds([A]);
  const newer = nasheed("a", at2);
  expect(await downloadState(newer)).toBe("outdated");
  await downloadNasheeds([newer]);
  expect(await downloadState(newer)).toBe("ready");
  expect(global.fetch).toHaveBeenLastCalledWith(`/api/nasheed/public/${A._id}/audio?v=${Date.parse(at2)}`, expect.anything());
});

test("removing a download frees its space", async () => {
  await downloadNasheeds([A, B]);
  const before = await usage();
  expect(before).toBeGreaterThan(0);
  await removeDownloads([A._id]);
  expect(await downloadState(A)).toBe("none");
  expect(await usage()).toBeLessThan(before);
});

test("a downloaded nasheed plays from the device, also offline; online without one plays from the network; offline without one has no source", async () => {
  await downloadNasheeds([A]);
  online = false;
  expect(await sourceFor(A)).toBe("blob:offline");
  expect(await sourceFor(nasheed("a", at2))).toBe("blob:offline");
  expect(await sourceFor(B)).toBeNull();
  online = true;
  expect(await sourceFor(B)).toBe(`/api/nasheed/public/${B._id}/audio?v=${Date.parse(at1)}`);
  expect(await sourceFor({ ...B, audio: null })).toBeNull();
});

test("a failed fetch counts as failed and keeps the others", async () => {
  global.fetch = jest.fn(async (url) => (url.includes(A._id) ? { ok: false, status: 503 } : { ok: true, arrayBuffer: async () => new ArrayBuffer(3) }));
  expect(await downloadNasheeds([A, B])).toEqual({ done: 1, failed: 1 });
  expect(await downloadState(A)).toBe("none");
  expect(await downloadState(B)).toBe("ready");
});
