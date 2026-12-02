// One nasheed's lines (owner, 2026-11-27): a verse is one row, صدر on the
// right and عجز on the left, on a phone too; a centered line is centered; a
// break is ***. The read page and the PDF use this same component.
import NasheedLines, { fitLines, MIN_SIZE } from "./NasheedLines.jsx";
import { mount, unmountAll } from "../testUtils";

afterEach(unmountAll);

const LINES = [
  { kind: "center", text: "اللهُ اللهْ" },
  { kind: "verse", sadr: "أَوْقَدْتَ فِي قَلْبِي هَوَاكْ", ajuz: "وَقُلْتَ لِي إِيَّاكَ تَبُوحْ" },
  { kind: "break" },
  { kind: "verse", sadr: "لَمَّا بَدَا مِنْكَ القَبُولْ", ajuz: "أَخْرَجْتَ مِنْ سِجْنِ الأَسَى" },
];

test("a verse is one row with the صدر first (right) and the عجز second (left); tashkeel as stored", async () => {
  const c = await mount(<NasheedLines lines={LINES} />);
  const rows = [...c.querySelectorAll(".nl-row")];
  expect(rows.map((r) => r.dataset.kind)).toEqual(["center", "verse", "break", "verse"]);
  const halves = [...rows[1].children];
  expect(halves.map((h) => h.className)).toEqual(["nl-sadr", "nl-ajuz"]);
  expect(halves[0].textContent).toBe("أَوْقَدْتَ فِي قَلْبِي هَوَاكْ");
  expect(halves[1].textContent).toBe("وَقُلْتَ لِي إِيَّاكَ تَبُوحْ");
  expect(rows[0].textContent).toBe("اللهُ اللهْ");
  expect(rows[2].textContent).toBe("***");
});

test("a verse keeps two equal columns at every width, so a long half wraps inside its own column", async () => {
  const c = await mount(<NasheedLines lines={LINES} />);
  const verse = c.querySelector('.nl-row[data-kind="verse"]');
  expect(verse.style.display).toBe("grid");
  expect(verse.style.gridTemplateColumns).toBe("minmax(0, 1fr) minmax(0, 1fr)");
  // No media query switches it to one column: the style is inline, not a class rule.
  expect(c.querySelector(".nasheed-lines").getAttribute("dir")).toBe("rtl");
});

test("the size is set on the container", async () => {
  const c = await mount(<NasheedLines lines={LINES} size={22} />);
  expect(c.querySelector(".nasheed-lines").style.fontSize).toBe("22px");
});

test("each half of a verse is centered in its own column, so the verse reads symmetric around the middle (owner, 2026-11-30)", async () => {
  const c = await mount(<NasheedLines lines={LINES} />);
  const [sadr, ajuz] = c.querySelectorAll('.nl-row[data-kind="verse"]')[0].children;
  expect(sadr.style.textAlign).toBe("center");
  expect(ajuz.style.textAlign).toBe("center");
});

// Owner, 2026-12-02: every half on one line; the whole nasheed shrinks just
// enough for its longest half, never below MIN_SIZE.
const sized = (lines, columnPx, charPx) => {
  // Fake layout: a cell is columnPx wide, its text charPx * size/25 per letter.
  const el = document.createElement("div");
  el.innerHTML = lines.map((t) => `<div class="nl-row" data-kind="verse"><span class="nl-sadr">${t}</span><span class="nl-ajuz">ب</span></div>`).join("");
  el.querySelectorAll("span").forEach((s) => {
    Object.defineProperty(s, "clientWidth", { get: () => columnPx });
    Object.defineProperty(s, "scrollWidth", { get: () => Math.max(columnPx, Math.ceil(s.textContent.length * charPx * (parseFloat(el.style.fontSize) / 25))) });
  });
  return el;
};

test("fitLines keeps 25 when every half fits", () => {
  const el = sized(["قصير"], 150, 10);
  expect(fitLines(el, 25)).toBe(25);
  expect(el.style.fontSize).toBe("25px");
  expect(el.querySelector(".nl-sadr").style.whiteSpace).toBe("nowrap");
});

test("fitLines shrinks the whole nasheed until the longest half fits on one line", () => {
  const el = sized(["قصير", "هذا شطر طويل جدا"], 150, 12); // 17 letters: 204px at 25
  const size = fitLines(el, 25);
  expect(size).toBeLessThan(25);
  expect(size).toBeGreaterThanOrEqual(MIN_SIZE);
  el.querySelectorAll("span").forEach((s) => expect(s.scrollWidth).toBeLessThanOrEqual(s.clientWidth));
  expect(el.style.fontSize).toBe(`${size}px`);
});

test("below MIN_SIZE a half wraps instead of shrinking further", () => {
  const el = sized(["ش".repeat(80)], 100, 12);
  expect(fitLines(el, 25)).toBe(MIN_SIZE);
  expect(el.querySelector(".nl-sadr").style.whiteSpace).toBe("");
});
