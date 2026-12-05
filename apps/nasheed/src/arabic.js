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
  const all = wordsOf(normal);
  return { item, text: normal, phrase: ` ${all.join(" ")} `, words: [...new Set(all.map(withoutAl))] };
};

// 2: the word is in the text (with or without «ال»); 1: one letter off; 0: no.
function wordMatch(entry, word) {
  const bare = withoutAl(word);
  if (entry.text.includes(word) || entry.text.includes(bare)) return 2;
  if (bare.length >= LOOSE_FROM && entry.words.some((w) => oneApart(bare, w))) return 1;
  return 0;
}
// A sentence is not forgiving (owner, 2026-12-05): two words or more match
// only that sentence as written, its words together and in its order, «ال»
// and every letter kept (tashkeel and letter forms are folded as everywhere).
// The first and last words may be part of a word, so it finds while typing.
const hasSentence = (entry, words) => entry.phrase.includes(words.join(" "));

// One word: 2 exact, 1 one letter off, 0 no. A sentence: 2 when the text has
// it, 0 otherwise.
function score(entry, words) {
  if (words.length > 1) return hasSentence(entry, words) ? 2 : 0;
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

// One word loosely, a sentence only as written.
export const matches = (nasheed, query) => search(searchIndex([nasheed]), query).length > 0;

// Shown under a search result whose title does not match: the first line that
// has the word or the sentence ("" when the title matches).
const lineText = (line) => (line.kind === "verse" ? [line.sadr, line.ajuz].filter(Boolean).join(" … ") : line.text || "");
export function matchLine(nasheed, query) {
  const words = queryWords(query);
  if (!words.length || score(entryFor(null, nasheed?.title || ""), words)) return "";
  for (const line of nasheed?.lines || []) {
    const text = lineText(line);
    if (text && score(entryFor(null, text), words)) return text;
  }
  return "";
}

export const byTitle = (a, b) => String(a.title).localeCompare(String(b.title), "ar");
