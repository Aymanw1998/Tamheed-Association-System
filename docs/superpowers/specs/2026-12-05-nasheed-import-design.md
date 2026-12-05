# Creating nasheeds from a Word or PDF file — design

Status: awaiting the owner's approval (2026-12-05).

## Why

The owner keeps nasheeds in Word files and PDFs (made from Word or on an
iPhone), many in one file. Typing each one into the site again is slow. The
site should read such a file, show every nasheed it found, and create only
the ones the owner approves.

## Goals

- Upload one `.docx` or `.pdf` holding several nasheeds.
- See every nasheed found, before anything is created: title, line count,
  all its lines as the site will show them; fix a title or a line; tick
  which to create.
- One button creates the ticked ones.

## Non-goals

- Scanned PDFs / photos (no OCR). The owner's files are typed.
- Recordings: imported nasheeds have none.
- Old `.doc` (Word 97) files.

## Anti-goals

- Nothing is created without the owner seeing it first.
- A nasheed that already exists (same title, as the search folds letters)
  is never created twice by accident: it comes unticked and marked.

## What the samples show (three files sent by the owner, kept out of the repo)

- **Word:** a title is a "Heading 2" paragraph; a verse is صدر, tab(s), عجز;
  `***` is a break; a centered paragraph is a centered line. A cover page and
  a table of contents come first and are skipped.
- **PDF made from Word:** titles in a larger font; verse halves in two
  columns; centered lines. Text comes out with «لا» and «الله» reversed
  («ال تبالي», «هللا») and the hamza of لأ/لإ lost («االخوان»); sometimes a
  word split in two or tashkeel apart from its letter.
- **PDF made on an iPhone:** titles start with «##»; صدر ends with «،» and
  عجز with «.», the two halves on one line or on two; labels «منشد:» and
  «جميع:»; the same letter problems.

## Owner's decisions

- The review screen comes before any creation, with a choice per nasheed.
- Files are the owner's own, Word or PDF.
- «منشد:», «جميع:» and repeat marks like «(2)» are kept as lines of the
  nasheed (a label alone on its line becomes a centered line).

## Approaches

1. **Read the file in the browser (chosen).** The file never leaves the
   device; only the approved nasheeds go to the server, through the existing
   «add a nasheed» call (`POST /api/nasheed`, `nasheeds.create`), one by
   one, each checked by the server's usual rules. No new server code.
2. Upload the file and read it on the server: the server would hold files
   it does not need and gain a new upload path; nothing gained.
3. Ask an AI model to split the text: costs per file, may change words; the
   rules below are enough for these layouts.

## The design

- A link «استيراد من ملف» on the library page, for `nasheeds.create`.
  Page `/import`.
- **Reading** (`src/import/`), loaded only on that page:
  - Word: unzip `word/document.xml` (small zip library), walk the
    paragraphs: heading style → new nasheed; tab-separated → verse; `***` →
    break; centered → centered line; other text → centered line. Skip
    everything before the first heading (cover, table of contents).
  - PDF: `pdfjs-dist` text with positions, grouped into lines by height on
    the page. A title is a line in a font clearly larger than the body, or a
    line starting «##» (removed). Two text blocks with a wide gap → verse;
    a line ending «،» followed by one ending «.» → one verse; a centered
    line → centered line; `***` → break. Page numbers and the table of
    contents are skipped.
  - PDF letter fixes: «هللا» → «الله»; a lone «ال» → «لا»; «ال» inside a
    word → «لا»; split words joined when the pieces touch. Words where a
    hamza may be missing («اال…», «األ…») are marked for checking.
- **Review screen:** the list as shown to the owner (ticked by default,
  except existing titles and nasheeds without a title, which must get one).
  Each opens to its lines with the edit screen's row look; title and lines
  can be edited; marked words are highlighted. Over 300 lines or a too-long
  line is shown as an error on that nasheed and it cannot be ticked until
  fixed.
- **Create:** «إنشاء N أناشيد» sends them one after another, shows each
  result (created / refused with the server's message), and keeps the
  refused ones on the screen to fix. A summary at the end with links.

## Left to the builder

- Exact thresholds for "larger font", "wide gap" and "centered".
- How marked words look.
- Which small zip library.
