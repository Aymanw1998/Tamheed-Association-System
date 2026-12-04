// The last library this device saw (owner, 2026-12-03), so the site opens
// without internet with the titles it knew.
const KEY = "nasheed.library";

export function saveLibrary(list) {
  try { window.localStorage.setItem(KEY, JSON.stringify(list || [])); } catch { /* storage full or blocked */ }
}

export function readLibrary() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY) || "null");
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}
