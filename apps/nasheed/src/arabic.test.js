// Search over the library (owner, 2026-11-27); normalized once per load
// (Codex efficiency review, 2026-12-03). Synthetic values only.
import { matches, search, searchIndex } from "./arabic";

const LIST = [
  { _id: "1", title: "أوقدت", lines: [{ kind: "verse", sadr: "يا قُدسُ", ajuz: "صبرًا" }] },
  { _id: "2", title: "الأقصى", lines: [{ kind: "center", text: "مدينة السلام" }] },
];

test("search answers like matches, ignoring tashkeel and alif forms", () => {
  const index = searchIndex(LIST);
  for (const q of ["", "اوقدت", "قدس", "قدس صبرا", "مدينه السلام", "لا شيء"]) {
    expect(search(index, q).map((n) => n._id)).toEqual(LIST.filter((n) => matches(n, q)).map((n) => n._id));
  }
  expect(search(index, "قدس").map((n) => n._id)).toEqual(["1"]);
  expect(search(searchIndex(null), "x")).toEqual([]);
});

// A looser search (owner, 2026-12-04): «ال» ignored, ؤ/ئ as ء, one wrong
// letter in a word of four or more, exact matches first.
import { normalizeArabic, matchLine } from "./arabic";

const MORE = [
  { _id: "a", title: "طلع البدر علينا", lines: [{ kind: "verse", sadr: "وجب الشكر علينا", ajuz: "ما دعا لله داع" }] },
  { _id: "b", title: "الرسول الكريم", lines: [{ kind: "center", text: "يا مسؤول القوم" }] },
  { _id: "c", title: "بدير القرية", lines: [] },
];
const ids = (q) => search(searchIndex(MORE), q).map((n) => n._id);

test("ؤ and ئ count as ء", () => {
  expect(normalizeArabic("مسئول")).toBe(normalizeArabic("مسؤول"));
  expect(normalizeArabic("مسؤول")).toBe("مسءول");
});

test("«ال» at the start of a word is ignored, both ways", () => {
  expect(ids("رسول")).toEqual(["b"]);
  expect(ids("الشكر")).toEqual(["a"]);
  expect(ids("القريه")).toEqual(["c"]);
  expect(ids("قريه")).toEqual(["c"]);
});

test("one wrong, missing or extra letter still finds a word of four letters or more", () => {
  expect(ids("الرسوك")).toEqual(["b"]);   // changed
  expect(ids("مسءل")).toEqual(["b"]);     // missing
  expect(ids("علينناا")).toEqual([]);     // two extra: too far
  expect(ids("عليننا")).toEqual(["a"]);   // one extra
  expect(ids("دعو")).toEqual([]);         // three letters: exact only
});

test("exact matches come before loose ones", () => {
  // «بدير» is exact in c and one letter from «البدر» in a.
  expect(ids("بدير")).toEqual(["c", "a"]);
});

// A sentence is not forgiving (owner, 2026-12-05): two words or more find only
// that sentence as written, its words together and in its order, every word
// exact, «ال» included; only tashkeel and letter forms are folded.
test("a sentence finds only the same sentence", () => {
  expect(ids("طلع البدر")).toEqual(["a"]);
  expect(ids("طلع البدر علينا وجب")).toEqual(["a"]);    // on into the first line
  expect(ids("وجب الشكر علينا ما دعا")).toEqual(["a"]); // across the halves of a verse
  expect(ids("طلع البد")).toEqual(["a"]);               // while still typing the last word
  expect(ids("مسءول القوم")).toEqual(["b"]);
  expect(ids("البدر طلع")).toEqual([]);   // another order
  expect(ids("طلع علينا")).toEqual([]);   // not together
  expect(ids("طلع بدر")).toEqual([]);     // «ال» dropped
  expect(ids("طلع البدير")).toEqual([]);  // one letter off
  expect(ids("بدير علينا")).toEqual([]);
});

test("matchLine with a sentence gives the line that has it", () => {
  expect(matchLine(MORE[0], "الشكر علينا")).toBe("وجب الشكر علينا … ما دعا لله داع");
  expect(matchLine(MORE[0], "طلع البدر")).toBe("");
});

test("a search over other texts: searchIndex takes what to read", () => {
  const items = [{ id: 1, label: "الأقصى" }, { id: 2, label: "أوقدت" }];
  expect(search(searchIndex(items, (i) => i.label), "اقصي").map((i) => i.id)).toEqual([1]);
});

test("matchLine gives the line that matches when the title does not", () => {
  expect(matchLine(MORE[0], "الشكر")).toBe("وجب الشكر علينا … ما دعا لله داع");
  expect(matchLine(MORE[0], "البدر")).toBe("");
  expect(matchLine(MORE[1], "مسئول")).toBe("يا مسؤول القوم");
});
