# «قوائم المناسبات» — saved, public occasion lists (design)

Approved by the owner on 2026-12-06.

## Intent

Today «بناء قائمة» builds a one-off list for a performance or a rehearsal: it
is gone when the screen is left, and its PDF has only an optional heading.
The owner wants the list kept, shown to everyone, and its PDF to look like a
booklet for the occasion: a cover page, a table of contents, and each nasheed
on its own page.

## Goals

- Rename the screen and its button from «بناء قائمة» to «قوائم المناسبات».
- Staff (anyone signed in to the nasheed site, as «بناء قائمة» is today)
  create a list with an occasion name (required), a date picked from a
  calendar, and nasheeds from the library in an order set by dragging; save
  it; come back to it later to edit it or delete it.
- Guests see «قوائم المناسبات» on the home page: every saved list, newest
  occasion date first. Opening one shows its nasheeds (each opens the read
  page) and lets them make, share or print the PDF. Guests cannot change
  anything.
- The PDF:
  1. Page 1, the cover, everything centred horizontally and vertically on
     the page: the logo; under it «فرقة تمهيد للإنشاد» (owner, 2026-12-07; was «مُنشدوا جمعية تمهيد»); under it the
     occasion name; under it the date.
  2. Page 2, «فهرس الأناشيد»: the titles in order, no numbers before them;
     each with the page it starts on (owner, 2026-12-07, after a sample of
     theirs): the title on the right, a dashed line, the page on the left,
     counted from the cover as 1. A long contents goes on to the next page.
     The pages themselves carry no numbers.
  3. From page 3, each nasheed starts on a page of its own, its title with
     no number (the «1.», «2.» of today is removed). A long nasheed continues
     on the next page, as it does today.
- File name: «أناشيد - <اسم المناسبة>.pdf».

## Non-goals

- A Word file (dropped by the owner).
- Any change to the listeners' own «قوائمي».

## Decisions

- Saved on the server, shared by all staff and shown to every guest.
- A list stores its occasion name, its date and the ids of its nasheeds in
  order, not copies of their text: a nasheed corrected in the library comes
  out corrected in the next PDF. A nasheed deleted since (in «سلة المحذوفات»
  or gone) is left out of the guest view and the PDF, and shown as «محذوفة»
  on the staff edit screen so it can be removed.
- No Word file, so no new dependency: the PDF stays built in the browser by
  `apps/nasheed/src/pdf.js` (html2canvas + jsPDF).

## Calls made by Claude (owner may correct)

- Every saved list is public at once; there is no hidden/published switch.
- The date is shown as dd/mm/yyyy (06/12/2026).
- Deleting a list removes it for good; it does not go to «سلة المحذوفات»,
  which is for nasheeds.
- Who may create, edit and delete lists: anyone signed in to the nasheed
  site, the same as who may use «بناء قائمة» today.

## Left to the builder

- The collection's schema and API shape, following the existing nasheed
  router (`server/Entities/Nasheed/Nasheed.route.js`): public reads with the
  public rate limit, writes behind the nasheed session, the same error
  envelope, rate limits and audit. (Built: all under `/occasions`, the reads
  open to guests; an edit or a delete acts only on the version shown.)
- Limits on the occasion name length and on the number of nasheeds a list
  holds.
- The screens' layout, reusing the current Build screen's picker and drag
  order.
