// The list's PDF (owner, 2026-11-27; «قوائم المناسبات» 2026-12-06): A4, right
// to left, a cover and «فهرس الأناشيد» (each title with the page it starts
// on), then each nasheed on its own page with no number. Sharing opens the phone's share sheet, else downloads.
import { layoutPages, splitRows, buildNasheedPdf, sharePdf, pdfFileName, formatDate, PAGE, NAME_MAX } from "./pdf";
import html2canvas from "html2canvas";

jest.mock("html2canvas", () => jest.fn());
// A plain class: CRA resets jest.fn implementations before every test.
jest.mock("jspdf", () => {
  const docs = [];
  class jsPDF {
    constructor() {
      this.addPage = jest.fn();
      this.addImage = jest.fn();
      docs.push(this);
    }
    output() { return new Blob(["%PDF"], { type: "application/pdf" }); }
  }
  return { jsPDF, docs };
});

afterEach(() => { jest.clearAllMocks(); require("jspdf").docs.length = 0; document.body.innerHTML = ""; });

test("layoutPages keeps a block that fits whole on one page and moves it to the next page when it does not fit", () => {
  expect(layoutPages([300, 300, 300], 1000)).toEqual([[0, 1, 2]]);
  expect(layoutPages([600, 600, 300], 1000)).toEqual([[0], [1, 2]]);
});

test("layoutPages gives a block taller than a page its own page and drops none", () => {
  const result = layoutPages([200, 2500, 200], 1000);
  expect(result).toEqual([[0], [1], [2]]);
  expect(result.flat().sort()).toEqual([0, 1, 2]);
  expect(layoutPages([], 1000)).toEqual([]);
});

// «قوائم المناسبات» (owner, 2026-12-06): a cover, «فهرس الأناشيد», then each
// nasheed on its own page; no numbers on the titles. The contents give each
// nasheed's page (owner, 2026-12-07, after a sample of theirs).
const OCCASION = { name: "حفل الختام", date: "2026-12-06" };
const blankCanvas = () => ({ width: PAGE.width * 2, height: 400, toDataURL: () => "data:image/png;base64,AAAA" });

test("buildNasheedPdf draws the cover, the contents and the nasheeds in order, right to left, and cleans up", async () => {
  const pages = [];
  html2canvas.mockImplementation(async (el) => {
    pages.push(el.textContent);
    expect(el.getAttribute("dir")).toBe("rtl");
    expect(el.style.width).toBe(`${PAGE.width}px`);
    return blankCanvas();
  });
  const blob = await buildNasheedPdf({
    occasion: OCCASION,
    nasheeds: [
      { title: "الثاني", lines: [{ kind: "verse", sadr: "صدر", ajuz: "عجز" }] },
      { title: "الأول", lines: [{ kind: "center", text: "الله الله" }] },
    ],
  });
  expect(blob.type).toBe("application/pdf");
  expect(pages).toHaveLength(4);
  expect(pages[0]).toBe("فرقة تمهيد للإنشادحفل الختام06/12/2026");
  expect(pages[1]).toBe("فهرس الأناشيدالثاني3الأول4");
  expect(pages[2]).toContain("الثاني");
  expect(pages[3]).toContain("الأول");
  expect(pages.join("")).not.toMatch(/\d\./);
  expect(document.querySelector("[data-pdf-root]")).toBeNull();
});

test("the cover is one page tall, centred both ways, the logo on top", async () => {
  let cover = null;
  html2canvas.mockImplementation(async (el) => { if (!cover) cover = el.querySelector("[data-block='-2']"); return blankCanvas(); });
  await buildNasheedPdf({ occasion: OCCASION, nasheeds: [{ title: "أ", lines: [{ kind: "center", text: "س" }] }] });
  expect(cover.style.height).toBe(`${PAGE.height - 2 * PAGE.margin}px`);
  expect(cover.style.justifyContent).toBe("center");
  expect(cover.style.alignItems).toBe("center");
  expect(cover.firstElementChild.tagName).toBe("IMG");
});

// Many nasheeds: the contents go on over as many pages as they need.
test("contents longer than a page continue on the next page, every title once", async () => {
  const ROW = 100;
  const height = (el) => {
    if (el.classList.contains("nl-row")) return ROW;
    if (el.tagName === "H2") return 50;
    if (el.hasAttribute("data-block")) return (el.querySelector("h2") ? 50 : 0) + el.querySelectorAll(".nl-row").length * ROW;
    return 0;
  };
  const spy = jest.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function get() { return height(this); });
  const contents = [];
  html2canvas.mockImplementation(async (el) => {
    const block = el.querySelector("[data-block='-1']");
    if (block) contents.push({ rows: [...block.querySelectorAll(".nl-row .toc-title")].map((r) => r.textContent), height: height(block) });
    return blankCanvas();
  });
  const nasheeds = Array.from({ length: 30 }, (_, i) => ({ title: `أنشودة ${i + 1}`, lines: [{ kind: "center", text: "س" }] }));
  await buildNasheedPdf({ occasion: OCCASION, nasheeds });
  spy.mockRestore();
  expect(contents.length).toBeGreaterThan(1);
  contents.forEach((p) => expect(p.height).toBeLessThanOrEqual(PAGE.height - 2 * PAGE.margin));
  expect(contents.flatMap((p) => p.rows)).toEqual(nasheeds.map((n) => n.title));
});

// Like the owner's sample (2026-12-07): the title on the right, a dashed line,
// the page on the left; pages counted from the cover as 1, each nasheed's
// first page, after contents of two pages and a nasheed of two.
test("the contents give the page each nasheed starts on", async () => {
  const ROW = 100;
  const height = (el) => {
    if (el.classList.contains("nl-row")) return ROW;
    if (el.tagName === "H2") return 50;
    if (el.hasAttribute("data-block")) return (el.querySelector("h2") ? 50 : 0) + el.querySelectorAll(".nl-row").length * ROW;
    return 0;
  };
  const spy = jest.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function get() { return height(this); });
  const rows = [];
  html2canvas.mockImplementation(async (el) => {
    el.querySelectorAll("[data-block='-1'] .nl-row").forEach((r) => rows.push(r));
    return blankCanvas();
  });
  const line = { kind: "center", text: "س" };
  const nasheeds = Array.from({ length: 12 }, (_, i) => ({ title: `أنشودة ${i + 1}`, lines: i === 0 ? Array(15).fill(line) : [line] }));
  await buildNasheedPdf({ occasion: OCCASION, nasheeds });
  spy.mockRestore();
  expect(rows.map((r) => r.querySelector(".toc-page").textContent)).toEqual(["4", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16"]);
  expect(rows[0].querySelector(".toc-title").textContent).toBe("أنشودة 1");
  expect(rows[0].querySelector(".toc-leader").style.borderBottomStyle).toBe("dashed");
});

test("formatDate shows a stored day as dd/mm/yyyy", () => {
  expect(formatDate("2026-12-06")).toBe("06/12/2026");
  expect(formatDate("")).toBe("");
});

test("a page drawn taller than A4 continues onto the next pages and no slice is lost", async () => {
  html2canvas.mockImplementation(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = PAGE.width;
    canvas.height = Math.round(PAGE.height * 2.5);
    canvas.getContext = () => ({ drawImage: jest.fn() });
    canvas.toDataURL = () => "data:image/png;base64,AAAA";
    return canvas;
  });
  await buildNasheedPdf({ nasheeds: [{ title: "طويل", lines: [{ kind: "center", text: "س" }] }] });
  const [doc] = require("jspdf").docs;
  expect(doc.addImage).toHaveBeenCalledTimes(3);
  expect(doc.addImage.mock.calls[0][1]).toBe("JPEG");
  expect(doc.addPage).toHaveBeenCalledTimes(2);
});

// A nasheed longer than a page (owner, 2026-11-28): drawn as one tall picture
// it can exceed the iPhone's canvas limit and come out blank, so its lines go
// on as many pages as they need, each page no taller than A4.
test("a nasheed longer than a page is split by lines: every page fits A4, every line once, the title once", async () => {
  const ROW = 100;
  const TITLE_H = 50;
  const height = (el) => {
    if (el.classList.contains("nl-row")) return ROW;
    if (el.tagName === "H2") return TITLE_H;
    if (el.hasAttribute("data-block")) return (el.querySelector("h2") ? TITLE_H : 0) + el.querySelectorAll(".nl-row").length * ROW;
    return 0;
  };
  const spy = jest.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function get() { return height(this); });
  const pages = [];
  html2canvas.mockImplementation(async (el) => {
    pages.push({
      rows: [...el.querySelectorAll(".nl-row")].map((r) => r.textContent),
      titles: el.querySelectorAll("h2").length,
      height: [...el.children].reduce((sum, c) => sum + height(c), 0),
    });
    return { width: PAGE.width * 2, height: PAGE.height * 2, toDataURL: () => "data:image/jpeg;base64,AAAA" };
  });
  const lines = Array.from({ length: 40 }, (_, i) => ({ kind: "center", text: `سطر ${i + 1}` }));
  await buildNasheedPdf({ nasheeds: [{ title: "طويل جدًا", lines }] });
  spy.mockRestore();

  expect(pages.length).toBeGreaterThan(3);
  pages.forEach((p) => expect(p.height).toBeLessThanOrEqual(PAGE.height - 2 * PAGE.margin));
  expect(pages.flatMap((p) => p.rows)).toEqual(lines.map((l) => l.text));
  expect(pages.reduce((n, p) => n + p.titles, 0)).toBe(1);
  expect(pages[0].titles).toBe(1);
  // One drawn A4 page per PDF page: nothing is drawn taller than a page.
  const [doc] = require("jspdf").docs;
  expect(doc.addImage).toHaveBeenCalledTimes(pages.length);
});

// Seen in the browser (2026-11-28): a page measured a few pixels short came
// out a hair taller than A4 and added a blank page. What spills past A4 by
// less than the bottom margin is the margin's own white space.
test("a page a hair taller than A4 (within the bottom margin) stays one page, no blank page after it", async () => {
  html2canvas.mockImplementation(async () => ({
    width: PAGE.width * 2,
    height: Math.round((PAGE.height + PAGE.margin / 2) * 2),
    toDataURL: () => "data:image/jpeg;base64,AAAA",
  }));
  await buildNasheedPdf({ nasheeds: [{ title: "س", lines: [{ kind: "center", text: "س" }] }] });
  const [doc] = require("jspdf").docs;
  expect(doc.addImage).toHaveBeenCalledTimes(1);
  expect(doc.addPage).not.toHaveBeenCalled();
});

// The owner, 2026-11-28: every nasheed in the list starts on a page of its
// own; since 2026-12-06 the cover (-2) and the contents (-1) too.
test("layoutPages with groups starts every group on a new page", () => {
  // cover (-2), contents (-1), nasheed 0, nasheed 1, nasheed 2 split in two pieces
  expect(layoutPages([100, 100, 100, 100, 900, 300], 1000, [-2, -1, 0, 1, 2, 2])).toEqual([[0], [1], [2], [3], [4], [5]]);
  expect(layoutPages([100, 100], 1000, [0, 1])).toEqual([[0], [1]]);
  expect(layoutPages([100, 100, 100], 1000, [-1, -1, 0])).toEqual([[0, 1], [2]]);
});

test("without an occasion (one nasheed from its page) there is no cover and no contents", async () => {
  const pages = [];
  html2canvas.mockImplementation(async (el) => { pages.push(el.textContent); return blankCanvas(); });
  await buildNasheedPdf({ nasheeds: [{ title: "الأول", lines: [{ kind: "center", text: "سطر أ" }] }] });
  expect(pages).toEqual([expect.stringContaining("الأول")]);
  expect(pages[0]).not.toContain("فهرس");
});

test("splitRows puts the title with the first lines, keeps every group within the page and drops no line", () => {
  expect(splitRows([100, 100, 100, 100], 150, 400)).toEqual([[0, 1], [2, 3]]);
  expect(splitRows([100, 900, 100], 0, 400)).toEqual([[0], [1], [2]]);
  expect(splitRows([], 50, 400)).toEqual([]);
});

test("share opens the share sheet when the phone can share files", async () => {
  const share = jest.fn(() => Promise.resolve());
  Object.assign(navigator, { canShare: () => true, share });
  expect(await sharePdf(new Blob(["x"]), "أناشيد.pdf")).toBe("shared");
  expect(share.mock.calls[0][0].files[0].name).toBe("أناشيد.pdf");
});

test("share cancelled (AbortError) answers cancelled and does not download", async () => {
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  Object.assign(navigator, { canShare: () => true, share: jest.fn(() => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" }))) });
  expect(await sharePdf(new Blob(["x"]), "a.pdf")).toBe("cancelled");
  expect(click).not.toHaveBeenCalled();
  click.mockRestore();
});

test("no share support downloads the file", async () => {
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  URL.createObjectURL = jest.fn(() => "blob:x");
  URL.revokeObjectURL = jest.fn();
  Object.assign(navigator, { canShare: undefined, share: undefined });
  expect(await sharePdf(new Blob(["x"]), "a.pdf")).toBe("downloaded");
  expect(click).toHaveBeenCalled();
  click.mockRestore();
});

test("the file name comes from the heading, or the date, and is safe", () => {
  expect(pdfFileName("حفل / الختام", new Date("2026-11-27T10:00:00Z"))).toBe("أناشيد - حفل - الختام.pdf");
  expect(pdfFileName("", new Date("2026-11-27T10:00:00Z"))).toBe("أناشيد - 27-11-2026.pdf");
});

// Codex, 2026-11-28, finding 7: text with no rows to split by is cut, so a
// pasted endless name cannot draw a cover taller than A4 (the server keeps 120).
test("the occasion name on the cover is cut at NAME_MAX characters", async () => {
  let seen = "";
  html2canvas.mockImplementation(async (el) => { seen += el.querySelector("h1")?.textContent || ""; return blankCanvas(); });
  await buildNasheedPdf({ occasion: { name: "ح".repeat(5000), date: "2026-12-06" }, nasheeds: [{ title: "س", lines: [{ kind: "center", text: "س" }] }] });
  expect(NAME_MAX).toBe(120);
  expect(seen.length).toBe(NAME_MAX);
});

test("a PDF of one nasheed shows its title without a number (owner, 2026-11-30)", async () => {
  let seen = "";
  html2canvas.mockImplementation(async (el) => {
    seen += el.textContent;
    return { width: PAGE.width * 2, height: 400, toDataURL: () => "data:image/png;base64,AAAA" };
  });
  await buildNasheedPdf({ nasheeds: [{ title: "الوحيد", lines: [{ kind: "center", text: "الله الله" }] }] });
  expect(seen).toContain("الوحيد");
  expect(seen).not.toContain("1.");
});

test("the PDF uses the site's sizes: a nasheed title 30px and its verses 25px (owner, 2026-12-01)", async () => {
  const sizes = [];
  html2canvas.mockImplementation(async (el) => {
    const title = el.querySelector("h2");
    const lines = el.querySelector(".nasheed-lines");
    if (title) sizes.push(title.style.fontSize);
    if (lines) sizes.push(lines.style.fontSize);
    return { width: PAGE.width * 2, height: 400, toDataURL: () => "data:image/png;base64,AAAA" };
  });
  await buildNasheedPdf({ nasheeds: [{ title: "الوحيد", lines: [{ kind: "verse", sadr: "ص", ajuz: "ع" }] }] });
  expect(sizes).toContain("30px");
  expect(sizes).toContain("25px");
});

// Owner, 2026-12-01: the PDF is drawn in the reader's chosen font.
test("buildNasheedPdf draws in the font it is given", async () => {
  const fonts = [];
  html2canvas.mockImplementation(async (el) => { fonts.push(el.style.fontFamily); return { width: PAGE.width * 2, height: 400, toDataURL: () => "data:image/png;base64,AAAA" }; });
  await buildNasheedPdf({ nasheeds: [{ title: "أ", lines: [{ kind: "center", text: "الله" }] }], font: "'Amiri', serif" });
  expect(fonts.length).toBeGreaterThan(0);
  fonts.forEach((f) => expect(f).toContain("Amiri"));
});

// A name of one long word (no spaces) wraps inside the cover instead of
// running off its side (review, 2026-12-06).
test("the occasion name on the cover breaks a long word inside the page", async () => {
  let name = null;
  html2canvas.mockImplementation(async (el) => { if (!name) name = el.querySelector("h1"); return blankCanvas(); });
  await buildNasheedPdf({ occasion: { name: "ح".repeat(120), date: "2026-12-06" }, nasheeds: [{ title: "س", lines: [{ kind: "center", text: "س" }] }] });
  expect(name.style.overflowWrap).toBe("anywhere");
  expect(name.style.maxWidth).toBe("100%");
});

// A title of one long word breaks inside the page too, in «فهرس الأناشيد» and
// on the nasheed's own page (review 2026-12-07).
test("a long title breaks inside the page in the contents and on its page", async () => {
  const seen = [];
  html2canvas.mockImplementation(async (el) => { seen.push(...el.querySelectorAll("h2, .toc-title")); return blankCanvas(); });
  await buildNasheedPdf({ occasion: { name: "حفل", date: "2026-12-06" }, nasheeds: [{ title: "ط".repeat(120), lines: [{ kind: "center", text: "س" }] }] });
  const long = seen.filter((el) => el.textContent === "ط".repeat(120));
  expect(long.length).toBeGreaterThanOrEqual(2);
  long.forEach((el) => expect(el.style.overflowWrap).toBe("anywhere"));
});
