# «قوائم المناسبات» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the one-off «بناء قائمة» with saved occasion lists that every guest can see, each with a booklet PDF (cover, «فهرس الأناشيد», one nasheed per page, no numbers).

**Architecture:** A new `NasheedOccasions` collection and service (`server/services/occasionLists.js`) behind new routes on the existing nasheed router: public reads, writes behind the nasheed session. The app gets two screens (the public list/view and the staff editor, the latter grown from `Build.jsx`), and `pdf.js` learns the cover and contents pages.

**Tech Stack:** Express + the project's `api` data layer, `node:test`; React 18 (react-scripts/Jest), html2canvas + jsPDF already in the app.

**Spec:** `docs/superpowers/specs/2026-12-06-nasheed-occasion-lists-design.md`

## Global Constraints

- Screen and button name: «قوائم المناسبات». Cover text: «مُنشدوا جمعية تمهيد». Contents heading: «فهرس الأناشيد».
- Occasion name required; date picked from a calendar, stored `YYYY-MM-DD`, shown `dd/mm/yyyy`.
- A list stores nasheed ids in order, never copies of their text.
- No numbers on nasheed titles or in the contents; no page numbers.
- No Word file, no new npm dependency.
- Every saved list is public; deleting a list removes it for good (audit row, no bin).
- Writes: anyone signed in to the nasheed site (`requireNasheed`, no extra key), as «بناء قائمة» is today.
- Synthetic values only in tests and docs (the repo is public).

## Review Focus

- A nasheed in a list was deleted since → guests and the PDF skip it; the staff editor shows it as «محذوفة» with its remove button. (Task 1 get(), Task 4 editor test.)
- Two staff edit one list at once → the second save gets 409 «تغيّرت القائمة في هذه الأثناء. أعد التحميل.» (Task 1 update test.)
- A list whose nasheeds were all deleted → the PDF button is disabled and «لا أناشيد في هذه القائمة» shows. (Task 4 view test.)
- Many nasheeds (contents longer than one page) → contents continue on the next page, never a page taller than A4. (Task 3 layout test.)
- An occasion name with `/` or `:` → a valid file name via the existing `pdfFileName`. (Task 3 test.)

---

### Task 1: Occasion list service

**Files:**
- Modify: `server/Entities/Nasheed/Nasheed.model.js` — add `OccasionModelDef = modelFor("NasheedOccasions")`, export it.
- Create: `server/services/occasionLists.js`
- Test: `server/test/occasion-lists-service.test.js`

**Interfaces:**
- Produces: `createOccasionLists({ occasions, nasheeds, audit, now })` and `occasionLists()` (shared instance, lazy default deps like `nasheedLibrary`). Methods:
  - `list() → [{ _id, name, date, count, updatedAt }]`, newest `date` first, then newest `updatedAt`. `count` = live nasheeds only.
  - `get(id) → { _id, name, date, updatedAt, items: [{ _id, title, lines } | { _id, deleted: true }] }` in stored order (one read of all nasheeds, matched by id).
  - `create(body, req)`, `update(id, body, req)` (body `{ name, date, items: [id…], updatedAt }`), `remove(id, req) → {}`.
- `LIMITS = { name: 120, items: 200 }`. Errors as in `services/nasheeds.js` (`{ status, code, message }`): 400 `BAD_INPUT`, 404 `NOT_FOUND` «القائمة غير موجودة», 409 `STALE` «تغيّرت القائمة في هذه الأثناء. أعد التحميل.».
- Stored doc: `{ name, date, items, createdBy, updatedBy, createdAt, updatedAt }`; audit `module: "nasheeds", targetType: "occasion"`, actions `create`/`update`/`delete`.

- [ ] **Step 1: Write the failing tests** (in-memory fakes for `occasions` and `nasheeds` models, as `nasheeds-service.test.js` does):
  - `create` trims the name; empty name → 400 «اسم المناسبة مطلوب (حتى 120 حرفًا)»; name of 121 chars → 400.
  - `date` must match `^\d{4}-\d{2}-\d{2}$` and be a real day (`2026-02-30` → 400 «اختر تاريخًا صحيحًا»).
  - `items` must be an array of 24-hex ids, 1–200 of them (0 → 400 «أضف أنشودة واحدة على الأقل»); the same id twice is kept twice.
  - `get` returns a deleted nasheed as `{ _id, deleted: true }` in its place; `list().count` counts only live ones.
  - `list` order: date `2026-12-20` before `2026-12-06`.
  - `update` with an old `updatedAt` → 409 STALE; with the current one → saved and audited with `before`/`after`.
  - `remove` deletes and writes one audit row; unknown id → 404.
- [ ] **Step 2: Run** `cd server && node --test test/occasion-lists-service.test.js` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `server/services/occasionLists.js`, reusing the patterns of `services/nasheeds.js` (`rows`, `fail`, `who`, `nextStamp` for `updatedAt`, `updateExisting` filtered by `{ _id, updatedAt }`).
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** (owner's rule: propose the message, do not commit yourself).

### Task 2: Routes

**Files:**
- Modify: `server/Entities/Nasheed/Nasheed.route.js` — new dep `occasions` (default `() => require("../../services/occasionLists").occasionLists()`).
- Modify: `server/test/route-guards.test.js` — `GET /occasions`, `GET /occasions/:id` in the public list; `POST /occasions`, `PUT /occasions/:id`, `DELETE /occasions/:id` in `ANY_ACTOR_ROUTES` with the comment «occasion lists: anyone signed in to the nasheed site (owner, 2026-12-06)».
- Test: `server/test/nasheed-route.test.js`

**Interfaces:**
- Consumes: Task 1 methods.
- Produces (all under `/api/nasheed`, `handle()` envelope):
  - `GET /occasions` (limitPublic) → `{ occasions }`
  - `GET /occasions/:id` (limitPublic) → `{ occasion }`
  - `POST /occasions` (requireNasheed) → `{ occasion }`
  - `PUT /occasions/:id` (requireNasheed) → `{ occasion }`
  - `DELETE /occasions/:id` (requireNasheed) → `{}`
- Declared before `PUT /:id` and `DELETE /:id`.

- [ ] **Step 1: Write the failing tests:** a guest gets 200 from both GETs; a guest gets 401 from POST/PUT/DELETE; a signed-in user with only `nasheeds.create` can POST (any key suffices); a service 409 comes back as 409 with its code.
- [ ] **Step 2: Run** `cd server && node --test test/nasheed-route.test.js test/route-guards.test.js` — expect FAIL.
- [ ] **Step 3: Add the routes.**
- [ ] **Step 4: Run** the same — expect PASS.
- [ ] **Step 5: Commit** (propose message).

### Task 3: The booklet PDF

**Files:**
- Modify: `apps/nasheed/src/pdf.js`
- Test: `apps/nasheed/src/pdf.test.js`

**Interfaces:**
- Produces: `buildNasheedPdf({ occasion: { name, date }, nasheeds, font }) → Blob` (replaces the `heading` parameter); `formatDate("2026-12-06") → "06/12/2026"`; `pdfFileName(name)` unchanged; `layoutPages(heights, pageHeight, groups)` now starts a new page at **every** group change (the heading exception for `-1` goes).
- Blocks: cover `data-block="-2"`, one block exactly `pageHeight` tall, flex column centred both ways: the logo (`import logo from "./logo.png"`, about 220px wide), «مُنشدوا جمعية تمهيد», the name, the date. Contents `data-block="-1"`: h2 «فهرس الأناشيد», then each title as a `div.nl-row` (so `splitBlock` continues it on further pages). Then each nasheed as today without the number span.
- Remove `HEADING_MAX`; the name limit is the server's 120.

- [ ] **Step 1: Write the failing tests:** `layoutPages([100, 100, 100], 1000, [-2, -1, 0])` → `[[0], [1], [2]]`; `formatDate("2026-12-06") === "06/12/2026"`; `pdfFileName("حفل/الختام")` → `"أناشيد - حفل - الختام.pdf"`; rendering the blocks (as the existing tests do) has «مُنشدوا جمعية تمهيد», the name, `06/12/2026`, «فهرس الأناشيد», and no `1.` before any title.
- [ ] **Step 2: Run** `cd apps/nasheed && npm test -- pdf` — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** (propose message).

### Task 4: Screens and routing

**Files:**
- Modify: `apps/nasheed/src/api.js` — `listOccasions()`, `getOccasion(id)`, `createOccasion(body)`, `updateOccasion(id, body)`, `deleteOccasion(id)`.
- Create: `apps/nasheed/src/screens/Occasions.jsx` — `Occasions()` the list, `Occasion({ id })` one list.
- Rename: `apps/nasheed/src/screens/Build.jsx` → `OccasionEdit.jsx` (`OccasionEdit({ id })`, no id = new); `Build.test.js` → `OccasionEdit.test.js`.
- Modify: `apps/nasheed/src/App.jsx`, `apps/nasheed/src/screens/Library.jsx`, `apps/nasheed/src/App.test.js`.
- Test: `apps/nasheed/src/screens/Occasions.test.js`

**Interfaces:**
- Consumes: Task 2 endpoints; Task 3 `buildNasheedPdf`, `formatDate`, `pdfFileName`, `sharePdf`, `printPdf`.
- Routes: `/occasions` (anyone), `/occasions/:id` (anyone), `/occasions/new` and `/occasions/:id/edit` (`<StaffOnly>`). `/build` redirects to `/occasions/new` for an old bookmark.
- Library: «قوائم المناسبات» link for everyone (in the page head, outside the `user &&` block); the «بناء قائمة» button goes.
- `Occasions`: rows of name and `dd/mm/yyyy`, newest first; staff also see «قائمة جديدة».
- `Occasion`: name, date, the live nasheeds as links to `/n/:id` (it calls `saveBrowse` with their ids so «السابقة»/«التالية» move through the list), «إنشاء PDF» then «مشاركة»/«طباعة» as in Build today; staff also see «تعديل» and «حذف» (asks `window.confirm("حذف القائمة «…»؟ لا يمكن التراجع.")`).
- `OccasionEdit`: today's picker and drag order, plus `اسم المناسبة` (required, `maxLength` 120) and `<input type="date">` (required, default today); «حفظ» sends `updatedAt` when editing and goes to `/occasions/:id`; deleted items show «محذوفة» with their remove button; save disabled until name, date and one live nasheed.

- [ ] **Step 1: Write the failing tests:** a guest sees «قوائم المناسبات» in the library and the list rows with `06/12/2026`; a guest's view of a list has no «تعديل»; a list with every item deleted shows «لا أناشيد في هذه القائمة» and a disabled «إنشاء PDF»; the editor marks a deleted item «محذوفة»; save is disabled with an empty name; a 409 on save shows its message; `App.test.js` expectations for «بناء قائمة» become «قوائم المناسبات».
- [ ] **Step 2: Run** `cd apps/nasheed && npm test` — expect the new tests to FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd apps/nasheed && npm test` and `npm run build` — expect PASS and a clean build.
- [ ] **Step 5: Check in the browser** (dev server): build a list, save, open it as a guest, make the PDF; check the cover is centred and each nasheed starts a page.
- [ ] **Step 6: Commit** (propose message).

### Task 5: Records and review

- [ ] Update the comments that describe «بناء قائمة» (`App.jsx` header, `Library.jsx`) and the line in `docs/superpowers/specs/2026-12-03-nasheed-audio-design.md` that calls the PDF list unsaved, pointing to this spec.
- [ ] Add the entry and the Codex review request to `docs/AI_REVIEW_LOG.md` with the changed files (owner triggers the review).
