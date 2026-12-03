// Search over the library (owner, 2026-11-27); normalized once per load
// (Codex efficiency review, 2026-12-03). Synthetic values only.
import { matches, search, searchIndex } from "./arabic";

const LIST = [
  { _id: "1", title: "أوقدت", lines: [{ kind: "verse", sadr: "يا قُدسُ", ajuz: "صبرًا" }] },
  { _id: "2", title: "الأقصى", lines: [{ kind: "center", text: "مدينة السلام" }] },
];

test("search answers like matches, ignoring tashkeel and alif forms, words in any order", () => {
  const index = searchIndex(LIST);
  for (const q of ["", "اوقدت", "قدس", "صبرا يا", "السلام مدينه", "لا شيء"]) {
    expect(search(index, q).map((n) => n._id)).toEqual(LIST.filter((n) => matches(n, q)).map((n) => n._id));
  }
  expect(search(index, "قدس").map((n) => n._id)).toEqual(["1"]);
  expect(search(searchIndex(null), "x")).toEqual([]);
});
