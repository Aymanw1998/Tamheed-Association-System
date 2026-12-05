// Reading the owner's Word or PDF file into nasheeds, on the device (owner,
// 2026-12-05): the file is never sent; only the nasheeds the owner approves
// are created. pdf.js is loaded only here, run on the page (no worker file),
// and is kept out of the service worker's precache.
import { readDocx } from "./docx.js";
import { runsFromOps } from "./pdfText.js";
import { linesFromRuns, nasheedsFromParagraphs, nasheedsFromPdfLines } from "./layout.js";

export const NOT_A_FILE = "اختر ملف Word (‎.docx) أو PDF";
export const UNREADABLE = "تعذّرت قراءة الملف. تأكد أنه ملف Word (‎.docx) أو PDF مكتوب (ليس صورة).";

async function loadPdfJs() {
  const pdfjs = await import(/* webpackChunkName: "pdfjs" */ "pdfjs-dist/legacy/build/pdf.mjs");
  if (!window.pdfjsWorker) {
    window.pdfjsWorker = await import(/* webpackChunkName: "pdfjs" */ "pdfjs-dist/legacy/build/pdf.worker.mjs");
  }
  return pdfjs;
}

async function readPdf(buffer) {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, verbosity: 0 }).promise;
  const lines = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const ops = await page.getOperatorList();
    lines.push(...linesFromRuns(runsFromOps(ops.fnArray, ops.argsArray, pdfjs.OPS)));
  }
  await doc.destroy();
  return nasheedsFromPdfLines(lines);
}

// The kind of file by its name (a phone may give no type).
export const kindOf = (file) => {
  const name = String(file?.name || "").toLowerCase();
  if (name.endsWith(".docx")) return "docx";
  if (name.endsWith(".pdf")) return "pdf";
  return null;
};

// → { nasheeds: [{ title, lines, marks }] } or { error }.
export async function readFile(file) {
  const kind = kindOf(file);
  if (!kind) return { error: NOT_A_FILE };
  try {
    const buffer = await file.arrayBuffer();
    const nasheeds = kind === "docx" ? nasheedsFromParagraphs(readDocx(buffer)) : await readPdf(buffer);
    return { nasheeds };
  } catch {
    return { error: UNREADABLE };
  }
}
