// Merging nasheeds (owner, 2026-12-05): two or more that are really one, in
// the order picked, into one new nasheed with a new title; the old ones go to
// «سلة المحذوفات». Synthetic titles only.
import { act } from "react";
import Merge from "./Merge.jsx";
import * as api from "../api";
import { mount, unmountAll, ok, fail, flush, type, click, button, dragRow } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), listPublic: jest.fn(), mergeNasheeds: jest.fn() }));

const n = (id, title, text) => ({ _id: id.repeat(24), title, updatedAt: `2026-12-0${id.charCodeAt(0) - 96}T10:00:00.000Z`, lines: [{ kind: "center", text }] });
const A = n("a", "الجزء الأول", "سطر أ");
const B = n("b", "الجزء الثاني", "سطر ب");
const C = n("c", "الخاتمة", "سطر ج");

beforeEach(() => {
  window.history.replaceState(null, "", `/merge?first=${A._id}`);
  api.listPublic.mockImplementation(() => ok({ nasheeds: [C, B, A] }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); window.localStorage.clear(); });

const render = async () => { const c = await mount(<Merge />); await flush(); return c; };
const picked = (c) => [...c.querySelectorAll(".merge-picked li .merge-title")].map((el) => el.textContent);
const search = (c) => c.querySelector('input[aria-label="إضافة أنشودة إلى الدمج"]');
const addByTitle = async (c, title) => {
  await type(search(c), title.split(" ").pop());
  await click([...c.querySelectorAll(".merge-results button")].find((b) => b.textContent.includes(title)));
};
const titleField = (c) => c.querySelector('input[aria-label="عنوان الأنشودة الجديدة"]');

test("starts with the nasheed it was opened from; each one added goes to the end", async () => {
  const c = await render();
  expect(picked(c)).toEqual(["الجزء الأول"]);
  await addByTitle(c, "الخاتمة");
  await addByTitle(c, "الجزء الثاني");
  expect(picked(c)).toEqual(["الجزء الأول", "الخاتمة", "الجزء الثاني"]);
  expect(search(c).value).toBe("");
});

test("a nasheed already picked is not offered again", async () => {
  const c = await render();
  await type(search(c), "الجزء");
  const offered = [...c.querySelectorAll(".merge-results button")].map((b) => b.textContent);
  expect(offered.some((t) => t.includes("الجزء الأول"))).toBe(false);
  expect(offered.some((t) => t.includes("الجزء الثاني"))).toBe(true);
});

test("a row is dragged to change the order and ✕ takes one out; the preview follows the order", async () => {
  const c = await render();
  await addByTitle(c, "الجزء الثاني");
  await addByTitle(c, "الخاتمة");
  expect(c.querySelector('[aria-label*="للأعلى"]')).toBeNull();
  await dragRow(c.querySelector(".merge-picked"), c.querySelector('[aria-label="اسحب لنقل «الخاتمة»"]'), 60);
  expect(picked(c)).toEqual(["الجزء الأول", "الخاتمة", "الجزء الثاني"]);
  expect([...c.querySelectorAll(".merge-preview .merge-line")].map((el) => el.textContent)).toEqual(["سطر أ", "سطر ج", "سطر ب"]);
  await click(c.querySelector('[aria-label="إزالة «الجزء الأول» من الدمج"]'));
  expect(picked(c)).toEqual(["الخاتمة", "الجزء الثاني"]);
});

test("«دمج» needs two nasheeds and a title, asks first, then merges in the order shown and opens the new nasheed", async () => {
  api.mergeNasheeds.mockImplementation(() => ok({ nasheed: { ...A, _id: "f".repeat(24), title: "طلع البدر علينا" } }));
  const confirm = jest.spyOn(window, "confirm");
  const c = await render();
  expect(button(c, "دمج").disabled).toBe(true);
  await addByTitle(c, "الخاتمة");
  expect(button(c, "دمج").disabled).toBe(true);
  await type(titleField(c), "طلع البدر علينا");
  expect(button(c, "دمج").disabled).toBe(false);
  confirm.mockReturnValueOnce(false);
  await click(button(c, "دمج"));
  expect(api.mergeNasheeds).not.toHaveBeenCalled();
  confirm.mockReturnValueOnce(true);
  await click(button(c, "دمج"));
  await flush();
  expect(api.mergeNasheeds).toHaveBeenCalledWith({
    title: "طلع البدر علينا",
    items: [{ _id: A._id, updatedAt: A.updatedAt }, { _id: C._id, updatedAt: C.updatedAt }],
  });
  expect(window.location.pathname).toBe(`/n/${"f".repeat(24)}`);
  confirm.mockRestore();
});

test("a refused merge shows the server's message and keeps everything on the screen", async () => {
  api.mergeNasheeds.mockImplementation(() => fail(409, { code: "STALE", message: "تغيّرت الأنشودة في هذه الأثناء. أعد التحميل." }));
  jest.spyOn(window, "confirm").mockReturnValue(true);
  const c = await render();
  await addByTitle(c, "الخاتمة");
  await type(titleField(c), "ن");
  await click(button(c, "دمج"));
  await flush();
  expect(c.querySelector("[role=alert]").textContent).toBe("تغيّرت الأنشودة في هذه الأثناء. أعد التحميل.");
  expect(picked(c)).toEqual(["الجزء الأول", "الخاتمة"]);
  expect(window.location.pathname).toBe("/merge");
  window.confirm.mockRestore();
});

test("opened without a nasheed it starts empty", async () => {
  window.history.replaceState(null, "", "/merge");
  const c = await render();
  expect(picked(c)).toEqual([]);
  await act(async () => {});
});
