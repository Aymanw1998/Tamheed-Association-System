// For search: no tashkeel or tatweel, one alif, ي for ى, ه for ة, ء for ؤ and
// ئ (owner, 2026-12-04), lower case.
// A copy of normalizeArabic in server/services/nasheeds.js; keep them the same.
export function normalizeArabic(value) {
  return String(value ?? "")
    .replace(/[ً-ٰٟۖ-ۭـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ؤئ]/g, "ء")
    .toLowerCase();
}

// Every text of a nasheed, for search.
export const nasheedText = (nasheed) => [
  nasheed?.title,
  ...(nasheed?.lines || []).flatMap((line) => [line.text, line.sadr, line.ajuz]),
].filter(Boolean).join(" ");

// The looser search (owner, 2026-12-04): «ال» at the start of a word is
// ignored, and a word of four letters or more may be one letter off (one
// changed, missing or extra) from a word of the text.
const LOOSE_FROM = 4;
const withoutAl = (word) => (word.length > 3 && word.startsWith("ال") ? word.slice(2) : word);
const wordsOf = (text) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const queryWords = (query) => wordsOf(normalizeArabic(query));

function oneApart(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

const entryFor = (item, text) => {
  const normal = normalizeArabic(text);
  return { item, text: normal, words: [...new Set(wordsOf(normal).map(withoutAl))] };
};

// 2: the word is in the text (with or without «ال»); 1: one letter off; 0: no.
function wordMatch(entry, word) {
  const bare = withoutAl(word);
  if (entry.text.includes(word) || entry.text.includes(bare)) return 2;
  if (bare.length >= LOOSE_FROM && entry.words.some((w) => oneApart(bare, w))) return 1;
  return 0;
}
// 2 when every word is exact, 1 when every word matches but some loosely, 0 otherwise.
function score(entry, words) {
  let worst = 2;
  for (const word of words) {
    worst = Math.min(worst, wordMatch(entry, word));
    if (!worst) return 0;
  }
  return worst;
}

// The list ready for search (Codex efficiency review, 2026-12-03): each text is
// normalized once when the list loads, not again on every key typed. Any list:
// textOf says what to read (the nasheed's title and lines by default).
export const searchIndex = (list, textOf = nasheedText) => (list || []).map((item) => entryFor(item, textOf(item)));

// The items that match, in their order: exact matches first, then loose ones.
export function search(index, query) {
  const words = queryWords(query);
  if (!words.length) return index.map((e) => e.item);
  const exact = [];
  const loose = [];
  for (const entry of index) {
    const s = score(entry, words);
    if (s === 2) exact.push(entry.item);
    else if (s === 1) loose.push(entry.item);
  }
  return [...exact, ...loose];
}

// Words match in any order; spaces in between are loose.
export const matches = (nasheed, query) => search(searchIndex([nasheed]), query).length > 0;

// Shown under a search result whose title does not match: the first line that
// has one of the words ("" when the title matches).
const lineText = (line) => (line.kind === "verse" ? [line.sadr, line.ajuz].filter(Boolean).join(" … ") : line.text || "");
export function matchLine(nasheed, query) {
  const words = queryWords(query);
  if (!words.length || score(entryFor(null, nasheed?.title || ""), words)) return "";
  for (const line of nasheed?.lines || []) {
    const text = lineText(line);
    if (text && words.some((w) => wordMatch(entryFor(null, text), w))) return text;
  }
  return "";
}

export const byTitle = (a, b) => String(a.title).localeCompare(String(b.title), "ar");
