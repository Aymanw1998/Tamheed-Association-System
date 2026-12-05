// Splitting the text of a Word or PDF file into nasheeds (owner, 2026-12-05).
// Read from the owner's own files: a title starts a nasheed; a line with its
// two halves apart is a verse (صدر, عجز); *** is a break; any other line is
// a centered line, labels like «منشد:» and «(2)» included, as written.
// Nothing here is created: the import screen shows it all first.

const MARKS = /^[ً-ٰٟۖ-ۭ]+$/;
const isBreak = (text) => /^\*{2,}$/.test(text.replace(/\s/g, ""));
// Invisible marks (zero-width space, direction marks) are dropped.
const tidy = (text) => text.replace(/[\u200B\u200E\u200F\u202A-\u202E\uFEFF]/g, "").replace(/\s+/g, " ").replace(/\s+([.،,:؛!؟)\]»])/g, "$1").replace(/([([«])\s+/g, "$1").trim();

// A word whose hamza a PDF may have lost: «الاخوان» was «الإخوان» in a file
// that maps the لإ glyph to plain «لا». Shown to be checked, never changed.
const MAYBE_HAMZA = /^[وفبكل]?الا/;
// So is a word ending «لل» (a «لله» glyph some fonts map without its «ه»).
const MAYBE_LILLAH = /لل$/;
const markedWords = (text) => text.split(/\s+/).filter((w) => MAYBE_HAMZA.test(w) || MAYBE_LILLAH.test(w));

function finish(found) {
  return found
    .map((n) => {
      const lines = [...n.lines];
      while (lines.length && lines[0].kind === "break") lines.shift();
      while (lines.length && lines[lines.length - 1].kind === "break") lines.pop();
      return { title: tidy(n.title), lines, marks: [...new Set(n.marks)] };
    })
    .filter((n) => n.lines.length);
}

// --- PDF ---

// Runs of one page (from pdfText.runsFromOps) → its lines, top to bottom.
// Runs on one height are one line, read right to left. A tashkeel mark
// drawn on its own goes back after the letter it is drawn over. Words are
// parted where the file draws a space (or leaves a clear gap); a gap far
// wider than the others is the space between a verse's halves.
const placeMark = (mark, runs, size) => {
  // A mark's drawing starts a little before its letter (its ink lies to the right).
  const probe = mark.x + size * 0.12;
  let best = null;
  for (const run of runs) {
    const glyphs = run.glyphs || [];
    for (let k = 0; k < glyphs.length; k += 1) {
      const g = glyphs[k];
      if (MARKS.test(g.u) || !g.u.trim()) continue;
      const outside = probe < g.x ? g.x - probe : probe > g.x + g.w ? probe - (g.x + g.w) : 0;
      const d = outside || Math.abs(probe - (g.x + g.w / 2)) / 1000;
      if (!best || d < best.d) best = { run, k, d };
    }
  }
  if (!best || best.d > size * 0.5) return false;
  const { run } = best;
  let k = best.k + 1;
  while (k < run.glyphs.length && MARKS.test(run.glyphs[k].u)) k += 1;
  run.glyphs.splice(k, 0, { u: mark.text.trim(), x: mark.x, w: 0 });
  run.text = run.glyphs.map((g) => g.u).join("");
  return true;
};

export function linesFromRuns(runs) {
  const rows = [];
  for (const run of [...runs].sort((a, b) => b.y - a.y)) {
    const row = rows.find((r) => Math.abs(r.y - run.y) <= Math.max(r.size, run.size) * 0.35);
    if (row) { row.runs.push(run); row.size = Math.max(row.size, run.size); } else rows.push({ y: run.y, size: run.size, runs: [run] });
  }
  return rows.map((row) => {
    const isMark = (r) => !r.blank && MARKS.test(r.text.trim());
    const rest = row.runs.filter((r) => !isMark(r)).map((r) => ({ ...r, glyphs: r.glyphs ? [...r.glyphs] : null }));
    for (const mark of row.runs.filter(isMark)) if (!placeMark(mark, rest.filter((r) => !r.blank), row.size)) rest.push(mark);
    // A blank counts as a space only where it is not drawn over letters (some
    // files draw zero-width or hidden spaces inside words).
    const inked = rest.filter((r) => !r.blank);
    const covered = (b) => inked.reduce((sum, r) => sum + Math.max(0, Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x)), 0);
    const sorted = rest.filter((r) => !r.blank || (r.w > row.size * 0.1 && covered(r) < r.w / 2)).sort((a, b) => (b.x + b.w) - (a.x + a.w));
    const words = [];
    let spaced = false;
    for (const run of sorted) {
      if (run.blank) { spaced = true; continue; }
      const last = words[words.length - 1];
      const gap = last ? last.left - (run.x + run.w) : 0;
      const apart = spaced || /^s/.test(run.text) || (last && /s$/.test(last.text)) || gap > row.size * 0.2;
      if (last && (isMark(run) || !apart)) {
        last.text += run.text;
        last.left = Math.min(last.left, run.x);
      } else {
        words.push({ text: run.text, left: run.x, gap });
      }
      spaced = false;
    }
    words.forEach((w) => { w.text = w.text.trim(); });
    const gaps = words.slice(1).map((w) => w.gap);
    let halves = null;
    if (gaps.length) {
      const widest = Math.max(...gaps);
      const at = gaps.indexOf(widest) + 1;
      const others = gaps.filter((_, i) => i !== at - 1).sort((a, b) => a - b);
      const usual = others.length ? others[Math.floor(others.length / 2)] : row.size * 0.3;
      if (widest >= row.size * 0.75 && widest >= usual * 2.5) {
        halves = [tidy(words.slice(0, at).map((w) => w.text).join(" ")), tidy(words.slice(at).map((w) => w.text).join(" "))];
      }
    }
    return { y: row.y, size: row.size, text: tidy(words.map((w) => w.text).join(" ")), halves };
  });
}

const mostCommon = (values) => {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
};

// The lines of all pages, in order → the nasheeds. A title is in a font
// clearly larger than the text, or starts with «##». A table of contents
// (dotted leaders) and page numbers are skipped; so is a title with no lines
// under it (a cover page).
export function nasheedsFromPdfLines(allLines) {
  const lines = allLines.filter((l) => l.text && !/\.{5,}|…{3,}/.test(l.text) && !/^[\d٠-٩\s\-–/]+$/.test(l.text));
  const body = mostCommon(lines.map((l) => Math.round(l.size)));
  const found = [];
  let current = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^#/.test(line.text) || line.size >= body * 1.25) {
      current = { title: line.text.replace(/^#+\s*/, ""), lines: [], marks: [] };
      found.push(current);
      continue;
    }
    if (!current) continue;
    current.marks.push(...markedWords(line.text));
    if (isBreak(line.text)) { current.lines.push({ kind: "break" }); continue; }
    if (line.halves) { current.lines.push({ kind: "verse", sadr: line.halves[0], ajuz: line.halves[1] }); continue; }
    // A صدر ending «،» on its own line, its عجز ending «.» on the next.
    const next = lines[i + 1];
    if (/،$/.test(line.text) && next && !next.halves && /\.$/.test(next.text) && !/^#/.test(next.text) && next.size < body * 1.25) {
      current.lines.push({ kind: "verse", sadr: line.text, ajuz: next.text });
      current.marks.push(...markedWords(next.text));
      i += 1;
      continue;
    }
    current.lines.push({ kind: "center", text: line.text });
  }
  return finish(found);
}

// --- Word ---

// Paragraphs of a Word file (docx.paragraphsFromXml) → the nasheeds. A
// heading starts a nasheed; everything before the first one (a cover, a
// table of contents) is skipped. Tabs part a verse's halves.
export function nasheedsFromParagraphs(paragraphs) {
  const found = [];
  let current = null;
  for (const p of paragraphs) {
    if (p.heading) {
      const title = tidy(p.text.replace(/\t/g, " "));
      if (title) { current = { title, lines: [], marks: [] }; found.push(current); }
      continue;
    }
    if (!current) continue;
    for (const piece of p.text.split("\n")) {
      const parts = piece.split(/\t+/).map(tidy).filter(Boolean);
      if (!parts.length) continue;
      if (parts.length >= 2) current.lines.push({ kind: "verse", sadr: parts[0], ajuz: parts.slice(1).join(" ") });
      else if (isBreak(parts[0])) current.lines.push({ kind: "break" });
      else current.lines.push({ kind: "center", text: parts[0] });
    }
  }
  return finish(found);
}
