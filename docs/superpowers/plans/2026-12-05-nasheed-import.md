# Creating nasheeds from a Word or PDF file — plan

**Spec:** `docs/superpowers/specs/2026-12-05-nasheed-import-design.md`
**Execution:** inline, in the owner's session.

## Finding that changes the spec's "PDF letter fixes"

`pdfjs` `getTextContent` reverses a lam-alef ligature («ال تبالي») and
«الله», and a reversed «لا» cannot be told from a real «ال» («قال»). The
operator list gives each run's glyphs in drawing order with the PDF's own
unicode per glyph («لا» is one glyph): reversing glyphs, not characters,
gives «لا تترددوا», «الاخوان». So the PDF is read from the operator list;
no guessing rules. Only the hamza that the file itself maps away (لإ → «لا»)
stays lost: words starting «الا» are marked for checking.

## Tasks (all in `apps/nasheed/src`)

1. `import/pdfText.js` — `visualToLogical(glyphs)` (reverse glyphs, keep
   digit/latin runs, mirror brackets) and `runsFromOps(fnArray, argsArray,
   OPS)` → `[{ x, y, w, size, text }]` (CTM, text matrix, font size, spacing,
   TJ adjustments). Tests with synthetic operator lists.
2. `import/layout.js` — `linesFromRuns(runs)` (group by height, join by
   gap, mark-only runs glued) and `nasheedsFromPdfLines(lines)`: body size =
   most common; title = ≥1.25× body or «##»; leader-dot and digit-only lines
   skipped; a wide middle gap → verse; «،» line then «.» line → verse; `***`
   → break; nasheeds without lines dropped; «الا…» words marked.
   `nasheedsFromParagraphs(paragraphs)` for Word. Tests.
3. `import/docx.js` — `paragraphsFromXml(documentXml, stylesXml)` (DOMParser;
   heading = style named "heading N" or "Title"; TOC styles skipped; tabs kept;
   `w:br` splits) and `readDocx(buffer)` with `fflate`. Tests.
4. `import/read.js` — `readFile(file)` picks Word or PDF; PDF via lazy
   `pdfjs-dist` (chunk "pdfjs", worker run on the page, kept out of the
   service worker's precache).
5. `screens/Import.jsx` at `/import` (`nasheeds.create`), link on the
   library: pick a file, the list with ticks, existing titles unticked and
   marked, no-title needs a name, each opens to editable lines, marked words
   highlighted, limits checked (title 120, line 200, 300 lines), «إنشاء N
   أناشيد» one by one through `api.createNasheed`, results per nasheed,
   refused ones stay. Tests.
6. Check against the three sample files (scratch script), build, browser at
   375 px, review log.
