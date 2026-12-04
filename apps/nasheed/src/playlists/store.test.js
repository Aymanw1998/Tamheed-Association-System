// «قوائمي» (owner, 2026-12-03): each listener's own playlists, on this device only.
import { readLists, createList, renameList, deleteList, addItem, removeItem, moveItem, onListsChange } from "./store";

afterEach(() => window.localStorage.clear());
const A = "a".repeat(24);
const B = "b".repeat(24);
const C = "c".repeat(24);

test("create, add, move, remove, rename and delete go through localStorage", () => {
  const list = createList("  للسيارة  ");
  expect(list.name).toBe("للسيارة");
  addItem(list.id, A);
  addItem(list.id, B);
  addItem(list.id, C);
  moveItem(list.id, 2, 0);
  expect(readLists()[0].items).toEqual([C, A, B]);
  removeItem(list.id, 1);
  expect(readLists()[0].items).toEqual([C, B]);
  renameList(list.id, "للنوم");
  expect(readLists()[0].name).toBe("للنوم");
  expect(JSON.parse(window.localStorage.getItem("nasheed.playlists"))[0].name).toBe("للنوم");
  deleteList(list.id);
  expect(readLists()).toEqual([]);
});

test("a nasheed already in the list is not added twice", () => {
  const list = createList("ق");
  addItem(list.id, A);
  addItem(list.id, A);
  expect(readLists()[0].items).toEqual([A]);
});

test("a broken value reads as no lists", () => {
  window.localStorage.setItem("nasheed.playlists", "{not json");
  expect(readLists()).toEqual([]);
  window.localStorage.setItem("nasheed.playlists", JSON.stringify([{ id: 1 }, "x", { id: "ok", name: "ن", items: [A, 5] }]));
  expect(readLists()).toEqual([{ id: "ok", name: "ن", items: [A] }]);
});

test("names are trimmed, capped at 60, and an empty one becomes «قائمة»", () => {
  expect(createList("ا".repeat(80)).name).toHaveLength(60);
  expect(createList("   ").name).toBe("قائمة");
});

test("a change is told to whoever listens, until they stop", () => {
  const seen = jest.fn();
  const stop = onListsChange(seen);
  createList("ق");
  expect(seen).toHaveBeenCalledTimes(1);
  stop();
  createList("ق2");
  expect(seen).toHaveBeenCalledTimes(1);
});
