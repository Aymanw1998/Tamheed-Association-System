// What was typed on «إضافة أنشودة» or «تعديل أنشودة» and not saved yet
// (owner, 2026-12-03): kept on this device while typing, so a session that
// ended, a closed tab or a reload never loses it. Saving or deleting the
// nasheed removes it, and so does «خروج» (a shared device keeps nothing).
// A draft of an edit remembers which saved version it started from and is
// offered only while that version is still the saved one.
const PREFIX = "nasheed.draft.";
const keyOf = (id) => `${PREFIX}${id || "new"}`;

const KINDS = new Set(["verse", "center", "break"]);
const str = (v) => (typeof v === "string" ? v : "");

// Only the fields a row of the form has; anything else is dropped.
function cleanRow(row) {
  if (!row || !KINDS.has(row.kind)) return null;
  if (row.kind === "verse") return { kind: "verse", sadr: str(row.sadr), ajuz: str(row.ajuz) };
  if (row.kind === "center") return { kind: "center", text: str(row.text) };
  return { kind: "break" };
}

export function saveDraft(id, { title, rows, base = null }) {
  try {
    const value = { title: str(title), rows: (rows || []).map(cleanRow).filter(Boolean), base, savedAt: Date.now() };
    window.localStorage.setItem(keyOf(id), JSON.stringify(value));
  } catch { /* blocked or full storage: no draft this visit */ }
}

// { title, rows, base } or null.
export function loadDraft(id) {
  try {
    const raw = window.localStorage.getItem(keyOf(id));
    if (!raw) return null;
    const value = JSON.parse(raw);
    const rows = Array.isArray(value?.rows) ? value.rows.map(cleanRow).filter(Boolean) : [];
    if (!str(value?.title) && rows.length === 0) return null;
    return { title: str(value.title), rows, base: value.base ?? null };
  } catch {
    return null;
  }
}

export function clearDraft(id) {
  try { window.localStorage.removeItem(keyOf(id)); } catch { /* nothing kept */ }
}

// «خروج»: every draft on this device.
export function clearAllDrafts() {
  try {
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch { /* nothing kept */ }
}
