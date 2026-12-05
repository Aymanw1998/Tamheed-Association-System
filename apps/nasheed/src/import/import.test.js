// Creating nasheeds from the owner's Word or PDF file (owner, 2026-12-05):
// reading the file into nasheeds. Synthetic text only; checked also against
// the owner's three sample files outside the repository.
import { strToU8, zipSync } from "fflate";
import { visualToLogical, runsFromOps } from "./pdfText.js";
import { linesFromRuns, nasheedsFromPdfLines, nasheedsFromParagraphs } from "./layout.js";
import { paragraphsFromXml, readDocx } from "./docx.js";
import { kindOf, readFile, NOT_A_FILE, UNREADABLE } from "./read.js";

describe("PDF glyphs", () => {
  test("Arabic glyphs drawn left to right read right to left, a «لا» glyph kept whole", () => {
    // «لا تترددوا» as drawn: the last letter first, «لا» one glyph.
    expect(visualToLogical(["ا", "و", "د", "د", "ر", "ت", "ت", " ", "لا"])).toBe("لا تترددوا");
    expect(visualToLogical(["ه", "ل", "ل", "ا"])).toBe("الله");
  });

  test("numbers inside Arabic keep their order; brackets are kept as the file holds them", () => {
    expect(visualToLogical([")", "1", "2", "(", " ", "ي", "ا"])).toBe("اي (12)");
    expect(visualToLogical(["2", "0", "2", "6"])).toBe("2026");
  });

  const OPS = { save: 1, restore: 2, transform: 3, beginText: 4, setFont: 5, setTextMatrix: 6, moveText: 7, showText: 8, showSpacedText: 9, setCharSpacing: 10 };
  const g = (unicode, width = 500, isSpace = false) => ({ unicode, width, isSpace });

  test("each run has where it is drawn, its size and its text; the font size may sit in the matrix", () => {
    const runs = runsFromOps(
      [OPS.beginText, OPS.setFont, OPS.setTextMatrix, OPS.showText, OPS.setTextMatrix, OPS.showText, OPS.setFont, OPS.setTextMatrix, OPS.showText],
      [null, ["f", 18], [1, 0, 0, 1, 400, 700], [[g("ا"), g("ي")]], [1, 0, 0, 1, 395, 700], [[g(" ", 250, true)]], ["f", 1], [12, 0, 0, 12, 100, 50], [[g("1")]]],
      OPS,
    );
    expect(runs.map(({ x, w, y, size, text, blank }) => ({ x, w, y, size, text, blank }))).toEqual([
      { x: 400, w: 18, y: 700, size: 18, text: "يا", blank: false },
      { x: 395, w: 4.5, y: 700, size: 18, text: " ", blank: true },
      { x: 100, w: 6, y: 50, size: 12, text: "1", blank: false },
    ]);
  });

  test("a TJ adjustment moves the next glyph; a transform moves the run", () => {
    const [run] = runsFromOps(
      [OPS.save, OPS.transform, OPS.setFont, OPS.setTextMatrix, OPS.showSpacedText, OPS.restore],
      [null, [1, 0, 0, 1, 10, 20], ["f", 10], [1, 0, 0, 1, 100, 100], [[g("a", 500), -500, g("b", 500)]], null],
      OPS,
    );
    expect(run).toMatchObject({ x: 110, w: 15, y: 120, text: "ab" });
    expect(run.glyphs.map((x) => x.x)).toEqual([110, 120]);
  });
});

describe("lines of a PDF page", () => {
  const run = (text, x, w, y = 700, size = 18, extra = {}) => ({ text, x, w, y, size, blank: !text.trim(), glyphs: [...text].map((u, i) => ({ u, x: x + w - (i + 1) * (w / text.length), w: w / text.length })), ...extra });

  test("runs on one height are one line read right to left; a drawn space parts words", () => {
    const [line] = linesFromRuns([run("دعو", 430, 30), run("يا", 470, 20), run(" ", 462, 5), run("تي", 420, 10)]);
    expect(line.text).toBe("يا دعوتي");
    expect(line.halves).toBeNull();
  });

  test("a blank drawn over letters or with no width is not a space", () => {
    const [line] = linesFromRuns([run("دعو", 430, 30), run(" ", 432, 5), run(" ", 431, 0), run("تي", 420, 10)]);
    expect(line.text).toBe("دعوتي");
  });

  test("a mark drawn on its own goes after the letter under it", () => {
    // «تبالي» with a damma drawn just left of the ت's start, over its ink.
    const letters = run("تبالي", 368, 30);
    const t = letters.glyphs[0];
    const [line] = linesFromRuns([letters, run("ُ", t.x - 0.7, 0)]);
    expect(line.text).toBe("تُبالي");
  });

  test("a gap far wider than the others parts a verse's halves", () => {
    const [line] = linesFromRuns([
      run("طلع", 480, 20), run(" ", 475, 5), run("البدر", 440, 35), run(" ", 435, 5), run("علينا", 400, 35),
      run("من", 260, 20), run(" ", 255, 5), run("ثنيات", 220, 35),
    ]);
    expect(line.halves).toEqual(["طلع البدر علينا", "من ثنيات"]);
  });
});

describe("nasheeds from PDF lines", () => {
  const L = (text, size = 18, halves = null) => ({ text, size, halves });

  test("a larger font or «##» starts a nasheed; a cover, contents and page numbers are left out", () => {
    const found = nasheedsFromPdfLines([
      L("أناشيد", 72), L("الفهرس", 36), L("طلع البدر ........ 3"),
      L("طلع البدر", 30), L("x", 18, ["طلع البدر علينا", "من ثنيات الوداع"]), L("***"), L("منشد:"), L("3"),
      L("## يا رسول الله"), L("صلوا عليه (2)"),
    ]);
    expect(found).toEqual([
      { title: "طلع البدر", lines: [{ kind: "verse", sadr: "طلع البدر علينا", ajuz: "من ثنيات الوداع" }, { kind: "break" }, { kind: "center", text: "منشد:" }], marks: [] },
      { title: "يا رسول الله", lines: [{ kind: "center", text: "صلوا عليه (2)" }], marks: [] },
    ]);
  });

  test("a صدر ending «،» on its line and an عجز ending «.» on the next are one verse", () => {
    const [n] = nasheedsFromPdfLines([L("## محمد"), L("محمد ذكره روح لأنفسنا،"), L("محمد شكره فرض على الأمم."), L("وحده،")]);
    expect(n.lines).toEqual([
      { kind: "verse", sadr: "محمد ذكره روح لأنفسنا،", ajuz: "محمد شكره فرض على الأمم." },
      { kind: "center", text: "وحده،" },
    ]);
  });

  test("words a PDF may have spoiled are marked, never changed", () => {
    const [n] = nasheedsFromPdfLines([L("## ن"), L("يا معشر الاخوان إيماننا بالل"), L("قال الحق")]);
    expect(n.lines[0].text).toBe("يا معشر الاخوان إيماننا بالل");
    expect(n.marks).toEqual(["الاخوان", "بالل"]);
  });

  test("breaks at the start or end of a nasheed are dropped; a nasheed with no lines is dropped", () => {
    expect(nasheedsFromPdfLines([L("## أ"), L("***"), L("سطر"), L("* * *"), L("## ب")])).toEqual([
      { title: "أ", lines: [{ kind: "center", text: "سطر" }], marks: [] },
    ]);
  });
});

describe("Word files", () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (text, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r>${text
    .split(/(\t|\n)/).map((t) => (t === "\t" ? "<w:tab/>" : t === "\n" ? "<w:br/>" : t ? `<w:t xml:space="preserve">${t}</w:t>` : "")).join("")}</w:r></w:p>`;
  const DOC = `<w:document ${W}><w:body>${[
    p("أناشيد"), p("الفهرس", "ae"), p("طلع البدر 3", "TOC2"),
    p("​طلع البدر", "2"),
    p("طلع البدر علينا\t\t\tمن ثنيات الوداع"), p("\t\t\t***"), p("منشد:\nجميع:"),
    p("يا رسول الله", "2"), p("\tصلوا عليه (2)\t"),
  ].join("")}<w:p><w:r><w:instrText> TOC \\o </w:instrText></w:r></w:p></w:body></w:document>`;
  const STYLES = `<w:styles ${W}><w:style w:styleId="2"><w:name w:val="heading 2"/></w:style><w:style w:styleId="ae"><w:name w:val="TOC Heading"/></w:style><w:style w:styleId="TOC2"><w:name w:val="toc 2"/></w:style></w:styles>`;
  const WANT = [
    { title: "طلع البدر", lines: [{ kind: "verse", sadr: "طلع البدر علينا", ajuz: "من ثنيات الوداع" }, { kind: "break" }, { kind: "center", text: "منشد:" }, { kind: "center", text: "جميع:" }], marks: [] },
    { title: "يا رسول الله", lines: [{ kind: "center", text: "صلوا عليه (2)" }], marks: [] },
  ];

  test("a heading starts a nasheed; tabs part a verse; the cover and contents are left out", () => {
    expect(nasheedsFromParagraphs(paragraphsFromXml(DOC, STYLES))).toEqual(WANT);
  });

  test("a .docx is unzipped and read; a file that is not one is refused", () => {
    const zip = zipSync({ "word/document.xml": strToU8(DOC), "word/styles.xml": strToU8(STYLES) });
    expect(nasheedsFromParagraphs(readDocx(zip.buffer))).toEqual(WANT);
    expect(() => readDocx(strToU8("not a zip").buffer)).toThrow("NOT_DOCX");
  });

  test("only .docx and .pdf are taken; a broken file says it could not be read", async () => {
    expect(kindOf({ name: "a.DOCX" })).toBe("docx");
    expect(kindOf({ name: "a.pdf" })).toBe("pdf");
    expect(kindOf({ name: "a.doc" })).toBeNull();
    expect(await readFile({ name: "a.txt" })).toEqual({ error: NOT_A_FILE });
    expect(await readFile({ name: "a.docx", arrayBuffer: async () => strToU8("x").buffer })).toEqual({ error: UNREADABLE });
  });
});
