import { useLayoutEffect, useRef } from "react";

// One nasheed's lines (owner, 2026-11-27), the same on the phone and in the
// PDF: a verse is one row, the صدر in the right half and the عجز in the left,
// two equal columns at every width, each half centered in its column so the
// verse is symmetric around the middle (owner, 2026-11-30);
// a centered line is centered; a break is ***. Styles are inline so the PDF's
// off-screen copy looks the same without the site's stylesheet.
// Every half stays on one line (owner, 2026-12-02): the whole nasheed gets
// the largest size up to `size` at which its longest half fits its column,
// on a phone, a computer and in the PDF alike (fitLines). Only below
// MIN_SIZE does a half wrap, rather than become unreadable.
const VERSE = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", columnGap: "1.5em", alignItems: "start" };
const CENTER = { textAlign: "center" };
const BREAK = { textAlign: "center", letterSpacing: "0.3em", margin: "0.4em 0" };
const SADR = { textAlign: "center", overflowWrap: "anywhere" };
const AJUZ = { textAlign: "center", overflowWrap: "anywhere" };

export const MIN_SIZE = 12;

const CELLS = ".nl-sadr, .nl-ajuz, .nl-row[data-kind='center']";

// Fits one rendered .nasheed-lines box (see above) and returns the size used.
// Text width grows with the font size, so the size is scaled by how much the
// widest half overflows, then checked again.
export function fitLines(el, max, min = MIN_SIZE) {
  if (!el) return max;
  const cells = [...el.querySelectorAll(CELLS)];
  cells.forEach((c) => { c.style.whiteSpace = "nowrap"; });
  const shrink = () => cells.reduce((r, c) => (c.clientWidth > 0 && c.scrollWidth > c.clientWidth ? Math.min(r, c.clientWidth / c.scrollWidth) : r), 1);
  let size = max;
  el.style.fontSize = `${size}px`;
  for (let i = 0; i < 6; i += 1) {
    const ratio = shrink();
    if (ratio >= 1) break;
    const next = Math.max(min, Math.min(size - 0.5, Math.floor(size * ratio * 2) / 2));
    if (next >= size) break;
    size = next;
    el.style.fontSize = `${size}px`;
  }
  if (shrink() < 1) cells.forEach((c) => { c.style.whiteSpace = ""; });
  el.dataset.size = String(size);
  return size;
}

export default function NasheedLines({ lines = [], size = 20, font, fit = true }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!fit || !el) return undefined;
    const run = () => fitLines(el, size);
    run();
    let alive = true;
    // Again once the font has loaded and whenever the width changes (turning
    // the phone, resizing the window).
    const fonts = typeof document !== "undefined" ? document.fonts : null;
    fonts?.ready?.then(() => { if (alive) run(); });
    fonts?.addEventListener?.("loadingdone", run);
    let width = el.clientWidth;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; run(); } }) : null;
    ro?.observe(el);
    return () => { alive = false; fonts?.removeEventListener?.("loadingdone", run); ro?.disconnect(); };
  }, [lines, size, font, fit]);

  return (
    <div ref={ref} className="nasheed-lines" dir="rtl" style={{ fontSize: `${size}px`, lineHeight: 1.9, ...(font ? { fontFamily: font } : {}) }}>
      {lines.map((line, i) => {
        if (line.kind === "verse") {
          return (
            <div key={i} className="nl-row" data-kind="verse" style={VERSE}>
              <span className="nl-sadr" style={SADR}>{line.sadr}</span>
              <span className="nl-ajuz" style={AJUZ}>{line.ajuz}</span>
            </div>
          );
        }
        if (line.kind === "center") return <div key={i} className="nl-row" data-kind="center" style={CENTER}>{line.text}</div>;
        return <div key={i} className="nl-row" data-kind="break" style={BREAK} aria-hidden="true">***</div>;
      })}
    </div>
  );
}
