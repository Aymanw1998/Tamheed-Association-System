// For search: no tashkeel or tatweel, one alif, ي for ى, ه for ة, lower case.
// A copy of normalizeArabic in server/services/nasheeds.js; keep them the same.
export function normalizeArabic(value) {
  return String(value ?? "")
    .replace(/[ً-ٰٟۖ-ۭـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

// Every text of a nasheed, for search.
export const nasheedText = (nasheed) => [
  nasheed?.title,
  ...(nasheed?.lines || []).flatMap((line) => [line.text, line.sadr, line.ajuz]),
].filter(Boolean).join(" ");

// Words match in any order; spaces in between are loose.
export function matches(nasheed, query) {
  const words = normalizeArabic(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = normalizeArabic(nasheedText(nasheed));
  return words.every((word) => text.includes(word));
}

// The library ready for search (Codex efficiency review, 2026-12-03): each
// nasheed's text is normalized once when the list loads, not again on every
// key typed. search(index, query) -> the nasheeds that match, in order.
export const searchIndex = (list) => (list || []).map((nasheed) => ({ nasheed, text: normalizeArabic(nasheedText(nasheed)) }));
export function search(index, query) {
  const words = normalizeArabic(query).split(/\s+/).filter(Boolean);
  if (!words.length) return index.map((e) => e.nasheed);
  return index.filter((e) => words.every((word) => e.text.includes(word))).map((e) => e.nasheed);
}

export const byTitle =(a, b) => String(a.title).localeCompare(String(b.title), "ar");
