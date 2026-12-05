// Reading a Word file (.docx) for creating nasheeds (owner, 2026-12-05).
// A .docx is a zip; its text is word/document.xml and its style names are in
// word/styles.xml. Each paragraph comes back with its text (tabs kept, line
// breaks as \n) and whether it is a heading, which starts a nasheed. Table of
// contents paragraphs are left out.
import { strFromU8, unzipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const attr = (el, name) => el?.getAttributeNS(W, name) ?? el?.getAttribute(`w:${name}`) ?? null;
const nodes = (list) => Array.from({ length: list?.length || 0 }, (_, i) => list[i]);
const child = (el, name) => (el ? nodes(el.childNodes).find((n) => n.namespaceURI === W && n.localName === name) || null : null);

function styleNames(stylesXml) {
  const names = new Map();
  if (!stylesXml) return names;
  const doc = new DOMParser().parseFromString(stylesXml, "application/xml");
  for (const style of nodes(doc.getElementsByTagNameNS(W, "style"))) {
    names.set(attr(style, "styleId"), String(attr(child(style, "name"), "val") || "").toLowerCase());
  }
  return names;
}

// The text of a paragraph in order: w:t, w:tab as a tab, w:br/w:cr as a line
// break. Field codes (w:instrText) and deleted text are not text.
function textOf(node) {
  let out = "";
  for (const n of nodes(node.childNodes)) {
    if (n.nodeType !== 1) continue;
    if (n.namespaceURI === W) {
      if (n.localName === "t") { out += n.textContent; continue; }
      if (n.localName === "tab") { out += "\t"; continue; }
      if (n.localName === "br" || n.localName === "cr") { out += "\n"; continue; }
      if (["instrText", "delText", "pPr", "rPr", "del"].includes(n.localName)) continue;
    }
    out += textOf(n);
  }
  return out;
}

export function paragraphsFromXml(documentXml, stylesXml) {
  const names = styleNames(stylesXml);
  const doc = new DOMParser().parseFromString(documentXml, "application/xml");
  const paragraphs = [];
  for (const p of nodes(doc.getElementsByTagNameNS(W, "p"))) {
    const pPr = child(p, "pPr");
    const id = attr(child(pPr, "pStyle"), "val");
    const name = names.get(id) || String(id || "").toLowerCase();
    if (/^toc/.test(name)) continue;
    const heading = /^(heading [1-9]|title)$/.test(name) || child(pPr, "outlineLvl") !== null;
    paragraphs.push({ heading, text: textOf(p) });
  }
  return paragraphs;
}

export function readDocx(buffer) {
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer), { filter: (f) => f.name === "word/document.xml" || f.name === "word/styles.xml" });
  } catch {
    files = {};
  }
  if (!files["word/document.xml"]) throw new Error("NOT_DOCX");
  return paragraphsFromXml(strFromU8(files["word/document.xml"]), files["word/styles.xml"] && strFromU8(files["word/styles.xml"]));
}
