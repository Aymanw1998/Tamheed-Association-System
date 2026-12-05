// Reading a PDF's text glyph by glyph (owner, 2026-12-05: nasheeds created
// from the owner's own PDFs). pdf.js's ready text reverses Arabic letter by
// letter, which turns the one-glyph «لا» into «ال» and «الله» into «هللا» —
// and a reversed «لا» cannot be told from a real «ال» («قال»). The operator
// list gives each run's glyphs in drawing order (left to right), each with
// the PDF's own letters, so reversing glyphs, not letters, gives the text as
// written.

const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const LTR = /^[0-9A-Za-z٠-٩۰-۹]+$/;
const JOINS_LTR = /^[.,:/\-%]$/;

// Glyphs in drawing order → the order to read them in (indexes). A run with no Arabic or Hebrew stays as drawn; otherwise
// glyphs are reversed, and numbers and Latin words inside keep their own
// order. Brackets are not mirrored: the files hold them as read already.
function readingOrder(list) {
  if (!RTL.test(list.join(""))) return list.map((_, i) => i);
  const reversed = list.map((g, i) => ({ g, i })).reverse();
  const isLtr = (k) => {
    const g = reversed[k].g;
    if (LTR.test(g)) return true;
    return JOINS_LTR.test(g) && k > 0 && k < reversed.length - 1 && LTR.test(reversed[k - 1].g) && LTR.test(reversed[k + 1].g);
  };
  const out = [];
  let run = [];
  const flush = () => { out.push(...run.reverse()); run = []; };
  reversed.forEach((item, k) => {
    if (isLtr(k)) { run.push(item.i); return; }
    flush();
    out.push(item.i);
  });
  flush();
  return out;
}

export function visualToLogical(glyphs) {
  const list = glyphs.filter((g) => typeof g === "string" && g !== "");
  return readingOrder(list).map((i) => list[i]).join("");
}

// A PDF matrix [a b c d e f]; times(m, n) applies m first, then n.
const times = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const ID = [1, 0, 0, 1, 0, 0];
const move = (tx, ty) => [1, 0, 0, 1, tx, ty];

// The text runs of a page: where each starts and ends on the page, its size
// and its text. fnArray/argsArray come from page.getOperatorList(), OPS from
// pdf.js. Each run keeps its glyphs in reading order with where each is
// drawn, so a mark drawn apart (Word draws tashkeel on its own) can be put
// back after its letter; a run of spaces only is kept as blank.
export function runsFromOps(fnArray, argsArray, OPS) {
  const runs = [];
  let ctm = ID;
  const stack = [];
  let tm = ID;
  let tlm = ID;
  const text = { size: 0, charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, rise: 0 };

  const moveText = (tx, ty) => { tlm = times(move(tx, ty), tlm); tm = tlm; };
  const show = (items) => {
    if (!Array.isArray(items)) return;
    const base = times(tm, ctm);
    const at = (t) => times(move(t, text.rise), base)[4];
    const drawn = [];
    let tx = 0;
    for (const item of items) {
      if (typeof item === "number") { tx -= (item / 1000) * text.size * text.hScale; continue; }
      if (!item) continue;
      const advance = ((((item.width || 0) / 1000) * text.size) + text.charSpacing + (item.isSpace ? text.wordSpacing : 0)) * text.hScale;
      const from = at(tx);
      const to = at(tx + advance);
      if (item.unicode) drawn.push({ u: item.unicode, x: Math.min(from, to), w: Math.abs(to - from) });
      tx += advance;
    }
    const start = at(0);
    const end = at(tx);
    const glyphs = readingOrder(drawn.map((d) => d.u)).map((i) => drawn[i]);
    const value = glyphs.map((g) => g.u).join("");
    if (value) {
      runs.push({
        x: Math.min(start, end), w: Math.abs(end - start), y: times(move(0, text.rise), base)[5],
        size: Math.abs(text.size * (base[3] || base[0])), text: value, glyphs, blank: !value.trim(),
      });
    }
    tm = times(move(tx, 0), tm);
  };

  fnArray.forEach((fn, i) => {
    const args = argsArray[i] || [];
    switch (fn) {
      case OPS.save: stack.push({ ctm, text: { ...text } }); break;
      case OPS.restore: { const top = stack.pop(); if (top) { ctm = top.ctm; Object.assign(text, top.text); } break; }
      case OPS.transform: ctm = times(args, ctm); break;
      case OPS.beginText: tm = ID; tlm = ID; break;
      case OPS.setFont: text.size = Number(args[1]) || 0; break;
      case OPS.setTextMatrix: tm = [...args]; tlm = [...args]; break;
      case OPS.moveText: moveText(args[0], args[1]); break;
      case OPS.setLeadingMoveText: text.leading = -args[1]; moveText(args[0], args[1]); break;
      case OPS.nextLine: moveText(0, -text.leading); break;
      case OPS.setLeading: text.leading = args[0]; break;
      case OPS.setCharSpacing: text.charSpacing = args[0]; break;
      case OPS.setWordSpacing: text.wordSpacing = args[0]; break;
      case OPS.setHScale: text.hScale = args[0] / 100; break;
      case OPS.setTextRise: text.rise = args[0]; break;
      case OPS.showText:
      case OPS.showSpacedText: show(args[0]); break;
      case OPS.nextLineShowText: moveText(0, -text.leading); show(args[0]); break;
      case OPS.nextLineSetSpacingShowText:
        text.wordSpacing = args[0]; text.charSpacing = args[1]; moveText(0, -text.leading); show(args[2]); break;
      default:
    }
  });
  return runs;
}
