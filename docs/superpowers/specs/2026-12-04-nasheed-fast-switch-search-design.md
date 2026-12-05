# Moving fast between nasheeds, and a looser search — short design

Date: 2026-12-04. Status: approved by the owner in conversation ("כן") after a
mockup of the three screens.

## Intent

Readers jump from nasheed to nasheed during practice and look nasheeds up by a
half-remembered word. Opening one should be instant, the next one a tap or a
swipe away, the search reachable from every page, and a word typed without
«ال» or with one wrong letter should still find it.

## Approaches

| | How | Trade-off |
|---|---|---|
| A | Everything in the app, from the library already kept on the device — **chosen** | No server change; the kept library holds every nasheed's lines. |
| B | A server search endpoint with fuzzy matching | A round trip per key; no help offline. Rejected. |

## Design

- **Search** (`apps/nasheed/src/arabic.js`, one function for every screen):
  as before (no tashkeel, one alif, ى→ي, ة→ه, words in any order — changed 2026-12-05: two words or more match only that sentence as written), plus
  ؤ/ئ→ء, «ال» at the start of a word ignored, and a word of 4 letters or more
  may differ by one letter (insert, delete or change) from a word of the
  nasheed. Exact matches come first, then the loose ones, each A–Z. The
  server's copy of `normalizeArabic` gets the same ؤ/ئ→ء.
- **Instant open.** The reading page shows the nasheed at once from the library
  kept on the device, then the server's copy replaces it quietly; offline the
  kept copy stays.
- **«السابقة» / «التالية»** with «3 من 12», through the list the reader came
  from: the library's search results (kept for the tab in sessionStorage) or
  the header search's results; otherwise the whole library A–Z.
- **Swipe** on the reading page: a horizontal swipe of 60 px or more, clearly
  more sideways than down; finger left to right = next, like turning a page in
  an Arabic book; vertical scrolling unchanged.
- **🔍 in the header** on every page except the library (which has its own
  field) — builder's call: a panel under the header with a field and up to 30
  results; a result whose title does not match shows the line that does; a
  tap opens it; ✕ or Escape closes.
- **«سلة المحذوفات»** gets the same search over the titles.

## Not doing

Playlists' own order for next/previous; a server-side search.
