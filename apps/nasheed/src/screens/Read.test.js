// The read page (owner, 2026-11-27): one nasheed laid out like the PDF, for
// reading on a phone; edit and delete only for the signed-in manager.
import Read from "./Read.jsx";
import * as api from "../api";
import * as pdf from "../pdf";
import { SessionProvider } from "../session.jsx";
import { mount, unmountAll, ok, fail, flush, byText, click, button, toastText } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), getMe: jest.fn(), getPublic: jest.fn() }));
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

test("the read page shows the title and the lines, with a reading size of at least 18px", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  const c = await render();
  expect(c.querySelector("h1").textContent).toBe(NASHEED.title);
  expect(c.querySelector(".nasheed-lines").textContent).toContain("أَوْقَدْتَ");
  expect(parseFloat(c.querySelector(".nasheed-lines").style.fontSize)).toBeGreaterThanOrEqual(18);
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

test("an unknown id shows «النشيد غير موجود» with a link back", async () => {
  api.getMe.mockImplementation(() => fail(401, {}));
  api.getPublic.mockImplementation(() => fail(404, { code: "NOT_FOUND", message: "النشيد غير موجود" }));
  const c = await render("b".repeat(24));
  expect(c.textContent).toContain("النشيد غير موجود");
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
  expect(pdf.buildNasheedPdf).toHaveBeenCalledWith({ heading: "", nasheeds: [{ title: NASHEED.title, lines: NASHEED.lines }] });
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
