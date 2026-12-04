// The play queue (owner, 2026-12-03): one list, the next nasheed by itself,
// skipping those that cannot be played.
import { createQueue, nextIndex, prevIndex, current } from "./queue";

const item = (id, playable = true) => ({ id, title: id, playable });

test("next skips what cannot be played and gives -1 at the end", () => {
  const q = createQueue([item("a"), item("b", false), item("c")], 0);
  expect(current(q).id).toBe("a");
  expect(nextIndex(q)).toBe(2);
  expect(nextIndex(createQueue(q.items, 2))).toBe(-1);
});

test("prev skips what cannot be played and stays at the first playable one", () => {
  const q = createQueue([item("a", false), item("b"), item("c", false), item("d")], 3);
  expect(prevIndex(q)).toBe(1);
  expect(prevIndex(createQueue(q.items, 1))).toBe(1);
});

test("a start on an unplayable item moves to the next playable one; nothing playable is empty", () => {
  expect(createQueue([item("a", false), item("b")], 0).index).toBe(1);
  expect(current(createQueue([item("a", false)], 0))).toBeNull();
  expect(current(createQueue([], 0))).toBeNull();
});
