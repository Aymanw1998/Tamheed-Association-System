// «قوائم المناسبات» (owner, 2026-12-06): every saved list for everyone, the
// latest occasion first; one list's nasheeds and its PDF; staff edit and delete.
import { Occasion, Occasions } from "./Occasions.jsx";
import * as api from "../api";
import * as pdf from "../pdf";
import { SessionProvider } from "../session.jsx";
import { mount, unmountAll, ok, fail, flush, click, button, byText, toastText } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), getMe: jest.fn(), listOccasions: jest.fn(), getOccasion: jest.fn(), deleteOccasion: jest.fn() }));
jest.mock("../pdf", () => ({ ...jest.requireActual("../pdf"), buildNasheedPdf: jest.fn(), sharePdf: jest.fn(), printPdf: jest.fn() }));

const OID = "1".repeat(24);
const UPDATED = "2026-12-06T10:00:00.000Z";
const A = "a".repeat(24);
const B = "b".repeat(24);
const LINES = [{ kind: "center", text: "الله الله" }];
const OCCASION = {
  _id: OID, name: "حفل الختام", date: "2026-12-06", updatedAt: "2026-12-06T10:00:00.000Z",
  items: [{ _id: B, title: "بدر", lines: LINES }, { _id: "9".repeat(24), deleted: true }, { _id: A, title: "أوقدت", lines: LINES }],
};
const STAFF = { user: { name: "منشد", permissions: ["nasheeds.edit"] } };

beforeEach(() => {
  window.history.replaceState(null, "", "/occasions");
  window.sessionStorage.clear();
  api.getMe.mockImplementation(() => fail(401, { code: "NASHEED_SIGNED_OUT" }));
  api.listOccasions.mockImplementation(() => ok({ occasions: [{ _id: OID, name: "حفل الختام", date: "2026-12-06", count: 2 }] }));
  api.getOccasion.mockImplementation(() => ok({ occasion: OCCASION }));
  api.deleteOccasion.mockImplementation(() => ok());
  pdf.buildNasheedPdf.mockImplementation(async () => new Blob(["%PDF"]));
  pdf.sharePdf.mockImplementation(async () => "shared");
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const render = async (el) => { const c = await mount(<SessionProvider>{el}</SessionProvider>); await flush(); return c; };

test("a guest sees every list with its date as dd/mm/yyyy, and no «قائمة جديدة»", async () => {
  const c = await render(<Occasions />);
  const link = byText(c, "a", "حفل الختام");
  expect(link.getAttribute("href")).toBe(`/occasions/${OID}`);
  expect(c.textContent).toContain("06/12/2026");
  expect(byText(c, "a", "قائمة جديدة")).toBeUndefined();
});

test("staff see «قائمة جديدة»", async () => {
  api.getMe.mockImplementation(() => ok(STAFF));
  const c = await render(<Occasions />);
  expect(byText(c, "a", "قائمة جديدة").getAttribute("href")).toBe("/occasions/new");
});

test("a guest opens a list: its live nasheeds in order, each to read, no «تعديل», and the reading page moves through them", async () => {
  const c = await render(<Occasion id={OID} />);
  expect(c.querySelector("h1").textContent).toBe("حفل الختام");
  expect(c.textContent).toContain("06/12/2026");
  const links = [...c.querySelectorAll("ul.list a")];
  expect(links.map((a) => a.textContent)).toEqual(["بدر", "أوقدت"]);
  expect(links[0].getAttribute("href")).toBe(`/n/${B}`);
  expect(byText(c, "a", "تعديل")).toBeUndefined();
  expect(button(c, "حذف")).toBeUndefined();
  expect(JSON.parse(window.sessionStorage.getItem("nasheed.browse"))).toEqual([B, A]);
});

test("the PDF gets the occasion and the live nasheeds in order; «مشاركة» shares it under the occasion's name", async () => {
  const c = await render(<Occasion id={OID} />);
  await click(button(c, "إنشاء PDF"));
  const arg = pdf.buildNasheedPdf.mock.calls[0][0];
  expect(arg.occasion).toEqual({ name: "حفل الختام", date: "2026-12-06" });
  expect(arg.nasheeds).toEqual([{ title: "بدر", lines: LINES }, { title: "أوقدت", lines: LINES }]);
  expect(pdf.sharePdf).not.toHaveBeenCalled();
  await click(button(c, "مشاركة"));
  expect(pdf.sharePdf).toHaveBeenCalledWith(expect.any(Blob), "أناشيد - حفل الختام.pdf");
});

test("a list whose nasheeds were all deleted says so and offers no PDF", async () => {
  api.getOccasion.mockImplementation(() => ok({ occasion: { ...OCCASION, items: [{ _id: A, deleted: true }] } }));
  const c = await render(<Occasion id={OID} />);
  expect(c.textContent).toContain("لا أناشيد في هذه القائمة");
  expect(button(c, "إنشاء PDF").disabled).toBe(true);
});

test("a failed PDF says so", async () => {
  pdf.buildNasheedPdf.mockImplementation(async () => { throw new Error("canvas"); });
  const c = await render(<Occasion id={OID} />);
  await click(button(c, "إنشاء PDF"));
  expect(toastText()).toContain("تعذّر إنشاء ملف PDF");
});

test("staff edit and delete; delete asks first and goes back to the lists", async () => {
  api.getMe.mockImplementation(() => ok(STAFF));
  window.history.replaceState(null, "", `/occasions/${OID}`);
  const c = await render(<Occasion id={OID} />);
  expect(byText(c, "a", "تعديل").getAttribute("href")).toBe(`/occasions/${OID}/edit`);
  const confirm = jest.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  await click(button(c, "حذف"));
  expect(api.deleteOccasion).not.toHaveBeenCalled();
  await click(button(c, "حذف"));
  expect(confirm.mock.calls[1][0]).toContain("لا يمكن التراجع");
  // Only the version shown is deleted (review 2026-12-07).
  expect(api.deleteOccasion).toHaveBeenCalledWith(OID, UPDATED);
  expect(window.location.pathname).toBe("/occasions");
  confirm.mockRestore();
});

test("an unknown list says why", async () => {
  api.getOccasion.mockImplementation(() => fail(404, { code: "NOT_FOUND", message: "القائمة غير موجودة" }));
  const c = await render(<Occasion id={OID} />);
  expect(c.querySelector("[role=alert]").textContent).toBe("القائمة غير موجودة");
});
