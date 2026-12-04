import { audioUrl } from "../api";

// Listening without internet (owner, 2026-12-03): «تنزيل للاستماع دون إنترنت»
// keeps each nasheed's recording and words in IndexedDB on this device. A
// download is "outdated" when the nasheed got a newer recording; it still
// plays offline until it is downloaded again.
const DB = "nasheed-offline";
const AUDIO = "audio";
const WORDS = "nasheeds";

let opening = null;
function db() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(AUDIO, { keyPath: "id" });
        req.result.createObjectStore(WORDS, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { opening = null; reject(req.error); };
    });
  }
  return opening;
}

async function run(store, mode, work) {
  const conn = await db();
  return new Promise((resolve, reject) => {
    const tx = conn.transaction(store, mode);
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const getOne = (store, id) => run(store, "readonly", (s) => s.get(id));
const getAll = (store) => run(store, "readonly", (s) => s.getAll());
const put = (store, value) => run(store, "readwrite", (s) => s.put(value));
const del = (store, id) => run(store, "readwrite", (s) => s.delete(id));

const versionOf = (nasheed) => nasheed?.audio?.updatedAt || null;

export async function downloadState(nasheed) {
  const kept = await getOne(AUDIO, nasheed._id).catch(() => null);
  if (!kept) return "none";
  return kept.updatedAt === versionOf(nasheed) ? "ready" : "outdated";
}

// Fetches what is missing or outdated; onProgress(handled, total).
export async function downloadNasheeds(nasheeds, onProgress = () => {}) {
  const list = (nasheeds || []).filter((n) => n?.audio);
  let done = 0;
  let failed = 0;
  for (const nasheed of list) {
    try {
      if ((await downloadState(nasheed)) !== "ready") {
        const res = await fetch(audioUrl(nasheed._id, nasheed.audio.updatedAt), { credentials: "omit" });
        if (!res.ok) throw new Error(`audio ${res.status}`);
        const data = await res.arrayBuffer();
        await put(AUDIO, { id: nasheed._id, updatedAt: nasheed.audio.updatedAt, size: data.byteLength, type: "audio/mpeg", data });
      }
      await put(WORDS, { id: nasheed._id, nasheed });
      done += 1;
    } catch {
      failed += 1;
    }
    onProgress(done + failed, list.length);
  }
  return { done, failed };
}

export async function removeDownloads(ids) {
  for (const id of ids || []) {
    await del(AUDIO, id);
    await del(WORDS, id);
  }
}

// The address the player uses: the copy on the device when there is one that
// fits (or any copy while offline), else the network, else nothing.
export async function sourceFor(nasheed) {
  if (!nasheed?.audio) return null;
  const kept = await getOne(AUDIO, nasheed._id).catch(() => null);
  const onLine = navigator.onLine !== false;
  if (kept && (kept.updatedAt === versionOf(nasheed) || !onLine)) {
    return URL.createObjectURL(new Blob([kept.data], { type: kept.type || "audio/mpeg" }));
  }
  if (onLine) return audioUrl(nasheed._id, nasheed.audio.updatedAt);
  return null;
}

export const offlineNasheed = async (id) => (await getOne(WORDS, id).catch(() => null))?.nasheed || null;
export const downloadedIds = async () => new Set((await getAll(AUDIO).catch(() => [])).map((r) => r.id));
export const usage = async () => (await getAll(AUDIO).catch(() => [])).reduce((sum, r) => sum + (r.size || 0), 0);

// Asks the browser not to clear the downloads when space runs low.
export const askPersist = () => Promise.resolve(navigator.storage?.persist?.()).catch(() => false);

export async function clearOfflineForTests() {
  await run(AUDIO, "readwrite", (s) => s.clear());
  await run(WORDS, "readwrite", (s) => s.clear());
}
