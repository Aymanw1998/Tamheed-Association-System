// One random id per browser tab, as in the main system (apps/system/src/locks/
// clientId.js): the tab holds an occasion list's lock (owner, 2026-12-06).
// sessionStorage keeps it across a reload of the same tab; the same person in
// another tab gets another id and is blocked like anyone else. A duplicated
// tab gets a copy of sessionStorage, but not window.name: a stored id the
// window does not name was copied, and a new one is made.
const KEY = "nasheed.clientId";
const NAME_PREFIX = "nasheed-client:";
let fallback = null;
let checked = false;

const randomId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
  ? crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);

export function getClientId() {
  try {
    let id = window.sessionStorage.getItem(KEY);
    if (!checked) {
      checked = true;
      if (id && String(window.name || "") !== `${NAME_PREFIX}${id}`) id = null;
    }
    if (!id) {
      id = randomId();
      window.sessionStorage.setItem(KEY, id);
    }
    window.name = `${NAME_PREFIX}${id}`;
    return id;
  } catch {
    if (!fallback) fallback = randomId();
    return fallback;
  }
}
