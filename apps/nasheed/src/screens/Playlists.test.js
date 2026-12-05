// «قوائمي» (owner, 2026-12-03): the listener's own playlists on this device;
// play from any nasheed, reorder, remove; a nasheed gone or without a
// recording shows «غير متوفرة» and is skipped. Synthetic values only.
import Playlists from "./Playlists.jsx";
import AddToList from "../ui/AddToList.jsx";
import * as api from "../api";
import { PlayerProvider } from "../player/PlayerProvider.jsx";
import { createList, addItem, readLists } from "../playlists/store";
import { mount, unmountAll, ok, fail, flush, click, button, type, byText, toastText, dragRow } from "../testUtils";
import * as offline from "../offline/store";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), listPublic: jest.fn() }));
jest.mock("../offline/store", () => ({
  downloadNasheeds: jest.fn(), removeDownloads: jest.fn(), downloadedIds: jest.fn(), usage: jest.fn(), askPersist: jest.fn(),
}));

const at = "2026-12-03T10:00:00.000Z";
const A = { _id: "a".repeat(24), title: "أوقدت", lines: [], updatedAt: at, audio: { size: 5, updatedAt: at } };
const B = { _id: "b".repeat(24), title: "بدر", lines: [], updatedAt: at, audio: null };
const C = { _id: "c".repeat(24), title: "سلام", lines: [], updatedAt: at, audio: { size: 5, updatedAt: at } };
const GONE = "d".repeat(24);

beforeEach(() => {
  jest.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function play() { this.dispatchEvent(new Event("play")); return Promise.resolve(); });
  api.listPublic.mockImplementation(() => ok({ nasheeds: [A, B, C] }));
  offline.downloadNasheeds.mockImplementation(async (list, onProgress) => { list.forEach((_, i) => onProgress(i + 1, list.length)); return { done: list.length, failed: 0 }; });
  offline.removeDownloads.mockImplementation(async () => {});
  offline.downloadedIds.mockImplementation(async () => new Set());
  offline.usage.mockImplementation(async () => 5 * 1024 * 1024);
  offline.askPersist.mockImplementation(async () => true);
});
afterEach(async () => { await unmountAll(); jest.restoreAllMocks(); window.localStorage.clear(); });

const render = async (id) => { const c = await mount(<PlayerProvider><Playlists id={id} /></PlayerProvider>); await flush(); return c; };
const titles = (c) => [...c.querySelectorAll(".list-item .item-title")].map((el) => el.textContent);

test("/lists shows the lists and makes a new one", async () => {
  createList("للسيارة");
  const c = await render();
  expect(byText(c, "a", "للسيارة")).toBeDefined();
  await type(c.querySelector("input[name=new-list]"), "للنوم");
  await click(button(c, "قائمة جديدة"));
  expect(readLists().map((l) => l.name)).toEqual(["للسيارة", "للنوم"]);
  expect(byText(c, "a", "للنوم")).toBeDefined();
});

test("a list plays from the tapped nasheed and only those with a recording", async () => {
  const list = createList("ق");
  [A, B, GONE, C].forEach((n) => addItem(list.id, typeof n === "string" ? n : n._id));
  const c = await render(list.id);
  expect(titles(c)).toEqual(["أوقدت", "بدر", "غير متوفرة", "سلام"]);
  expect(c.querySelectorAll(".list-item.unavailable")).toHaveLength(2);
  await click(c.querySelector(`[aria-label='تشغيل سلام']`));
  await flush();
  expect(c.querySelector("audio").getAttribute("src")).toContain(C._id);
  await click(button(c, "تشغيل الكل"));
  await flush();
  expect(c.querySelector("audio").getAttribute("src")).toContain(A._id);
});

test("a row is dragged to a new place and ✕ removes, also a nasheed that is gone", async () => {
  const list = createList("ق");
  [A, C].forEach((n) => addItem(list.id, n._id));
  addItem(list.id, GONE);
  const c = await render(list.id);
  expect(c.querySelector("[aria-label*='للأعلى']")).toBeNull();
  await dragRow(c.querySelector(".list-items"), c.querySelector("[aria-label='اسحب لنقل سلام']"), 5);
  expect(titles(c)).toEqual(["سلام", "أوقدت", "غير متوفرة"]);
  await click(c.querySelector("[aria-label='إزالة غير متوفرة']"));
  expect(readLists()[0].items).toEqual([C._id, A._id]);
});

test("«أضف إلى قائمة» adds to a list or makes a new one", async () => {
  createList("للسيارة");
  const c = await mount(<AddToList nasheed={A} />);
  await click(button(c, "أضف إلى قائمة"));
  await click(button(c, "للسيارة"));
  expect(readLists()[0].items).toEqual([A._id]);
  expect(toastText()).toContain("للسيارة");
  await click(button(c, "أضف إلى قائمة"));
  await type(c.querySelector("input[name=new-list]"), "للنوم");
  await click(button(c, "إنشاء وإضافة"));
  expect(readLists()[1]).toMatchObject({ name: "للنوم", items: [A._id] });
});

// ---- «تنزيل للاستماع دون إنترنت» (owner, 2026-12-03) ----
test("a list downloads its nasheeds that have a recording, and the download can be removed", async () => {
  const list = createList("ق");
  [A, B, GONE, C].forEach((n) => addItem(list.id, typeof n === "string" ? n : n._id));
  const c = await render(list.id);
  expect(c.textContent).toContain("5.0 ميغابايت");
  await click(button(c, "تنزيل للاستماع دون إنترنت"));
  await flush();
  expect(offline.askPersist).toHaveBeenCalled();
  expect(offline.downloadNasheeds.mock.calls[0][0].map((n) => n._id)).toEqual([A._id, C._id]);
  expect(toastText()).toContain("2");
  await click(button(c, "إزالة التنزيل"));
  await flush();
  expect(offline.removeDownloads).toHaveBeenCalledWith([A._id, B._id, GONE, C._id]);
});

test("offline a list uses the last library the device saw", async () => {
  window.localStorage.setItem("nasheed.library", JSON.stringify([A, C]));
  api.listPublic.mockImplementation(() => fail(0, { code: "NETWORK" }));
  offline.downloadedIds.mockImplementation(async () => new Set([A._id]));
  const list = createList("ق");
  [A, C].forEach((n) => addItem(list.id, n._id));
  const c = await render(list.id);
  await flush();
  expect(titles(c)).toEqual(["أوقدت", "سلام"]);
  expect(c.querySelector("[role=alert]")).toBeNull();
  expect(c.querySelector(`[aria-label='تشغيل سلام']`).disabled).toBe(true);
  expect(c.querySelector(`[aria-label='تشغيل أوقدت']`).disabled).toBe(false);
});
