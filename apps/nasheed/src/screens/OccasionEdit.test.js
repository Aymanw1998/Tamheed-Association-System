// «قوائم المناسبات» (owner, 2026-12-06), grown from «بناء قائمة»
// (2026-11-27): pick from the library, order by dragging, give the occasion's
// name (required) and date, and save on the server.
import OccasionEdit from "./OccasionEdit.jsx";
import * as api from "../api";
import { act, StrictMode } from "react";
import { mount, unmountAll, ok, fail, flush, type, click, button, toastText, dragRow } from "../testUtils";

jest.mock("../api", () => ({
  ...jest.requireActual("../api"), listPublic: jest.fn(), getOccasion: jest.fn(), createOccasion: jest.fn(), updateOccasion: jest.fn(),
  lockOccasion: jest.fn(), heartbeatOccasion: jest.fn(), releaseOccasion: jest.fn(), releaseOccasionOnClose: jest.fn(),
}));

const n = (id, title) => ({ _id: String(id).repeat(24), title, lines: [{ kind: "center", text: `سطر ${title}` }], updatedAt: "2026-11-27T10:00:00.000Z" });
const LIST = [n("a", "أوقدت"), n("b", "بدر"), n("c", "يا رسول الله")];
const OID = "1".repeat(24);
const GONE = "9".repeat(24);

beforeEach(() => {
  window.history.replaceState(null, "", "/occasions/new");
  api.listPublic.mockImplementation(() => ok({ nasheeds: LIST }));
  api.createOccasion.mockImplementation((body) => ok({ occasion: { _id: OID, ...body } }));
  api.updateOccasion.mockImplementation((id, body) => ok({ occasion: { _id: id, ...body } }));
  api.lockOccasion.mockImplementation(() => ok());
  api.heartbeatOccasion.mockImplementation(() => ok());
  api.releaseOccasion.mockImplementation(() => ok());
  api.getOccasion.mockImplementation(() => ok({
    occasion: {
      _id: OID, name: "حفل الختام", date: "2026-12-06", updatedAt: "2026-12-06T10:00:00.000Z",
      items: [{ _id: LIST[1]._id, title: "بدر", lines: [] }, { _id: GONE, deleted: true }],
    },
  }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); jest.useRealTimers(); });

const render = async (props = {}) => { const c = await mount(<OccasionEdit {...props} />); await flush(); return c; };
const picked = (c) => [...c.querySelectorAll(".picked li .grow")].map((el) => el.textContent);
const addButton = (c, title) => c.querySelector(`[aria-label="إضافة «${title}» إلى القائمة"]`);

test("pick from the library with search, drag to reorder, remove", async () => {
  const c = await render();
  await type(c.querySelector("input[type=search]"), "بدر");
  expect(addButton(c, "أوقدت")).toBeNull();
  await click(addButton(c, "بدر"));
  await type(c.querySelector("input[type=search]"), "");
  await click(addButton(c, "يا رسول الله"));
  await click(addButton(c, "أوقدت"));
  expect(picked(c)).toEqual(["بدر", "يا رسول الله", "أوقدت"]);
  const list = c.querySelector(".picked");
  await dragRow(list, c.querySelector('[aria-label="اسحب لنقل «أوقدت»"]'), 30);
  expect(picked(c)).toEqual(["بدر", "أوقدت", "يا رسول الله"]);
  await click(c.querySelector('[aria-label="إزالة «بدر» من القائمة"]'));
  expect(picked(c)).toEqual(["أوقدت", "يا رسول الله"]);
});

test("save is disabled until a name, a date and one nasheed; the name is limited to 120", async () => {
  const c = await render();
  const save = () => button(c, "حفظ");
  expect(Number(c.querySelector("#occasion-name").maxLength)).toBe(120);
  expect(c.querySelector("#occasion-date").value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(save().disabled).toBe(true);
  await click(addButton(c, "بدر"));
  expect(save().disabled).toBe(true);
  await type(c.querySelector("#occasion-name"), "   ");
  expect(save().disabled).toBe(true);
  await type(c.querySelector("#occasion-name"), "حفل");
  expect(save().disabled).toBe(false);
  await type(c.querySelector("#occasion-date"), "");
  expect(save().disabled).toBe(true);
});

test("a new list is saved with the name, the date and the ids in order, then opens", async () => {
  const c = await render();
  await click(addButton(c, "يا رسول الله"));
  await click(addButton(c, "أوقدت"));
  await type(c.querySelector("#occasion-name"), " حفل الختام ");
  await type(c.querySelector("#occasion-date"), "2026-12-06");
  await click(button(c, "حفظ"));
  expect(api.createOccasion).toHaveBeenCalledWith({ name: "حفل الختام", date: "2026-12-06", items: [LIST[2]._id, LIST[0]._id] });
  expect(window.location.pathname).toBe(`/occasions/${OID}`);
  expect(toastText()).toContain("حُفظت القائمة");
});

test("editing loads the list, marks a deleted nasheed «محذوفة», and saves over the version read", async () => {
  const c = await render({ id: OID });
  expect(c.querySelector("#occasion-name").value).toBe("حفل الختام");
  expect(c.querySelector("#occasion-date").value).toBe("2026-12-06");
  expect(picked(c)).toEqual(["بدر", "محذوفة"]);
  await click(c.querySelector('[aria-label="إزالة «محذوفة» من القائمة"]'));
  await click(button(c, "حفظ"));
  expect(api.updateOccasion).toHaveBeenCalledWith(OID, { name: "حفل الختام", date: "2026-12-06", items: [LIST[1]._id], updatedAt: "2026-12-06T10:00:00.000Z" });
});

test("a list of only deleted nasheeds cannot be saved", async () => {
  api.getOccasion.mockImplementation(() => ok({ occasion: { _id: OID, name: "ليلة", date: "2026-12-06", updatedAt: "x", items: [{ _id: GONE, deleted: true }] } }));
  const c = await render({ id: OID });
  expect(button(c, "حفظ").disabled).toBe(true);
});

test("a save that lost to another edit says so and stays on the screen", async () => {
  api.updateOccasion.mockImplementation(() => fail(409, { code: "STALE", message: "تغيّرت القائمة في هذه الأثناء. أعد التحميل." }));
  window.history.replaceState(null, "", `/occasions/${OID}/edit`);
  const c = await render({ id: OID });
  await click(button(c, "حفظ"));
  expect(toastText()).toContain("تغيّرت القائمة في هذه الأثناء");
  expect(window.location.pathname).toBe(`/occasions/${OID}/edit`);
});

// One tab edits a list at a time, as in the main system (owner, 2026-12-06).
const advance = (ms) => act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve(); await Promise.resolve(); });
const STALE_FREE = { _id: OID, name: "حفل الختام", date: "2026-12-06", updatedAt: "2026-12-06T10:00:00.000Z", items: [{ _id: LIST[1]._id, title: "بدر", lines: [] }] };

test("a new list takes no lock", async () => {
  await render();
  expect(api.lockOccasion).not.toHaveBeenCalled();
});

test("editing holds the list's lock with a heartbeat and lets it go on leaving", async () => {
  jest.useFakeTimers();
  const c = await render({ id: OID });
  expect(api.lockOccasion).toHaveBeenCalledWith(OID);
  expect(c.querySelector("#occasion-name")).not.toBeNull();
  await advance(20 * 1000);
  expect(api.heartbeatOccasion).toHaveBeenCalledWith(OID);
  await unmountAll();
  expect(api.releaseOccasion).toHaveBeenCalledWith(OID);
});

test("a list open in another tab shows who has it, no form, and opens by itself when let go", async () => {
  jest.useFakeTimers();
  api.lockOccasion.mockImplementation(() => fail(423, { code: "LOCKED", holder: { name: "منشد آخر", tz: "900000001" } }));
  const c = await render({ id: OID });
  expect(c.textContent).toContain("هذه القائمة مفتوحة الآن للتعديل لدى منشد آخر (900000001)");
  expect(c.querySelector("#occasion-name")).toBeNull();
  api.getOccasion.mockImplementation(() => ok({ occasion: { ...STALE_FREE, name: "اسم جديد", updatedAt: "2026-12-06T11:00:00.000Z" } }));
  api.lockOccasion.mockImplementation(() => ok());
  await advance(15 * 1000);
  await flush();
  expect(c.querySelector("#occasion-name").value).toBe("اسم جديد");
});

test("ten minutes without use lets the list go; «متابعة التعديل» takes it again and keeps the edits when nothing changed", async () => {
  jest.useFakeTimers();
  api.getOccasion.mockImplementation(() => ok({ occasion: STALE_FREE }));
  const c = await render({ id: OID });
  await type(c.querySelector("#occasion-name"), "حفل معدّل");
  await advance(10 * 60 * 1000);
  expect(api.releaseOccasion).toHaveBeenCalledWith(OID);
  expect(c.textContent).toContain("توقّف التعديل");
  expect(button(c, "حفظ").disabled).toBe(true);
  await click(button(c, "متابعة التعديل"));
  await flush();
  expect(api.lockOccasion).toHaveBeenCalledTimes(2);
  expect(c.querySelector("#occasion-name").value).toBe("حفل معدّل");
  expect(button(c, "حفظ").disabled).toBe(false);
});

test("taken again after someone else saved it: the list is loaded afresh and says so", async () => {
  jest.useFakeTimers();
  api.getOccasion.mockImplementation(() => ok({ occasion: STALE_FREE }));
  const c = await render({ id: OID });
  await type(c.querySelector("#occasion-name"), "حفل معدّل");
  await advance(10 * 60 * 1000);
  api.getOccasion.mockImplementation(() => ok({ occasion: { ...STALE_FREE, name: "اسم غيري", updatedAt: "2026-12-06T12:00:00.000Z" } }));
  await click(button(c, "متابعة التعديل"));
  await flush();
  expect(c.querySelector("#occasion-name").value).toBe("اسم غيري");
  expect(toastText()).toContain("تغيّرت القائمة أثناء غيابك");
});

test("a lost lock (410 on the heartbeat) stops saving until it is taken again", async () => {
  jest.useFakeTimers();
  const c = await render({ id: OID });
  api.heartbeatOccasion.mockImplementation(() => fail(410, { code: "LOST" }));
  await advance(20 * 1000);
  await flush();
  expect(c.textContent).toContain("انقطع اتصالك بالقائمة");
  expect(button(c, "حفظ").disabled).toBe(true);
});

// Review 2026-12-07.
test("StrictMode's second mount keeps the lock: the first mount's late answer lets nothing go", async () => {
  jest.useFakeTimers();
  const c = await mount(<StrictMode><OccasionEdit id={OID} /></StrictMode>);
  await flush();
  await advance(20 * 1000);
  await flush();
  expect(api.releaseOccasion).not.toHaveBeenCalled();
  expect(c.textContent).not.toContain("انقطع اتصالك");
  expect(c.querySelector("#occasion-name")).not.toBeNull();
});

test("a lock refused for another reason says so and tries again", async () => {
  jest.useFakeTimers();
  api.lockOccasion.mockImplementation(() => fail(500, { message: "خطأ في الخادم" }));
  const c = await render({ id: OID });
  expect(c.textContent).toContain("تعذّر فتح القائمة للتعديل");
  expect(c.textContent).toContain("خطأ في الخادم");
  api.lockOccasion.mockImplementation(() => ok());
  await advance(15 * 1000);
  await flush();
  expect(c.querySelector("#occasion-name").value).toBe("حفل الختام");
  expect(c.textContent).not.toContain("تعذّر فتح القائمة");
});

test("a list that no longer exists is not tried again", async () => {
  jest.useFakeTimers();
  api.lockOccasion.mockImplementation(() => fail(404, { code: "NOT_FOUND", message: "القائمة غير موجودة" }));
  const c = await render({ id: OID });
  expect(c.textContent).toContain("القائمة غير موجودة");
  await advance(60 * 1000);
  expect(api.lockOccasion).toHaveBeenCalledTimes(1);
});

test("a failed read shows a button that tries it again", async () => {
  api.getOccasion.mockImplementationOnce(() => fail(0));
  const c = await render({ id: OID });
  expect(c.querySelector("#occasion-name")).toBeNull();
  await click(button(c, "إعادة المحاولة"));
  await flush();
  expect(c.querySelector("#occasion-name").value).toBe("حفل الختام");
  expect(c.querySelector("[role=alert]")).toBeNull();
});

test("no heartbeat getting through for 120 s ends the editing", async () => {
  jest.useFakeTimers();
  const c = await render({ id: OID });
  api.heartbeatOccasion.mockImplementation(() => fail(0));
  for (let i = 0; i < 6; i += 1) await advance(20 * 1000);
  await flush();
  expect(c.textContent).toContain("انقطع اتصالك بالقائمة");
  expect(button(c, "حفظ").disabled).toBe(true);
});

test("leaving the page lets the list go; coming back from the browser's cache takes it again", async () => {
  jest.useFakeTimers();
  api.releaseOccasionOnClose.mockImplementation(() => {});
  await render({ id: OID });
  await act(async () => { window.dispatchEvent(new Event("pagehide")); });
  expect(api.releaseOccasionOnClose).toHaveBeenCalledWith(OID);
  await advance(20 * 1000);
  expect(api.heartbeatOccasion).not.toHaveBeenCalled();
  const back = new Event("pageshow");
  back.persisted = true;
  await act(async () => { window.dispatchEvent(back); });
  await flush();
  expect(api.lockOccasion).toHaveBeenCalledTimes(2);
});

test("a save that ends after the page was left does not bring it back", async () => {
  let finish;
  api.updateOccasion.mockImplementation((id, body) => new Promise((resolve) => { finish = () => resolve({ status: 200, ok: true, data: { ok: true, occasion: { _id: id, ...body } } }); }));
  window.history.replaceState(null, "", `/occasions/${OID}/edit`);
  const c = await render({ id: OID });
  await click(button(c, "حفظ"));
  await unmountAll();
  window.history.replaceState(null, "", "/occasions");
  await act(async () => { finish(); await Promise.resolve(); });
  expect(window.location.pathname).toBe("/occasions");
});
