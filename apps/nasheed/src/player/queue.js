// The play queue (owner, 2026-12-03): the items of one list and where the
// player is. An item is { id, title, nasheed, playable }; playback moves to
// the next playable item by itself and skips the rest.
const playableFrom = (items, start, step) => {
  for (let i = start; i >= 0 && i < items.length; i += step) if (items[i]?.playable !== false) return i;
  return -1;
};

export function createQueue(items = [], index = 0) {
  const list = Array.isArray(items) ? items : [];
  return { items: list, index: playableFrom(list, Math.max(0, index), 1) };
}

export const current = (q) => (q && q.index >= 0 ? q.items[q.index] || null : null);
export const nextIndex = (q) => (q && q.index >= 0 ? playableFrom(q.items, q.index + 1, 1) : -1);
export const prevIndex = (q) => {
  if (!q || q.index < 0) return -1;
  const i = playableFrom(q.items, q.index - 1, -1);
  return i < 0 ? q.index : i;
};
