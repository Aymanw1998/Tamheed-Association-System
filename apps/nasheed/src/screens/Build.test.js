// Building a list for a performance (owner, 2026-11-27): pick from the
// library, order, add a heading, get the PDF. The list is never stored.
import Build from "./Build.jsx";
import * as api from "../api";
import * as pdf from "../pdf";
import { act } from "react";
import { mount, unmountAll, ok, flush, type, click, button, toastText, dragRow } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), listPublic: jest.fn() }));
jest.mock("../pdf", () => ({ ...jest.requireActual("../pdf"), buildNasheedPdf: jest.fn(), sharePdf: jest.fn(), printPdf: jest.fn() }));

const n = (id, title) => ({ _id: String(id).repeat(24), title, lines: [{ kind: "center", text: `سطر ${title}` }], updatedAt: "2026-11-27T10:00:00.000Z" });
const LIST = [n("a", "أوقدت"), n("b", "بدر"), n("c", "يا رسول الله")];

beforeEach(() => {
  api.listPublic.mockImplementation(() => ok({ nasheeds: LIST }));
  pdf.buildNasheedPdf.mockImplementation(async () => new Blob(["%PDF"]));
  pdf.sharePdf.mockImplementation(async () => "shared");
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const render = async () => { const c = await mount(<Build />); await flush(); return c; };
const picked = (c) => [...c.querySelectorAll(".picked li .grow")].map((el) => el.textContent);
const addButton = (c, title) => c.querySelector(`[aria-label="إضافة «${title}» إلى القائمة"]`);

test("pick from the library with search, drag to reorder, remove; the PDF button is disabled while the list is empty", async () => {
  const c = await render();
  expect(button(c, "إنشاء PDF").disabled).toBe(true);
  await type(c.querySelector("input[type=search]"), "بدر");
  expect(addButton(c, "أوقدت")).toBeNull();
  await click(addButton(c, "بدر"));
  await type(c.querySelector("input[type=search]"), "");
  await click(addButton(c, "يا رسول الله"));
  await click(addButton(c, "أوقدت"));
  expect(picked(c)).toEqual(["بدر", "يا رسول الله", "أوقدت"]);
  expect(c.querySelector('[aria-label*="للأعلى"], [aria-label*="للأسفل"]')).toBeNull();
  const list = c.querySelector(".picked");
  await dragRow(list, c.querySelector('[aria-label="اسحب لنقل «أوقدت»"]'), 30);
  expect(picked(c)).toEqual(["بدر", "أوقدت", "يا رسول الله"]);
  await dragRow(list, c.querySelector('[aria-label="اسحب لنقل «بدر»"]'), 80);
  expect(picked(c)).toEqual(["أوقدت", "بدر", "يا رسول الله"]);
  await click(c.querySelector('[aria-label="إزالة «بدر» من القائمة"]'));
  expect(picked(c)).toEqual(["أوقدت", "يا رسول الله"]);
  expect(button(c, "إنشاء PDF").disabled).toBe(false);
});

// Codex, 2026-11-28, finding 5: a phone opens the share sheet only right
// after a tap, and drawing a long PDF takes longer. So «إنشاء PDF» only
// makes the file; «مشاركة» and «طباعة» then act on their own tap at once.
test("the PDF receives the nasheeds in the chosen order and the typed heading; «مشاركة» then shares it at once", async () => {
  const c = await render();
  await click(addButton(c, "يا رسول الله"));
  await click(addButton(c, "أوقدت"));
  await type(c.querySelector("#heading"), "حفل الختام");
  await click(button(c, "إنشاء PDF"));
  const arg = pdf.buildNasheedPdf.mock.calls[0][0];
  expect(arg.heading).toBe("حفل الختام");
  expect(arg.nasheeds.map((x) => x.title)).toEqual(["يا رسول الله", "أوقدت"]);
  expect(arg.nasheeds[0].lines).toEqual(LIST[2].lines);
  expect(pdf.sharePdf).not.toHaveBeenCalled();
  await click(button(c, "مشاركة"));
  expect(pdf.sharePdf).toHaveBeenCalledWith(expect.any(Blob), "أناشيد - حفل الختام.pdf");
  await click(button(c, "طباعة"));
  expect(pdf.printPdf).toHaveBeenCalledWith(expect.any(Blob), "أناشيد - حفل الختام.pdf");
  expect(pdf.buildNasheedPdf).toHaveBeenCalledTimes(1);
});

test("a PDF made before the list changed is not offered: «مشاركة» goes until it is made again", async () => {
  const c = await render();
  await click(addButton(c, "بدر"));
  await click(button(c, "إنشاء PDF"));
  expect(button(c, "مشاركة")).toBeDefined();
  await click(addButton(c, "أوقدت"));
  expect(button(c, "مشاركة")).toBeUndefined();
  await click(button(c, "إنشاء PDF"));
  await type(c.querySelector("#heading"), "ب");
  expect(button(c, "مشاركة")).toBeUndefined();
});

// Codex, 2026-11-28, finding 7: an endless heading drew a page taller than A4.
test("the heading is limited in length", async () => {
  const c = await render();
  expect(Number(c.querySelector("#heading").maxLength)).toBe(pdf.HEADING_MAX);
});

test("a nasheed deleted meanwhile still prints from the lines already loaded", async () => {
  const c = await render();
  await click(addButton(c, "بدر"));
  api.listPublic.mockImplementation(() => ok({ nasheeds: [] }));
  await click(button(c, "إنشاء PDF"));
  expect(pdf.buildNasheedPdf.mock.calls[0][0].nasheeds[0].lines).toEqual(LIST[1].lines);
  expect(toastText()).not.toContain("خطأ");
});

test("share cancelled shows nothing; a download says where the file went", async () => {
  const c = await render();
  await click(addButton(c, "بدر"));
  await click(button(c, "إنشاء PDF"));
  pdf.sharePdf.mockImplementation(async () => "cancelled");
  await click(button(c, "مشاركة"));
  expect(toastText()).toBe("");
  pdf.sharePdf.mockImplementation(async () => "downloaded");
  await click(button(c, "مشاركة"));
  expect(toastText()).toContain("نُزّل ملف PDF");
});

test("a failed PDF says so", async () => {
  const c = await render();
  await click(addButton(c, "بدر"));
  pdf.buildNasheedPdf.mockImplementation(async () => { throw new Error("canvas"); });
  await click(button(c, "إنشاء PDF"));
  expect(toastText()).toContain("تعذّر إنشاء ملف PDF");
});

test("leaving the screen and coming back starts an empty list (nothing stored)", async () => {
  let c = await render();
  await click(addButton(c, "بدر"));
  expect(picked(c)).toEqual(["بدر"]);
  await unmountAll();
  c = await render();
  expect(picked(c)).toEqual([]);
  expect(window.localStorage.length).toBe(0);
});

// Codex re-review, 2026-11-28 (D): the list changed while its PDF was being
// made; the older PDF must not be offered as ready.
test("a change made while the PDF is being made drops that PDF", async () => {
  let finish;
  pdf.buildNasheedPdf.mockImplementation(() => new Promise((resolve) => { finish = () => resolve(new Blob(["%PDF"])); }));
  const c = await render();
  await click(addButton(c, "بدر"));
  await click(button(c, "إنشاء PDF"));
  await click(addButton(c, "أوقدت"));
  await act(async () => { finish(); });
  expect(button(c, "مشاركة")).toBeUndefined();
});
