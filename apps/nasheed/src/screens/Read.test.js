// The read page (owner, 2026-11-27): one nasheed laid out like the PDF, for
// reading on a phone; edit and delete only for the signed-in manager.
import { act } from "react";
import Read from "./Read.jsx";
import * as api from "../api";
import * as pdf from "../pdf";
import { SessionProvider } from "../session.jsx";
import { PlayerProvider } from "../player/PlayerProvider.jsx";
import { mount, unmountAll, ok, fail, flush, byText, click, button, toastText } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), getMe: jest.fn(), getPublic: jest.fn() }));
jest.mock("../offline/store", () => ({ offlineNasheed: jest.fn(async () => null) }));
jest.mock("../pdf", () => ({ ...jest.requireActual("../pdf"), buildNasheedPdf: jest.fn(), sharePdf: jest.fn(), printPdf: jest.fn() }));

const ID = "a".repeat(24);
const NASHEED = { _id: ID, title: "أوقدت في قلبي هواك", lines: [{ kind: "center", text: "الله الله" }, { kind: "verse", sadr: "أَوْقَدْتَ", ajuz: "وَقُلْتَ" }], updatedAt: "2026-11-27T10:00:00.000Z" };

beforeEach(() => {
  window.history.replaceState(null, "", `/n/${ID}`);
  api.getPublic.mockImplementation(() => ok({ nasheed: NASHEED }));
  pdf.buildNasheedPdf.mockImplementation(async () => new Blob(["%PDF"]));
  pdf.sharePdf.mockImplementation(async () => "shared");
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const render = async (id = ID) => { const c = await mount(<SessionProvider><Read id={id} /></SessionProvider>); await flush(); return c; };

test("the read page shows the title and the lines, the verses at 25px", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  const c = await render();
  expect(c.querySelector("h1").textContent).toBe(NASHEED.title);
  expect(c.querySelector(".nasheed-lines").textContent).toContain("أَوْقَدْتَ");
  // Owner, 2026-12-01: verses 25px everywhere (page and PDF).
  expect(c.querySelector(".nasheed-lines").style.fontSize).toBe("25px");
});

test("a guest sees no edit or delete on the read page; staff do", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  let c = await render();
  expect(byText(c, "a", "تعديل")).toBeUndefined();
  expect(byText(c, "button", "حذف")).toBeUndefined();
  await unmountAll();

  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.create", "nasheeds.delete", "nasheeds.edit", "nasheeds.purge"] } }));
  c = await render();
  expect(byText(c, "a", "تعديل").getAttribute("href")).toBe(`/n/${ID}/edit`);
  expect(byText(c, "button", "حذف")).toBeDefined();
});

// Codex, 2026-11-28, finding 3: one key per operation; each button shows only
// for its key (the server checks each write as well).
test("a user who may only edit sees «تعديل» and no «حذف»; one who may only delete the opposite", async () => {
  api.getMe.mockImplementation(() => ok({ user: { name: "محرر", permissions: ["nasheeds.edit"] } }));
  let c = await render();
  expect(byText(c, "a", "تعديل")).toBeDefined();
  expect(byText(c, "button", "حذف")).toBeUndefined();
  await unmountAll();
  api.getMe.mockImplementation(() => ok({ user: { name: "حاذف", permissions: ["nasheeds.delete"] } }));
  c = await render();
  expect(byText(c, "a", "تعديل")).toBeUndefined();
  expect(byText(c, "button", "حذف")).toBeDefined();
});

test("an unknown id shows «الأنشودة غير موجودة» with a link back", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  api.getPublic.mockImplementation(() => fail(404, { code: "NOT_FOUND", message: "الأنشودة غير موجودة" }));
  const c = await render("b".repeat(24));
  expect(c.textContent).toContain("الأنشودة غير موجودة");
  expect(byText(c, "a", "كل الأناشيد").getAttribute("href")).toBe("/");
});

// One nasheed as a PDF from its own page (owner, 2026-11-30), for whoever may
// build a list (signed in), like the list screen: «إنشاء PDF» makes the file,
// then «مشاركة» and «طباعة» each act on their own tap.
test("signed in, «إنشاء PDF» makes a PDF of this nasheed alone; «مشاركة» and «طباعة» then send it", async () => {
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.edit"] } }));
  const c = await render();
  expect(button(c, "مشاركة")).toBeUndefined();
  await click(button(c, "إنشاء PDF"));
  expect(pdf.buildNasheedPdf).toHaveBeenCalledWith({ heading: "", nasheeds: [{ title: NASHEED.title, lines: NASHEED.lines }], font: expect.stringContaining("IBM Plex Sans Arabic") });
  expect(pdf.sharePdf).not.toHaveBeenCalled();
  await click(button(c, "مشاركة"));
  expect(pdf.sharePdf).toHaveBeenCalledWith(expect.any(Blob), `أناشيد - ${NASHEED.title}.pdf`);
  await click(button(c, "طباعة"));
  expect(pdf.printPdf).toHaveBeenCalledWith(expect.any(Blob), `أناشيد - ${NASHEED.title}.pdf`);
  expect(pdf.buildNasheedPdf).toHaveBeenCalledTimes(1);
});

test("a guest sees no «إنشاء PDF», as on the list screen", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  const c = await render();
  expect(button(c, "إنشاء PDF")).toBeUndefined();
});

test("a PDF that fails to draw says so and offers no share", async () => {
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.edit"] } }));
  pdf.buildNasheedPdf.mockImplementation(async () => { throw new Error("canvas"); });
  const c = await render();
  await click(button(c, "إنشاء PDF"));
  expect(toastText()).toContain("تعذّر إنشاء ملف PDF");
  expect(button(c, "مشاركة")).toBeUndefined();
});

// Owner, 2026-12-01: the reader picks the font; it is kept on this device and
// the PDF made here uses it.
test("«الخط» changes the font of the title and verses, is remembered, and goes into the PDF", async () => {
  window.localStorage.clear();
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.edit"] } }));
  let c = await render();
  const group = c.querySelector("[role=group][aria-label='الخط']");
  expect(byText(group, "button", "عادي").getAttribute("aria-pressed")).toBe("true");
  await click(byText(group, "button", "أميري"));
  expect(byText(group, "button", "أميري").getAttribute("aria-pressed")).toBe("true");
  expect(c.querySelector(".nasheed-lines").style.fontFamily).toContain("Amiri");
  expect(c.querySelector("h1").style.fontFamily).toContain("Amiri");
  await click(button(c, "إنشاء PDF"));
  expect(pdf.buildNasheedPdf.mock.calls[0][0].font).toContain("Amiri");
  await unmountAll();
  c = await render();
  expect(c.querySelector(".nasheed-lines").style.fontFamily).toContain("Amiri");
  window.localStorage.clear();
});

test("with storage blocked the page still opens in the default font", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  const spy = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  const c = await render();
  expect(c.querySelector(".nasheed-lines").style.fontFamily).toContain("IBM Plex Sans Arabic");
  spy.mockRestore();
});

// ---- «استماع» (owner, 2026-12-03) ----
test("«استماع» shows only for a nasheed with a recording and plays it", async () => {
  jest.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  api.getMe.mockImplementation(() => fail(401, {}));
  const at = "2026-12-03T10:00:00.000Z";
  let c = await mount(<SessionProvider><PlayerProvider><Read id={ID} /></PlayerProvider></SessionProvider>);
  await flush();
  expect(button(c, "استماع")).toBeUndefined();
  await unmountAll();
  api.getPublic.mockImplementation(() => ok({ nasheed: { ...NASHEED, audio: { size: 9, updatedAt: at } } }));
  c = await mount(<SessionProvider><PlayerProvider><Read id={ID} /></PlayerProvider></SessionProvider>);
  await flush();
  await click(button(c, "استماع"));
  await flush();
  expect(c.querySelector("audio").getAttribute("src")).toBe(`/api/nasheed/public/${ID}/audio?v=${Date.parse(at)}`);
  HTMLMediaElement.prototype.play.mockRestore();
});

test("offline a downloaded nasheed opens from the device", async () => {
  const store = require("../offline/store");
  store.offlineNasheed.mockImplementation(async (id) => (id === ID ? NASHEED : null));
  api.getMe.mockImplementation(() => fail(0, {}));
  api.getPublic.mockImplementation(() => fail(0, { code: "NETWORK" }));
  const c = await render();
  await flush();
  expect(c.querySelector("h1").textContent).toBe(NASHEED.title);
});

// Moving fast between nasheeds (owner, 2026-12-04): shown at once from the
// library kept on the device, «السابقة» / «التالية» through the list the
// reader came from, and a swipe (finger left to right = the next one).
describe("moving between nasheeds", () => {
  const B = "b".repeat(24);
  const C = "c".repeat(24);
  const at = () => window.location.pathname;
  beforeEach(() => {
    api.getMe.mockImplementation(() => fail(401, {}));
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  test("the nasheed shows at once from the kept library, then the server's copy replaces it", async () => {
    window.localStorage.setItem("nasheed.library", JSON.stringify([{ ...NASHEED, title: "كما حُفظ" }]));
    let answer;
    api.getPublic.mockImplementation(() => new Promise((r) => { answer = r; }));
    const c = await render();
    expect(c.querySelector("h1").textContent).toBe("كما حُفظ");
    expect(c.textContent).not.toContain("جارٍ التحميل");
    await act(async () => { answer({ status: 200, ok: true, data: { ok: true, nasheed: NASHEED } }); });
    expect(c.querySelector("h1").textContent).toBe(NASHEED.title);
  });

  test("without internet the kept copy stays, with no error", async () => {
    window.localStorage.setItem("nasheed.library", JSON.stringify([NASHEED]));
    api.getPublic.mockImplementation(() => fail(0, {}));
    const c = await render();
    expect(c.querySelector("h1").textContent).toBe(NASHEED.title);
    expect(c.querySelector("[role=alert]")).toBeNull();
  });

  test("«السابقة» and «التالية» move through the list the reader came from", async () => {
    window.sessionStorage.setItem("nasheed.browse", JSON.stringify([B, ID, C]));
    const c = await render();
    expect(c.querySelector(".read-nav").textContent).toContain("2 من 3");
    await click(button(c, "التالية"));
    expect(at()).toBe(`/n/${C}`);
    await click(button(c, "السابقة"));
    expect(at()).toBe(`/n/${B}`);
  });

  test("with no list kept, the whole library A–Z; nothing past the ends", async () => {
    window.localStorage.setItem("nasheed.library", JSON.stringify([
      { ...NASHEED, _id: C, title: "ياء" }, { ...NASHEED, title: "ثاء" }, { ...NASHEED, _id: B, title: "تاء" },
    ]));
    const c = await render();
    expect(c.querySelector(".read-nav").textContent).toContain("2 من 3");
    window.sessionStorage.setItem("nasheed.browse", JSON.stringify([ID, B]));
    const d = await render();
    expect(button(d, "السابقة")).toBeUndefined();
    expect(button(d, "التالية")).toBeDefined();
  });

  const swipe = async (el, dx, dy = 0) => {
    const touch = (x, y) => ({ clientX: x, clientY: y });
    await act(async () => {
      el.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), { touches: [touch(200, 300)] }));
      el.dispatchEvent(Object.assign(new Event("touchend", { bubbles: true }), { changedTouches: [touch(200 + dx, 300 + dy)] }));
    });
  };

  test("a swipe left to right opens the next, right to left the previous; a scroll does nothing", async () => {
    window.sessionStorage.setItem("nasheed.browse", JSON.stringify([B, ID, C]));
    const c = await render();
    const lines = c.querySelector(".nasheed-lines");
    await swipe(lines, 30);
    await swipe(lines, 80, 120);
    expect(at()).toBe(`/n/${ID}`);
    await swipe(lines, 100);
    expect(at()).toBe(`/n/${C}`);
    window.history.replaceState(null, "", `/n/${ID}`);
    await swipe(lines, -100);
    expect(at()).toBe(`/n/${B}`);
  });
});
