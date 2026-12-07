import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import NasheedLines, { fitLines } from "./ui/NasheedLines.jsx";
import logo from "./logo.png";

// The list's PDF (owner, 2026-11-27), built in the browser: A4, right to
// left. For an occasion list (owner, 2026-12-06) a cover and «فهرس الأناشيد»
// first, the contents giving the page each nasheed starts on (owner,
// 2026-12-07); then each nasheed on its own page, its title (no number) and lines,
// laid out like the read page. Arabic is drawn by
// html2canvas (as ExportPDF.jsx does in the main system), so the shaping is
// the browser's own.
//
// A4 at 96 dpi; the page is drawn at this CSS size.
export const PAGE = { width: 794, height: 1123, margin: 48 };
const A4_MM = { width: 210, height: 297 };
// The occasion's name has no rows to split by, so it is cut: an endless pasted
// heading drew a page taller than A4 (Codex, 2026-11-28). The server keeps
// the same 120 (services/occasionLists.js), which fit on the cover.
export const NAME_MAX = 120;
// What spills past A4 by less than the bottom margin is that margin's white
// space, not a further page.
const MARGIN_MM = (PAGE.margin / PAGE.width) * A4_MM.width;

// Which blocks go on which page: a block that fits on the current page goes
// there; one that fits on an empty page but not here starts a new page; one
// taller than a page gets a page of its own (drawn across as many PDF pages
// as it needs). Every block is placed exactly once, in order.
// With groups (the nasheed each block belongs to; -2 the cover, -1 the
// contents), every group starts on a new page (owner, 2026-11-28 and
// 2026-12-06): the cover, the contents, and each nasheed.
export function layoutPages(heights, pageHeight, groups) {
  const pages = [];
  let current = [];
  let used = 0;
  heights.forEach((h, i) => {
    const prev = groups?.[current[current.length - 1]];
    if (groups && current.length && groups[i] !== prev) {
      pages.push(current);
      current = [];
      used = 0;
    }
    if (h > pageHeight) {
      if (current.length) pages.push(current);
      pages.push([i]);
      current = [];
      used = 0;
      return;
    }
    if (current.length && used + h > pageHeight) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(i);
    used += h;
  });
  if (current.length) pages.push(current);
  return pages;
}

// A nasheed longer than a page (owner, 2026-11-28): its lines are cut into
// page-sized groups, the title in the first. Drawn whole it would be one
// picture several pages tall, which the iPhone's canvas limit draws blank.
// Returns the row indexes of each group, in order, each row once; a group's
// height (the head for the first) stays within the page, except a single row
// taller than a page, which keeps a group of its own.
export function splitRows(rowHeights, headHeight, pageHeight) {
  const groups = [];
  let current = [];
  let used = headHeight;
  rowHeights.forEach((h, i) => {
    if (current.length && used + h > pageHeight) {
      groups.push(current);
      current = [];
      used = 0;
    }
    current.push(i);
    used += h;
  });
  if (current.length) groups.push(current);
  return groups;
}

// The drawn height, unrounded: offsetHeight rounds each line (30.4 → 30), and
// over a page of lines that added a blank page (seen 2026-11-28). The test
// environment draws nothing, so it falls back to offsetHeight there.
function heightOf(el) {
  return el.getBoundingClientRect().height || el.offsetHeight;
}

// A row's height with its own margins (a break has some).
function rowHeight(row) {
  const style = window.getComputedStyle(row);
  const margin = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
  return heightOf(row) + (String(style.marginTop).endsWith("px") ? margin : 0);
}

// Replaces a block taller than a page, in place, by its page-sized pieces.
function splitBlock(block, pageHeight) {
  const rows = [...block.querySelectorAll(".nl-row")];
  const title = block.querySelector("h2");
  const padding = parseFloat(block.style.paddingBottom) || 0;
  const head = (title ? heightOf(title) + (parseFloat(title.style.marginBottom) || 0) : 0);
  const groups = splitRows(rows.map(rowHeight), head, pageHeight - padding);
  if (groups.length < 2) return;
  groups.forEach((group) => {
    const piece = block.cloneNode(true);
    if (group !== groups[0]) piece.querySelector("h2")?.remove();
    const keep = new Set(group);
    [...piece.querySelectorAll(".nl-row")].forEach((row, i) => { if (!keep.has(i)) row.remove(); });
    block.parentNode.insertBefore(piece, block);
  });
  block.remove();
}

const VERSE_SIZE = 25;
const TITLE = { textAlign: "center", fontSize: "30px", fontWeight: 700, margin: "0 0 32px", color: "#1d4a63", overflowWrap: "anywhere" };
const BLOCK = { padding: "0 0 26px" };
const DARK = "#0b2a3a";
// The cover (owner, 2026-12-06): one page tall, everything in the middle of the page.
const COVER = {
  height: `${PAGE.height - 2 * PAGE.margin}px`, boxSizing: "border-box", display: "flex", flexDirection: "column",
  justifyContent: "center", alignItems: "center", textAlign: "center", gap: "28px", color: DARK,
};
const COVER_LOGO = { width: "200px", height: "200px", objectFit: "contain" };
const COVER_BAND = { margin: 0, fontSize: "34px", fontWeight: 700, color: "#1d4a63" };
const COVER_NAME = { margin: 0, fontSize: "44px", fontWeight: 800, lineHeight: 1.4, maxWidth: "100%", overflowWrap: "anywhere" };
const COVER_DATE = { margin: 0, fontSize: "28px", fontWeight: 600 };
const CONTENTS_TITLE = { ...TITLE, fontSize: "34px", color: DARK };
// A row as in the owner's sample (2026-12-07): the title on the right, a
// dashed line, the page on the left.
const CONTENTS_ROW = { display: "flex", alignItems: "flex-end", gap: "12px", fontSize: "24px", padding: "6px 0" };
const TOC_TITLE = { minWidth: 0, maxWidth: "80%", overflowWrap: "anywhere" };
const TOC_LEADER = { flex: "1 1 auto", minWidth: "40px", marginBottom: "9px", borderBottomWidth: "2px", borderBottomStyle: "dashed", borderBottomColor: "#8aa5b5" };
const TOC_PAGE = { minWidth: "36px", textAlign: "left", fontWeight: 700 };

// "2026-12-06" → "06/12/2026" (owner's call recorded in the spec).
export function formatDate(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

// No numbers on the titles (owner, 2026-12-06); the contents give pages (2026-12-07).
function Blocks({ occasion, nasheeds }) {
  return (
    <>
      {occasion && (
        <div data-block="-2" style={COVER}>
          <img src={logo} alt="" style={COVER_LOGO} />
          <p style={COVER_BAND}>فرقة تمهيد للإنشاد</p>
          <h1 style={COVER_NAME}>{String(occasion.name || "").trim().slice(0, NAME_MAX)}</h1>
          <p style={COVER_DATE}>{formatDate(occasion.date)}</p>
        </div>
      )}
      {occasion && (
        // Rows like a nasheed's, so a long contents goes on to the next page.
        <div data-block="-1" style={BLOCK}>
          <h2 style={CONTENTS_TITLE}>فهرس الأناشيد</h2>
          {nasheeds.map((n, i) => (
            <div key={i} className="nl-row" data-toc={i} style={CONTENTS_ROW}>
              <span className="toc-title" style={TOC_TITLE}>{n.title}</span>
              <span className="toc-leader" style={TOC_LEADER} />
              <span className="toc-page" style={TOC_PAGE} />
            </div>
          ))}
        </div>
      )}
      {nasheeds.map((n, i) => (
        <div data-block={i} key={i} style={BLOCK}>
          <h2 style={TITLE}>{n.title}</h2>
          <NasheedLines lines={n.lines} size={VERSE_SIZE} />
        </div>
      ))}
    </>
  );
}

const DEFAULT_FONT = "'IBM Plex Sans Arabic', 'IBM Plex Sans', Arial, sans-serif";
const pageStyle = (el, font = DEFAULT_FONT) => {
  Object.assign(el.style, {
    width: `${PAGE.width}px`,
    boxSizing: "border-box",
    padding: `${PAGE.margin}px`,
    background: "#ffffff",
    color: "#111111",
    fontFamily: font,
  });
  el.setAttribute("dir", "rtl");
  return el;
};

// One drawn page into the PDF; a drawing taller than A4 continues on the next
// pages (the same image moved up one page height each time).
function addCanvas(doc, canvas, first) {
  const heightMm = (canvas.height / canvas.width) * A4_MM.width;
  // JPEG: a page of words is a few hundred KB instead of several MB as PNG,
  // small enough to send on WhatsApp.
  const image = canvas.toDataURL("image/jpeg", 0.9);
  let offset = 0;
  let isFirst = first;
  do {
    if (!isFirst) doc.addPage();
    doc.addImage(image, "JPEG", 0, -offset, A4_MM.width, heightMm);
    isFirst = false;
    offset += A4_MM.height;
  } while (offset < heightMm - MARGIN_MM);
}

// The page each nasheed starts on, counted from the first page as 1, written
// into the contents. A laid-out page is one PDF page, except a block taller
// than a page, drawn across as many as addCanvas needs.
function numberContents(blocks, pages, heights, groups) {
  const first = new Map();
  let number = 1;
  pages.forEach((page) => {
    page.forEach((i) => { if (groups[i] >= 0 && !first.has(groups[i])) first.set(groups[i], number); });
    const drawn = page.reduce((sum, i) => sum + heights[i], 0) + 2 * PAGE.margin;
    number += Math.max(1, Math.ceil((drawn - PAGE.margin) / PAGE.height));
  });
  blocks.forEach((b) => b.querySelectorAll("[data-toc]").forEach((row) => {
    row.querySelector(".toc-page").textContent = String(first.get(Number(row.dataset.toc)) ?? "");
  }));
}

// font: the reader's chosen font (owner, 2026-12-01); the default otherwise.
// occasion { name, date }: an occasion list's cover and contents (owner,
// 2026-12-06); without it (one nasheed from its page) neither.
export async function buildNasheedPdf({ occasion = null, nasheeds = [], font = DEFAULT_FONT }) {
  // Loaded only when a PDF is made: most visitors only read.
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
  const root = pageStyle(document.createElement("div"), font);
  root.setAttribute("data-pdf-root", "");
  Object.assign(root.style, { position: "fixed", top: "0", left: "-10000px", zIndex: "-1" });
  document.body.appendChild(root);
  const react = createRoot(root);
  try {
    flushSync(() => react.render(<Blocks occasion={occasion} nasheeds={nasheeds} />));
    if (document.fonts?.ready) await document.fonts.ready;
    // The cover's logo loaded before it is drawn.
    await Promise.all([...root.querySelectorAll("img")].map((img) => img.decode?.().catch(() => {})));
    // Every half on one line (owner, 2026-12-02), now that the font is in.
    root.querySelectorAll(".nasheed-lines").forEach((el) => fitLines(el, VERSE_SIZE));
    const pageHeight = PAGE.height - 2 * PAGE.margin;
    // Copies, cut here, so the nodes React drew are left as React drew them.
    const work = pageStyle(document.createElement("div"), font);
    root.querySelectorAll("[data-block]").forEach((b) => work.appendChild(b.cloneNode(true)));
    root.appendChild(work);
    [...work.children].forEach((b) => { if (heightOf(b) > pageHeight) splitBlock(b, pageHeight); });
    const blocks = [...work.children];
    const heights = blocks.map(heightOf);
    const groups = blocks.map((b) => Number(b.dataset.block));
    const pages = layoutPages(heights, pageHeight, groups);
    numberContents(blocks, pages, heights, groups);

    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    for (let p = 0; p < pages.length; p += 1) {
      const page = pageStyle(document.createElement("div"), font);
      pages[p].forEach((i) => page.appendChild(blocks[i].cloneNode(true)));
      root.appendChild(page);
      const canvas = await html2canvas(page, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
      root.removeChild(page);
      addCanvas(doc, canvas, p === 0);
    }
    return doc.output("blob");
  } finally {
    react.unmount();
    root.remove();
  }
}

// A name a phone and a computer both accept.
export function pdfFileName(heading, date = new Date()) {
  const clean = String(heading || "").replace(/\s*[\\/:*?"<>|]+\s*/g, " - ").replace(/\s+/g, " ").trim().slice(0, 80);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `أناشيد - ${clean || `${dd}-${mm}-${date.getFullYear()}`}.pdf`;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// The phone's share sheet (WhatsApp and the rest) when it can share files,
// otherwise a download. "cancelled" when the user closed the share sheet.
export async function sharePdf(blob, filename) {
  const file = new File([blob], filename, { type: "application/pdf" });
  if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
    }
  }
  download(blob, filename);
  return "downloaded";
}

// Opens the PDF in a new tab to print; a blocked tab downloads it instead.
export function printPdf(blob, filename) {
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, "_blank");
  if (!opened) { URL.revokeObjectURL(url); download(blob, filename); return "downloaded"; }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return "opened";
}
