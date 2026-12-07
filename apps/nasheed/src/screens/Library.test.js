// The library list (owner, 2026-11-27): titles A–Z, search over the title and
// every text in the lines, across spellings and without tashkeel.
import Library from "./Library.jsx";
import * as api from "../api";
import { SessionProvider } from "../session.jsx";
import { mount, unmountAll, ok, fail, type, flush } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), getMe: jest.fn(), listPublic: jest.fn() }));
jest.mock("../offline/store", () => ({ downloadedIds: jest.fn(async () => new Set()) }));

const n = (id, title, lines) => ({ _id: String(id).repeat(24), title, lines, updatedAt: "2026-11-27T10:00:00.000Z" });
const LIST = [
  n("b", "يا رسول الله", [{ kind: "center", text: "صلوا عليه" }]),
  n("a", "أُنشودة الفجر", [{ kind: "verse", sadr: "طَلَعَ البَدْرُ عَلَيْنَا", ajuz: "مِنْ ثَنِيَّاتِ الوَدَاعْ" }]),
  n("c", "بدر", [{ kind: "break" }, { kind: "center", text: "الله الله" }]),
];

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  api.getMe.mockImplementation(() => fail(401, { code: "NASHEED_SIGNED_OUT" }));
  api.listPublic.mockImplementation(() => ok({ nasheeds: LIST }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const shown = (c) => [...c.querySelectorAll("ul.list a")].map((a) => a.textContent.trim());
const render = async () => { const c = await mount(<SessionProvider><Library /></SessionProvider>); await flush(); return c; };

test("the list shows titles sorted and each opens its read page", async () => {
  const c = await render();
  expect(shown(c)).toEqual(["أُنشودة الفجر", "بدر", "يا رسول الله"]);
  expect(c.querySelector("ul.list a").getAttribute("href")).toBe(`/n/${"a".repeat(24)}`);
});

test("an empty library says «لا توجد أناشيد بعد»", async () => {
  api.listPublic.mockImplementation(() => ok({ nasheeds: [] }));
  const c = await render();
  expect(c.textContent).toContain("لا توجد أناشيد بعد");
});

test("a failed load says why and offers to try again", async () => {
  api.listPublic.mockImplementation(() => fail(500, { message: "خطأ" }));
  const c = await render();
  expect(c.querySelector("[role=alert]").textContent).toContain("خطأ");
  expect([...c.querySelectorAll("button")].some((b) => b.textContent === "إعادة المحاولة")).toBe(true);
});

test("search matches the title across spellings (انشوده finds أُنشودة)", async () => {
  const c = await render();
  await type(c.querySelector("input[type=search]"), "انشوده");
  expect(shown(c)).toEqual(["أُنشودة الفجر"]);
});

test("search matches any text in the lines and ignores tashkeel", async () => {
  const c = await render();
  await type(c.querySelector("input[type=search]"), "ثنيات الوداع");
  expect(shown(c)).toEqual(["أُنشودة الفجر"]);
  await type(c.querySelector("input[type=search]"), "صلوا");
  expect(shown(c)).toEqual(["يا رسول الله"]);
  await type(c.querySelector("input[type=search]"), "لا شيء هنا");
  expect(c.textContent).toContain("لا توجد نتائج");
});

// ---- Without internet (owner, 2026-12-03) ----
test("offline the library shows the last list seen, and marks nasheeds not on the device «غير منزّلة»", async () => {
  const store = require("../offline/store");
  window.localStorage.clear();
  let c = await render();
  await unmountAll();
  store.downloadedIds.mockImplementation(async () => new Set(["a".repeat(24)]));
  api.listPublic.mockImplementation(() => fail(0, { code: "NETWORK" }));
  c = await render();
  await flush();
  expect(shown(c)).toEqual(["أُنشودة الفجر", "بدر", "يا رسول الله"]);
  expect(c.textContent).toContain("لا يوجد اتصال بالإنترنت");
  const marked = [...c.querySelectorAll("li.not-downloaded a")].map((a) => a.textContent.trim());
  expect(marked).toEqual(["بدر", "يا رسول الله"]);
  expect(c.querySelector("[role=alert]")).toBeNull();
  window.localStorage.clear();
});

test("offline with nothing seen before shows the connection error", async () => {
  window.localStorage.clear();
  api.listPublic.mockImplementation(() => fail(0, { code: "NETWORK" }));
  const c = await render();
  expect(c.querySelector("[role=alert]").textContent).toContain("لا يوجد اتصال");
});

// «مجموع الأناشيد» under the search (owner, 2026-12-04): every nasheed, also while searching.
test("under the search: «مجموع الأناشيد: N», the whole library even while searching", async () => {
  const c = await render();
  const total = () => c.querySelector(".library-total").textContent;
  expect(total()).toBe("مجموع الأناشيد: 3");
  await type(c.querySelector('input[type="search"]'), "بدر");
  expect(shown(c).length).toBeLessThan(3);
  expect(total()).toBe("مجموع الأناشيد: 3");
});

test("no total while the library is loading or failed to load", async () => {
  api.listPublic.mockImplementation(() => fail(500, { message: "خطأ" }));
  const c = await render();
  expect(c.querySelector(".library-total")).toBeNull();
});

// Owner, 2026-12-04: the reading page moves through what the library shows.
test("the library keeps the list it shows for «السابقة» / «التالية», search results too", async () => {
  window.sessionStorage.clear();
  const c = await render();
  const kept = () => JSON.parse(window.sessionStorage.getItem("nasheed.browse"));
  expect(kept()).toEqual(["a", "c", "b"].map((x) => x.repeat(24)));
  await type(c.querySelector("input[type=search]"), "بدر");
  expect(kept()).toEqual(["a", "c"].map((x) => x.repeat(24)));
});

// «قوائم المناسبات» (owner, 2026-12-06): open to every guest.
test("a guest sees «قوائم المناسبات» and no staff buttons", async () => {
  const c = await render();
  const link = [...c.querySelectorAll(".page-head a")].find((a) => a.textContent === "قوائم المناسبات");
  expect(link.getAttribute("href")).toBe("/occasions");
  expect(c.textContent).not.toContain("إضافة أنشودة");
  expect(c.textContent).not.toContain("سلة المحذوفات");
});
