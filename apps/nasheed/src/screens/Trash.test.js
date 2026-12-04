// «سلة المحذوفات» of the nasheed site (owner, 2026-11-30): deleted nasheeds
// only, kept 30 days. «استعادة» for nasheeds.delete; «حذف نهائي» asks first and
// shows only where the server says this user may purge.
import Trash from "./Trash.jsx";
import * as api from "../api";
import { mount, unmountAll, ok, fail, flush, click, button, byText, toastText, type } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), listTrash: jest.fn(), restoreFromTrash: jest.fn(), purgeFromTrash: jest.fn() }));

const ITEMS = [
  { id: "t1", kind: "nasheed", label: "أوقدت في قلبي هواك", deletedAt: "2026-11-29T10:00:00.000Z", deletedBy: "منشد", expiresAt: "2026-12-29T10:00:00.000Z", canPurge: true },
  { id: "t2", kind: "nasheed", label: "طلع البدر علينا", deletedAt: "2026-11-28T10:00:00.000Z", deletedBy: "", expiresAt: "2026-12-28T10:00:00.000Z", canPurge: false },
];

beforeEach(() => {
  api.listTrash.mockImplementation(() => ok({ items: ITEMS }));
  api.restoreFromTrash.mockImplementation(() => ok({}));
  api.purgeFromTrash.mockImplementation(() => ok({}));
  window.confirm = jest.fn(() => true);
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const render = async () => { const c = await mount(<Trash />); await flush(); return c; };
const rowOf = (c, label) => [...c.querySelectorAll("li")].find((li) => li.textContent.includes(label));

test("lists the deleted nasheeds with who deleted each and when it goes for good", async () => {
  const c = await render();
  expect(c.querySelector("h1").textContent).toBe("سلة المحذوفات");
  const first = rowOf(c, "أوقدت في قلبي هواك");
  expect(first.textContent).toContain("29/11/2026");
  expect(first.textContent).toContain("منشد");
  expect(first.textContent).toContain("29/12/2026");
  expect(rowOf(c, "طلع البدر علينا")).toBeDefined();
});

test("«حذف نهائي» shows only on rows the server allows", async () => {
  const c = await render();
  expect(byText(rowOf(c, "أوقدت"), "button", "حذف نهائي")).toBeDefined();
  expect(byText(rowOf(c, "طلع البدر"), "button", "حذف نهائي")).toBeUndefined();
});

test("«استعادة» restores, says so and reloads the list", async () => {
  const c = await render();
  await click(byText(rowOf(c, "طلع البدر"), "button", "استعادة"));
  expect(api.restoreFromTrash).toHaveBeenCalledWith("t2");
  expect(toastText()).toContain("أُعيدت «طلع البدر علينا»");
  expect(api.listTrash).toHaveBeenCalledTimes(2);
});

test("«حذف نهائي» asks first; cancelled does nothing, confirmed deletes for good", async () => {
  const c = await render();
  window.confirm = jest.fn(() => false);
  await click(byText(rowOf(c, "أوقدت"), "button", "حذف نهائي"));
  expect(api.purgeFromTrash).not.toHaveBeenCalled();
  window.confirm = jest.fn(() => true);
  await click(byText(rowOf(c, "أوقدت"), "button", "حذف نهائي"));
  expect(window.confirm.mock.calls[0][0]).toContain("لا يمكن التراجع");
  expect(api.purgeFromTrash).toHaveBeenCalledWith("t1");
  expect(toastText()).toContain("حُذفت «أوقدت في قلبي هواك» نهائيًا");
});

test("an empty bin says so; a failed load says why and offers to try again", async () => {
  api.listTrash.mockImplementation(() => ok({ items: [] }));
  let c = await render();
  expect(c.textContent).toContain("سلة المحذوفات فارغة");
  await unmountAll();
  api.listTrash.mockImplementation(() => fail(500, { message: "خطأ" }));
  c = await render();
  expect(c.querySelector("[role=alert]").textContent).toContain("خطأ");
  expect(button(c, "إعادة المحاولة")).toBeDefined();
});

test("a failed restore says why and keeps the row", async () => {
  api.restoreFromTrash.mockImplementation(() => fail(409, { code: "EXISTS", message: "توجد أنشودة بهذا العنوان" }));
  const c = await render();
  await click(byText(rowOf(c, "طلع البدر"), "button", "استعادة"));
  expect(toastText()).toContain("توجد أنشودة بهذا العنوان");
  expect(rowOf(c, "طلع البدر")).toBeDefined();
});

// Owner, 2026-12-04: the same search as everywhere, over the titles.
test("a search over the titles, loose like everywhere else", async () => {
  const c = await render();
  const titles = () => [...c.querySelectorAll(".trash-item strong")].map((s) => s.textContent);
  await type(c.querySelector("input[type=search]"), "بدير");
  expect(titles()).toEqual(["طلع البدر علينا"]);
  await type(c.querySelector("input[type=search]"), "لا شيء هنا");
  expect(c.textContent).toContain("لا توجد نتائج");
  await type(c.querySelector("input[type=search]"), "");
  expect(titles()).toHaveLength(2);
});
