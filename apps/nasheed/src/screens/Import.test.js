// Creating nasheeds from a Word or PDF file (owner, 2026-12-05): everything
// found is shown first, only the ticked ones are created. Synthetic titles
// only; the file reading itself is tested in import/import.test.js.
import { act } from "react";
import Import from "./Import.jsx";
import * as api from "../api";
import { readFile } from "../import/read.js";
import { mount, unmountAll, ok, fail, flush, click, button } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), listPublic: jest.fn(), createNasheed: jest.fn() }));
jest.mock("../import/read.js", () => ({ readFile: jest.fn() }));

const verse = (sadr, ajuz) => ({ kind: "verse", sadr, ajuz });
const FOUND = [
  { title: "طلع البدر", lines: [verse("طلع البدر علينا", "من ثنيات الوداع"), { kind: "break" }, { kind: "center", text: "منشد:" }], marks: [] },
  { title: "أوقدت", lines: [{ kind: "center", text: "سطر" }], marks: [] },
  { title: "", lines: [{ kind: "center", text: "بلا عنوان" }], marks: [] },
  { title: "يا معشر", lines: [verse("يا معشر الاخوان", "لا تترددوا")], marks: ["الاخوان"] },
];

beforeEach(() => {
  api.listPublic.mockImplementation(() => ok({ nasheeds: [{ _id: "e".repeat(24), title: "أَوْقَدْتَ", lines: [] }] }));
  readFile.mockImplementation(async () => ({ nasheeds: FOUND.map((n) => ({ ...n, lines: [...n.lines] })) }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const choose = async (c, name = "أناشيد.docx") => {
  const input = c.querySelector('input[type="file"]');
  Object.defineProperty(input, "files", { value: [{ name }], configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush(); await flush();
};
const box = (c, title) => c.querySelector(`input[aria-label="إنشاء «${title}»"]`);
const items = (c) => [...c.querySelectorAll(".import-item")];
const render = async () => { const c = await mount(<Import />); await flush(); return c; };

test("everything found is listed first; a title already in the library and one without a title are not ticked", async () => {
  const c = await render();
  await choose(c);
  expect(c.textContent).toContain("وُجدت 4 أناشيد");
  expect(box(c, "طلع البدر").checked).toBe(true);
  expect(box(c, "أوقدت").checked).toBe(false);
  expect(items(c)[1].textContent).toContain("موجودة في الأناشيد بهذا العنوان");
  expect(box(c, "بلا عنوان").checked).toBe(false);
  expect(box(c, "بلا عنوان").disabled).toBe(true);
  expect(items(c)[2].textContent).toContain("اكتب عنوانًا لهذه الأنشودة");
  expect(items(c)[3].querySelector("mark").textContent).toBe("الاخوان");
  expect(button(c, "إنشاء 2 أناشيد")).toBeTruthy();
  expect(api.createNasheed).not.toHaveBeenCalled();
});

test("a nasheed opens to its title and lines, which can be fixed before creating", async () => {
  const c = await render();
  await choose(c);
  await click(items(c)[2].querySelector(".import-open"));
  const title = items(c)[2].querySelector('input[aria-label="العنوان"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(title, "الجديدة");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(box(c, "الجديدة").disabled).toBe(false);
  expect(items(c)[2].querySelector('input[aria-label="السطر 1 في الوسط"]').value).toBe("بلا عنوان");
});

test("only the ticked ones are created, one by one, as shown; a refused one stays with the reason", async () => {
  api.createNasheed
    .mockImplementationOnce(() => ok({ nasheed: { _id: "a".repeat(24) } }))
    .mockImplementationOnce(() => fail(400, { code: "BAD_NASHEED", message: "العنوان مطلوب" }));
  const c = await render();
  await choose(c);
  await click(box(c, "طلع البدر"));
  await click(box(c, "طلع البدر"));
  await click(button(c, "إنشاء 2 أناشيد"));
  await flush();
  expect(api.createNasheed.mock.calls.map(([body]) => body)).toEqual([
    { title: "طلع البدر", lines: [verse("طلع البدر علينا", "من ثنيات الوداع"), { kind: "break" }, { kind: "center", text: "منشد:" }] },
    { title: "يا معشر", lines: [verse("يا معشر الاخوان", "لا تترددوا")] },
  ]);
  expect(items(c)[0].textContent).toContain("أُنشئت");
  expect(items(c)[0].querySelector(`a[href="/n/${"a".repeat(24)}"]`)).not.toBeNull();
  expect(items(c)[3].querySelector("[role=alert]").textContent).toBe("العنوان مطلوب");
  expect(c.querySelector(".import-done").textContent).toContain("أُنشئت 1");
  expect(box(c, "يا معشر").checked).toBe(true);
});

test("a file that cannot be read or holds no nasheed says so", async () => {
  readFile.mockImplementationOnce(async () => ({ error: "تعذّرت قراءة الملف." }));
  const c = await render();
  await choose(c, "x.pdf");
  expect(c.querySelector("[role=alert]").textContent).toBe("تعذّرت قراءة الملف.");
  readFile.mockImplementationOnce(async () => ({ nasheeds: [] }));
  await choose(c, "y.pdf");
  expect(c.querySelector("[role=alert]").textContent).toContain("لم تُوجد أناشيد");
});
