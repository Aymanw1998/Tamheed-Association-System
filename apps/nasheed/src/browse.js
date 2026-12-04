// Moving from nasheed to nasheed (owner, 2026-12-04). The library and the
// header search keep the list the reader is looking at (for this tab only);
// the reading page moves through it with «السابقة» / «التالية» and a swipe.
// Opened some other way, it moves through the whole library A–Z.
import { byTitle } from "./arabic";
import { readLibrary } from "./offline/libraryCache";

const KEY = "nasheed.browse";
const ID = /^[0-9a-fA-F]{24}$/;

export function saveBrowse(ids) {
  try { window.sessionStorage.setItem(KEY, JSON.stringify((ids || []).filter((id) => ID.test(id)))); } catch { /* storage blocked */ }
}

function readBrowse() {
  try {
    const ids = JSON.parse(window.sessionStorage.getItem(KEY) || "null");
    return Array.isArray(ids) ? ids : null;
  } catch {
    return null;
  }
}

const libraryIds = () => [...(readLibrary() || [])].sort(byTitle).map((n) => n._id);

// { prev, next, index, total } around this nasheed (prev/next null at the
// ends), or null when it is in no list this device knows.
export function neighbours(id) {
  for (const ids of [readBrowse(), libraryIds()]) {
    const index = ids ? ids.indexOf(id) : -1;
    if (index >= 0) return { prev: ids[index - 1] || null, next: ids[index + 1] || null, index, total: ids.length };
  }
  return null;
}

// The nasheed as the device last saw it in the library, to show at once.
export const keptNasheed = (id) => (readLibrary() || []).find((n) => n?._id === id) || null;
