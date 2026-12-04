// «قوائمي» (owner, 2026-12-03): each listener's own playlists for their own
// listening, kept on this device only (no account, no sharing): a list has a
// name and the ids of its nasheeds in order.
const KEY = "nasheed.playlists";
const NAME_MAX = 60;
const ID = /^[0-9a-fA-F]{24}$/;

const listeners = new Set();
export const onListsChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const cleanName = (name) => String(name ?? "").trim().slice(0, NAME_MAX) || "قائمة";

export function readLists() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((l) => l && typeof l.id === "string" && typeof l.name === "string")
      .map((l) => ({ id: l.id, name: l.name, items: (Array.isArray(l.items) ? l.items : []).filter((i) => typeof i === "string" && ID.test(i)) }));
  } catch {
    return [];
  }
}

function write(lists) {
  try { window.localStorage.setItem(KEY, JSON.stringify(lists)); } catch { /* storage full or blocked */ }
  listeners.forEach((fn) => fn(lists));
}
const change = (id, fn) => write(readLists().map((l) => (l.id === id ? fn(l) : l)));

export function createList(name) {
  const list = { id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, name: cleanName(name), items: [] };
  write([...readLists(), list]);
  return list;
}
export const renameList = (id, name) => change(id, (l) => ({ ...l, name: cleanName(name) }));
export const deleteList = (id) => write(readLists().filter((l) => l.id !== id));
export const addItem = (id, nasheedId) => change(id, (l) => (l.items.includes(nasheedId) ? l : { ...l, items: [...l.items, nasheedId] }));
export const removeItem = (id, index) => change(id, (l) => ({ ...l, items: l.items.filter((_, i) => i !== index) }));
export function moveItem(id, from, to) {
  change(id, (l) => {
    if (to < 0 || to >= l.items.length) return l;
    const items = [...l.items];
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    return { ...l, items };
  });
}
