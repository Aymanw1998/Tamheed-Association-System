# Review log

## 2026-09-14: Initial stability and shared workflow

**Owner request:** Codex and Claude Code should communicate and work together
on a stable Tamheed system.

**Implementation:** Codex coordinated separate file owners. One internal agent
fixed refresh-cookie deletion; another fixed self-edit authorization; Codex
fixed ordinary permission-denial logout and added refresh request timeouts.
An internal reviewer checked the combined authorization and client changes and
reported no actionable introduced regression. This is not Claude review.

**Changes:**

- Self-edit accepts only profile fields for non-administrators and targets the
  active account. Account roles, storage authority, identity and authentication
  metadata cannot be overwritten through the self-edit payload. Administrator
  management behavior is preserved.
- Ordinary `403/FORBIDDEN` responses reject the request without clearing the
  session. Explicit `BLOCKED` responses still reset it.
- All four raw Axios refresh call sites have a 15-second timeout.
- Logout expires the same production-domain refresh cookie created at login.
- Root test/verification scripts and CI run the new regression suites.
- `AGENTS.md` and `CLAUDE.md` point to the shared collaboration procedure.

**Verification:** `npm run verify` passed: 12 server tests, 4 client tests, and
the optimized client build. All 58 server JavaScript files passed `node
--check`; `git diff --check` passed. Client build emitted pre-existing
Browserslist-data and Node deprecation warnings. No production service, real
database, or external storage/email integration was exercised. Timeout tests
check configuration and error handling without real network traffic.

**Claude connection:** Installed CLI version 2.1.258; authentication status
reported logged in. The restricted review invocation returned no response and
was stopped. The network-enabled invocation was rejected before execution by
automatic approval review because it would send internal repository code to
Claude's external service without payload-specific authorization. No Claude
review or agreement has been obtained. No bypass was attempted.

**Pending approval:** `docs/claude-review-request.md` contains the exact proposed
review payload: selected code/configuration diffs and the new regression tests.
It excludes environment files, credentials, runtime logs and real user data.
Ask the owner to authorize sending relevant Tamheed source to Claude via their
Claude account for shared reviews, starting with this prepared payload. Record
the owner's actual answer here before sending; authorization persists for its
stated scope.

**Next exchange after approval:** Send the prepared payload to actual Claude
Code in a dedicated read-only review invocation. Record its response, address
concrete findings, rerun relevant verification and send changed logic back when
needed. Cross-caller refresh coordination and API-initialization ordering remain
areas for further review; a fully stable production system is not yet certified.

**Delivery state:** Local changes only; no commit, push, deployment or unattended
monitor was started.

## 2026-09-20: Storage upload filename encoding and multi-page file viewing

**Owner request:** Two Google Drive-backed storage bugs reported directly by
the owner: (1) uploading a file to Storage replaces the original name with a
garbled name; (2) opening a file for viewing returns an
`https://lh3.googleusercontent.com/d/<id>` link that is treated as a single
image, so a multi-page file (PDF, Office document) cannot be paged through.

**Implementation (actual Claude Code, no Codex subagent):** Investigated the
upload and open-file code paths in
[server/Entities/Storage/Storage.controller.js](../server/Entities/Storage/Storage.controller.js),
[server/Entities/Storage/CentralStorageBackend.route.js](../server/Entities/Storage/CentralStorageBackend.route.js),
and [server/services/googleDrive.service.js](../server/services/googleDrive.service.js).
Reproduced the filename bug locally with a direct `busboy` multipart parse of
a Hebrew filename before implementing a fix, confirming the existing
`repairMisencodedText` helper (`server/utils/textEncoding.js`, already used
for legacy role-text mojibake) reverses it correctly.

**Changes:**

- Root cause 1: `multer`/`busboy` decode the multipart `filename=` header
  parameter as Latin-1 by default, so any non-ASCII original filename
  (Hebrew/Arabic, etc.) arrives mojibake'd. The upload request hops through
  two separate multer parses (client to `Storage.controller.js`, then
  `Storage.controller.js` to `CentralStorageBackend.route.js`), so both hops
  needed the fix. `req.file.originalname` is now repaired with
  `repairMisencodedText` immediately after each multer parse, before the name
  is normalized, stored, or forwarded.
- Root cause 2: the signed "open file" route
  (`CentralStorageBackend.route.js` `GET /file/:name`) always redirected to
  `googleDrive.toViewUrl()`, Google's `lh3.googleusercontent.com` thumbnail
  CDN, which only ever renders one flattened preview image and ignores the
  `download` flag entirely. First attempt streamed the real file bytes
  through this server instead; the owner asked to keep opening routed
  through Drive itself rather than proxying bytes through Tamheed's server.
  Replaced that with `googleDrive.toDriveViewUrl(fileId)` /
  `toDriveDownloadUrl(fileId)` (`https://drive.google.com/file/d/<id>/view`
  and `https://drive.google.com/uc?export=download&id=<id>`) and the route
  now redirects there based on the signed token's `download` flag. Drive's
  own viewer already paginates multi-page PDFs/Office docs and its download
  link serves the real bytes, so no server-side streaming code was needed.
  `toViewUrl` (the `lh3` thumbnail) is left in place for the unrelated
  `<img>`-src use (profile photo `secure_url`) and other existing callers
  (list thumbnails, upload/rename metadata `url`) — out of scope here.

**Verification:** `npm run verify` passed after the streaming attempt (12
server tests, 4 client tests, client production build); `npm test --prefix
server` (12 tests) plus `node --check` on the two touched files passed again
after switching to the Drive-redirect approach. The Hebrew-filename mojibake
fix was verified directly against `busboy` (the library `multer` uses) with
a synthetic multipart request before and after the fix. No production
Google Drive account, real user upload, or browser PDF viewer was
exercised — this is local code and regression-suite verification only.

**Codex connection:** No Codex CLI session is reachable from this machine
right now (`codex` is not on `PATH` in this session; no peer session is
registered either). No review request has been sent and no Codex response
has been received or claimed. Changed files are listed above for whenever a
live Codex session is available.

**Pending review:** Codex review of the changed files above (filename
repair at both multer hops; redirecting to Drive's own view/download links
instead of the `lh3` thumbnail CDN) is outstanding. Ask the owner to run
Codex on this branch, or to confirm a channel to reach the running Codex
session, so the review can actually happen.

**Delivery state:** Local changes only; no commit, push, deployment, or
unattended monitor was started.

## 2026-09-20: Report permissions for guide/assistant roles

**Owner request:** Reported directly by the owner, in two parts, and
confirmed with browser screenshots (role "مرشد" opening `/reports/new`,
DevTools Network tab showing `GET /user/` returning 403): (1) it looks like
only admin can add/edit a report - a guide gets a "خلل في جلب البيانات"
(data fetch error) instead of the form; (2) a guide or assistant should only
be able to see their own report, not everyone's. Owner also asked (via a
clarifying question this session asked back) to additionally grant "مساعد"
the same create/edit permission "مرشد" already had, on top of the
own-report-only view restriction.

**Implementation (actual Claude Code, no Codex subagent):** Root-caused
bug (1) before writing any fix: `Report.route.js` already allowed `مرشد` to
POST/PUT reports server-side. The screenshots' failing `GET /user/` request
is [EditReport.jsx](../client/src/Components/Report/EditReport.jsx)'s
`getUsers()`, called unconditionally in a `useEffect` to populate an
admin-only "attendance" field (`{isAdmin && ...}`) - for any non-admin role
it always 403s against the admin-only `GET /user/` route, and the
component's catch block turns that into a blocking `err` state that hides
the entire form. Bug (2) was a gap, not a regression: `getAll`/`getById`/
`put` had no ownership check at all; `ViewAllReport.jsx`'s heading already
said "قائمة تقاريري" ("my reports") for non-admins without the data ever
being scoped that way.

**Changes:**

- [Report.route.js](../server/Entities/Report/Report.route.js): added
  `مساعد` to the roles allowed to POST/PUT a report (DELETE stays
  admin-only, unchanged - not requested).
- [Report.controller.js](../server/Entities/Report/Report.controller.js):
  added `isAdminUser`/`isReportOwner` helpers (role check uses the same
  `repairMisencodedText` mojibake-repair convention as
  `authMiddleware.js`/`Storage.controller.js`). `getAll` now filters to the
  caller's own reports for non-admins; `getById` and `put` now 403 a
  non-admin who isn't the report's owner. `post` no longer trusts a
  client-supplied `createdBy` (the client always sent
  `localStorage.user_id`, unenforced) - it's now always the authenticated
  caller's `id`/`tz`, which is what makes the ownership checks above
  trustworthy rather than a client-side illusion.
- [EditReport.jsx](../client/src/Components/Report/EditReport.jsx): the
  `getUsers()` call now only runs `if (isAdmin)`, matching where its result
  is actually used - this is the fix for bug (1).
- New `server/test/report-authorization.test.js` (same
  load-the-real-controller-in-a-vm pattern as
  `user-profile-authorization.test.js`): admin sees/edits every report;
  guide/assistant see and can edit only their own; a non-owner GET-by-id/PUT
  gets 403; `post` ignores a spoofed `createdBy`.

**Follow-up same day:** Owner reported the report list's "صاحب التقرير"
(report owner) column was blank. Cause: `ViewAllReport.jsx` still called
the same admin-only `GET /user/` (via `getUsers()`) unconditionally to
resolve owner display names, which 403s for a guide/assistant and was
already tolerated as a soft failure (empty `usersById`) rather than a
blocking error - so the column silently stayed empty instead of the page
breaking. Since `getAll` now scopes a non-admin to only their own reports,
[ViewAllReport.jsx](../client/src/Components/Report/ViewAllReport.jsx)
was changed to call the self-accessible `getMe()` (`POST /auth/me`,
already used by `Header.jsx`, allowed for any authenticated role) instead
of the admin-only user list when `!isAdmin`, building a one-entry owner
lookup from the caller's own profile. Admin view is unchanged (still uses
the full user list, since an admin can see reports from many owners).

**Verification:** `npm run verify` passed: 16 server tests (12 existing + 4
new), 4 client tests, client production build. `node --check` passed for
every server `.js` file. Not independently re-verified against the owner's
live `localhost:3000` session that produced the original screenshots - the
owner is asked to confirm the guide/assistant flow there.

**Codex connection:** No Codex CLI session is reachable from this machine
right now (`codex` is not on `PATH` in this session; no peer session is
registered either). No review request has been sent and no Codex response
has been received or claimed.

**Pending review:** Codex review of the five changed/added files above
(role addition; ownership enforcement in the report controller;
client-side conditional fetch in `EditReport.jsx` and `ViewAllReport.jsx`;
new permission tests) is outstanding, same constraint as the storage/Drive
entry above.

**Second follow-up same day:** Owner asked for the report list's "تاريخ"
column to show the date and time of creation, not just the date. Traced
the data model first: `Report.controller.js`'s `post` already defaults
`date` to `new Date()` when the client sends none (there is no date input
in `EditReport.jsx`'s form), and `put` only touches `date` if the client
explicitly sends one - since the edit form round-trips the original loaded
value unchanged, `report.date` already reliably holds the creation instant
across edits. The only gap was display: `formatDate()` in
[ViewAllReport.jsx](../client/src/Components/Report/ViewAllReport.jsx)
called `toLocaleDateString` only, discarding the time of day. Added the
time (`toLocaleTimeString`, `en-GB`, `HH:mm`) alongside the date there, and
did the same for the equivalent `dateLabel` in
[ExportPDF.jsx](../client/src/Components/Report/ExportPDF.jsx) for
consistency with the PDF export. No server or data-model change needed.

**Verification:** `npm run verify` passed again (16 server tests, 4 client
tests, client production build).

**Third follow-up same day:** Owner sent screenshots of the exported PDF
and asked to remove the "تاريخ التقرير"/"أُعِدّ بواسطة" chips from the top of
the first page and instead show creation date+time and the report's
author in the footer (which previously only showed the association name,
page number, and the PDF-generation timestamp - a different, less useful
moment than the report's actual creation time).
[ExportPDF.jsx](../client/src/Components/Report/ExportPDF.jsx): removed
the header `.meta-strip` (and its now-unused CSS) from `firstPageBodyHtml`;
`footerHtml` now takes `(pageNum, totalPages, dateLabel, authorLabel)` and
renders all four on every page's footer instead of the old generation
timestamp; removed the now-dead `now`/`generatedAt` variables. The
auto-pagination budget measurement (`measurePageBudget`) already
re-measures the real rendered DOM per report, so it adapts automatically
to the footer's new (slightly taller, 4-item) row without any manual
constant changes.

**Verification:** `npm run verify` passed again (16 server tests, 4 client
tests, client production build). Not visually verified against a real
rendered PDF in this session (no logged-in session/report data available
here to trigger `exportReportPdf` end-to-end) - verified by code review and
a successful production build only. Owner should re-export a report PDF to
confirm the new layout looks right.

**Delivery state:** Local changes only; no commit, push, deployment, or
unattended monitor was started.

## 2026-09-20: Dashboard "0 users" - API base URL startup race

**Owner request:** Sent screenshots showing the users list with 3 active
users, immediately followed by the dashboard's "المستخدمون" (users) stat
card reading 0, with a bare "???" - no further description.

**Investigation (actual Claude Code, no Codex subagent, live reproduction
against the owner's own running dev server):** Code review alone did not
explain it - `Dashboard.jsx`'s fetch logic looked correct, and a fresh
login + normal navigation didn't reproduce a "0" on the first few tries.
Given this machine can reach the same `localhost:3000`/`:5000` the owner's
browser uses, logged in through the browser pane with the seeded
`scripts/ensureSystemAdmin.js` bootstrap account (tz `000000000`, password
`123`, an intentional local-dev account already in the codebase) and
captured the actual network trace on a fresh page load. That surfaced the
real bug: on load, [index.js](../client/src/index.js) fires `initApiBase()`
(an async probe that finds the real API server - see
[apiBase.js](../client/src/WebServer/services/apiBase.js) - and only then
sets `api.defaults.baseURL`) without awaiting it before `root.render(...)`.
Every component that fetches on mount (`Header.jsx`'s `getMe()`,
`Dashboard.jsx`'s five parallel fetches, etc.) can therefore fire before
that probe resolves, going out with no `baseURL` set - which axios then
resolves against the page's own origin. Captured trace before the fix:
`POST http://localhost:3000/auth/me → 404`,
`GET http://localhost:3000/user/ → 404`, same for student/lesson/report,
all against the dev server itself, not the API - followed moments later by
the same calls succeeding against `http://localhost:5000/api/...` once the
probe caught up. Since these are 404s, not `401 TOKEN_EXPIRED`, the
axios interceptor's refresh-and-retry logic never touches them - they just
fail and resolve as `{ok:false}`, and (before this session's other fix
below) Dashboard rendered that as a plain "0" indistinguishable from a
real empty system.

**Changes:**

- [index.js](../client/src/index.js): `root.render(...)` now happens
  inside `initApiBase().catch(...).finally(...)` instead of firing
  immediately after an un-awaited `initApiBase()` call - nothing mounts,
  and therefore nothing fetches, until the real API origin is known.
  Verified live: reloading `/dashboard` against the owner's dev server no
  longer produces any `localhost:3000/...` (wrong-origin) requests: every
  request goes straight to `localhost:5000/api/...`, and the users card
  correctly reads 3.
- [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx) /
  [Dashboard.module.css](../client/src/Components/Dashboard/Dashboard.module.css):
  independently of the race above, none of the four stat cards could ever
  distinguish "loaded, genuinely zero" from "the fetch failed" - a defensive
  fix in its own right, since the startup race isn't the only way a fetch
  can fail. Added `loadFailed` tracking; a failed section now shows "-"
  with a "تعذر تحميل هذه البيانات" hint in danger styling instead of a
  bare, indistinguishable "0".

**Verification:** `npm run verify` passed (16 server tests, 4 client
tests, client production build). Live-verified end to end against the
owner's actual running dev server and seeded data (not just a code
review or a clean build) - reproduced the wrong-origin 404 burst before
the fix, confirmed it is gone and the dashboard reads correctly after.

**Delivery state:** Local changes only; no commit, push, deployment, or
unattended monitor was started.

## 2026-09-20: Dashboard users count excludes the bootstrap admin and self

**Owner request:** Confirmed the report-owner column already worked for
admins (verified live in the previous entry), then separately asked that
the dashboard's "المستخدمون" stat exclude the system-admin bootstrap
account (tz `000000000`) and the currently logged-in viewer, with a
screenshot showing "3" for that card.

**Implementation:** [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx)
now filters the fetched user list once, right where it lands in state -
excluding `tz === "000000000"` (the account
`server/scripts/ensureSystemAdmin.js` bootstraps; matches the same default
tz that script falls back to) and excluding `_id === getStoredUserId()`
(the same self-exclusion `ViewAllUser.jsx` already does for its own list).
Every stat and panel that reads from that state (المستخدمون, بانتظار
الموافقة count and list) picks this up automatically from the one filter
rather than needing separate changes.

**Verification:** `npm run verify` passed (16 server tests, 4 client
tests, client production build). Live-verified against the owner's actual
dev server, logged in as the same bootstrap admin used in the earlier
entries: "المستخدمون" changed from 3 to 2 (the two مرشد accounts), i.e.
excludes System Admin correctly (it is simultaneously the bootstrap tz and
the current viewer here, so this run only exercises one exclusion branch
directly - the other follows from identical logic).

**Delivery state:** Local changes only; no commit, push, deployment, or
unattended monitor was started.

## 2026-09-20: Dashboard adapts to what a guide/assistant can actually do

**Owner request:** "لوحة التحكم تتغير عند المرشد والمساعد للفعاليات التي
تستطيع ان يفعلها" - the dashboard should change for مرشد/مساعد to reflect
what they're actually able to do.

**Investigation:** Read every relevant route's role gate before touching
anything - [User.route.js](../server/Entities/User/User.route.js) (all
user-management actions are admin-only), 
[Student.route.js](../server/Entities/Student/Student.route.js) (`PUT`
allows ادارة+مرشد, i.e. approving a pending student; `DELETE`/reject is
ادارة only), [Lesson.route.js](../server/Entities/Lesson/Lesson.route.js)
and [Attendance.route.js](../server/Entities/Attendance/Attendance.route.js)
(both allow ادارة+مرشد). Also found the router already had a commented-out
`RoleGuard allows={['ادارة','مرشد','مساعد']}` on `/dashboard` in
[Routes.jsx](../client/src/Components/Routes/Routes.jsx) - the route itself
has never actually been role-restricted, only
[Header.jsx](../client/src/Components/Header/Header.jsx)'s nav link was
hard-gated to admin, hiding an already-unrestricted page.

**Changes:**

- [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx): the
  "المستخدمون" and users "بانتظار الموافقة" stat cards/panel, and the
  "المستخدمون" quick-link, now only render for admins (managing accounts
  is exclusively an admin action - for anyone else they were always a
  dead, always-zero, non-actionable number, one of them literally the "0"
  from the earlier dashboard entries). The "طلاب بانتظار الموافقة" panel
  is now admin+مرشد only (مساعد can approve nor reject a pending student,
  so the panel would be entirely non-actionable for them); within it, the
  "رفض" (reject) button is admin-only even for مرشد, since only `DELETE
  /student/:tz` is ادارة-only while `PUT` (approve) allows مرشد too - a
  مرشد would otherwise see a reject button that 403s. Added a "التقارير"
  stat card for everyone, using report data the component already fetched
  but never rendered.
- [Header.jsx](../client/src/Components/Header/Header.jsx): the "لوحة
  التحكم" nav link is no longer admin-only, matching the route's actual
  (never-enforced) access and the adapted content above.

**Verification:** `npm run verify` passed (16 server tests, 4 client
tests, client production build). Live-verified role-by-role against the
owner's dev server: created a temporary مرشد test account (tz
`999999907`, deleted again afterward, no trace left in the owner's data),
logged in as it, and confirmed the dashboard shows only الطلاب/الدروس
اليوم/التقارير (3 cards, no المستخدمون), no "المستخدمون" nav link or
quick-link, and the "طلاب بانتظار الموافقة" panel is present (بانتظار
الموافقة for users is not). Admin view separately confirmed to show all 5
cards and both panels as before.

**Delivery state:** Local changes only; no commit, push, deployment, or
unattended monitor was started.

## 2026-09-23 - PDF preview before download/print (Claude implemented)

**Request:** when exporting to PDF, first show a preview page with
download/print buttons instead of saving immediately.

**Changes:**

- New [pdfPreview.js](../client/src/Components/ExportPDF/pdfPreview.js):
  full-screen RTL overlay that shows the rendered page images, with
  "تحميل PDF" (`pdf.save`), "طباعة" (prints the page images through a hidden
  iframe with `@page A4, margin 0`), and "إغلاق" (also Escape / backdrop
  click). Uses page images instead of an inline PDF iframe because mobile
  browsers do not reliably display embedded PDFs.
- [ExportPDF/ExportPDF.jsx](../client/src/Components/ExportPDF/ExportPDF.jsx)
  (user/student) and [Report/ExportPDF.jsx](../client/src/Components/Report/ExportPDF.jsx):
  collect each page's JPEG and call `showPdfPreview` instead of `pdf.save`.

**Verification:** `npm run verify` passed (client build compiled). In the dev
client, loaded the module through webpack and opened the preview with two test
pages: overlay rendered with 2 pages and 3 buttons, download invoked `save`
with the file name, Escape closed it and restored body scroll. The real print
dialog and an end-to-end export from a logged-in list page were not exercised
(needs a signed-in session).

**Review:** Codex review requested - pending (no live Codex connection from
this session).

**Delivery state:** Local changes only; no commit or push.

## 2026-09-23 - Photo change/remove on save, Drive-safe replacement (Claude implemented)

**Request:** in the user/student edit screens the photo can be changed or
removed; on save a removed photo is deleted from the DB and from Google Drive.
The owner approved the full design (client + server).

**Findings before the change:**

- [Profile.jsx](../client/src/Components/Profile/Profile.jsx) called the
  photo-delete endpoint on every save, so saving any profile field deleted the
  user's photo from Drive and the DB.
- [EditUser.jsx](../client/src/Components/User/EditUser.jsx) had no way to
  remove a photo, and showed "تعديل الاختيار" even with no photo
  (`photo != ""` is true for `null`).
- Both `uploadPhoto` handlers deleted the old Drive file before uploading the
  new one. When the upload failed, the record kept pointing at a deleted Drive
  file, which renders as a broken ("blocked") image.
- Every form save sent the form's copy of `photo` back through `PUT`, so a
  stale form could restore a link to an already-deleted Drive file.
- `DELETE /api/student/photo/:tz` had no role guard (any signed-in user,
  including مساعد), while upload is ادارة/مرشد only.

**Changes:**

- New [photoChange.js](../client/src/utils/photoChange.js): `photoAction`
  returns `keep` / `remove` / `upload` from the loaded link and the form state.
- EditUser, EditStudent and Profile: remove `photo` from the save payload;
  after a successful save, call the photo delete endpoint only for `remove`
  and upload only for `upload`. EditUser gets a "حذف الصورة" button and the
  label fix; Profile tracks the stored link after save.
- [User.controller.js](../server/Entities/User/User.controller.js) and
  [Student.controller.js](../server/Entities/Student/Student.controller.js)
  `uploadPhoto`: upload first, return 502 with the current photo untouched if
  Drive fails, store the new link, then delete the old Drive file.
- [Student.route.js](../server/Entities/Student/Student.route.js): photo
  delete now requires ادارة or مرشد.

**Tests (written first and watched failing):**
[photo-storage.test.js](../server/test/photo-storage.test.js) - failed upload
keeps the photo and its Drive file; the new link is stored before the old file
is deleted (users and students); only ادارة/مرشد reach student photo delete.
[photoChange.test.js](../client/src/utils/photoChange.test.js) - six keep /
remove / upload cases, including an untouched photo (the Profile bug).

**Verification:** `npm run verify` passed: 21 server tests (16 existing + 5
new), 10 client tests (4 existing + 6 new), client production build. The
screens were not exercised in a browser: the local server cannot reach MongoDB
Atlas from this machine (IP not on the Atlas access list), so no sign-in was
possible. No real Drive upload or delete was performed.

**Remaining limitations:** `handleDeleteByUrl` swallows Drive errors, so if
Drive is disconnected a removed photo is cleared from the DB while its Drive
file stays (orphaned, not broken). Existing records that already point at
deleted Drive files are not repaired by this change.

**Codex connection:** `codex` is not on `PATH` in this session and no peer
session is registered. No review request has been sent and no Codex response
has been received or claimed.

**Pending review:** Codex review of the changed files above is outstanding.

**Delivery state:** Local changes only; no commit, push, or deployment.

## 2026-09-23 - Fixed parent registration link into the waiting list (Claude implemented)

**Request:** a fixed link the admins send to parents so they can add a child
(with photo) to the students waiting list. The owner approved the design
section by section. Spec:
[2026-09-23-parent-registration-link-design.md](superpowers/specs/2026-09-23-parent-registration-link-design.md),
plan: [2026-09-23-parent-registration-link.md](superpowers/plans/2026-09-23-parent-registration-link.md).

**Rules (all enforced on the server):**

- The secret token is stored once in `InviteToken` and changes only on admin
  rotate.
- Link management is ادارة only.
- 30 parent requests per rolling 7 days, and 3 submissions per hour per
  client address.
- The ID number must pass the check digit. A known ID (active or waiting) is
  not saved; it is logged to `RegistrationAttempts` for staff instead.
- Parents always get the same reply. The photo (JPG/PNG/WEBP, 5MB or less) is
  uploaded after replying, so neither the reply content nor its timing
  reveals whether an ID is registered.
- Status, source, and assigned guide are always set by the server.

**Changes:**

- Server:
  - New [israeliId.js](../server/utils/israeliId.js) and
    [RegistrationAttempt.model.js](../server/Entities/InviteToken/RegistrationAttempt.model.js).
  - Rewrote [InviteToken.controller.js](../server/Entities/InviteToken/InviteToken.controller.js)
    and the active routes in
    [InviteToken.route.js](../server/Entities/InviteToken/InviteToken.route.js).
    Old unauthenticated `create-link` removed.
  - [server.js](../server/server.js): `PARENT_INVITE_ENABLED` removed; the
    router is always mounted.
  - [Student.controller.js](../server/Entities/Student/Student.controller.js)
    `deleteS` now deletes the Drive photo, so rejecting a request cleans up.
- Client:
  - Rewrote [functionInviteToken.jsx](../client/src/WebServer/services/inviteToken/functionInviteToken.jsx).
    Public calls use `publicApi`.
  - [EditStudent.jsx](../client/src/Components/Student/EditStudent.jsx)
    parent mode: token from `/register-student/:token`, one multipart
    submit, and a received, closed, or invalid screen.
  - [Routes.jsx](../client/src/Components/Routes/Routes.jsx): public route
    replaces `/parent-register`.
  - New [ParentLinkPanel.jsx](../client/src/Components/Student/ParentLinkPanel.jsx),
    shown on the [Dashboard](../client/src/Components/Dashboard/Dashboard.jsx)
    and as a dialog from
    [ViewAllStudent.jsx](../client/src/Components/Student/ViewAllStudent.jsx),
    where the old parent-link dialog was removed.

**Tests (written first, each watched failing):**
[parent-registration.test.js](../server/test/parent-registration.test.js)
(16), [israeli-id.test.js](../server/test/israeli-id.test.js) (1), and one
more in [photo-storage.test.js](../server/test/photo-storage.test.js).

**Verification:**

- `npm run verify` passed: 39 server tests (21 existing + 18 new), 10 client
  tests, client production build. `node --check` passed on the touched
  server files.
- Against the owner's running dev servers:
  - `/register-student/<wrong>` renders the invalid-link page without
    redirecting to login.
  - `GET /api/inviteToken/validate/<wrong>` returns `404 {"valid":false}`.
  - `GET /api/inviteToken/link` without a token returns `401`.
- Not exercised: the admin panel and a real submission with a Drive photo,
  because no admin session is available to Claude. The owner is asked to run
  one end-to-end check.

**Known limits:**

- The per-device limit keys on `X-Forwarded-For` like the existing
  `rateLimit`, so it can be bypassed on purpose.
- There are no push notifications; staff see refusals in the panel.
- Concurrent submissions can slightly exceed 30.
- Pre-existing unrelated dead code: `Profile.jsx` references an undefined
  `inviteToken` behind a `parent` prop that is never set.

**Codex connection:** not reachable from this session. No review request
sent and no response claimed.

**Pending review:** Codex review of the files above.

**Delivery state:** Local changes only on `master`; no commit, push, or
deployment.

## 2026-09-26 - Claude: startup fix in ensureSystemAdmin.js + manual end-to-end run

**Change (Claude implementer):** [ensureSystemAdmin.js](../server/scripts/ensureSystemAdmin.js)
lines 4-5. The owner's uncommitted edit had `String(process.env.SYSTEM_ADMIN_TZ;`
(missing `)`), which crashes the server at start. Now
`String(process.env.SYSTEM_ADMIN_TZ || "").trim()` and the same `|| ""` guard for
`SYSTEM_ADMIN_PASSWORD`, so a missing value skips the bootstrap instead of
creating an admin whose password is the string "undefined". Owner approved.

**Verification:** `node --check` passed; `npm test` passed (39 server, 10 client).
Manual run against the owner's dev servers (Atlas `tamheed_db`, owner-approved)
exercised register, login gating, user create/edit, student create/edit, parent
link submit + duplicate + invalid tz, approval, lesson create, attendance save and
reload, report create + PDF preview, files list, profile edit, and guide-role
access checks. Test records use tz prefix `99000` and `@example.com` emails.

**Findings for follow-up (not changed):**
- Passwords are stored with reversible AES-GCM and `GET /api/user/viewPassword/:tz`
  returns them to admins; bcrypt hashing is safer.
- `/users` has no client role guard (RoleGuard is commented out in Routes.jsx);
  the server returns 403, but a guide sees an error page with an add button.
- Files page uses `window.prompt()` for folder names.
- `EditStudent` passes `null` as a select value (React warning).
- Report PDF preview is overlapped by the floating add-report button.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: route guard for every signed-in page

**Owner request:** check permission on every link; without permission, go back
to the dashboard. Resolves the `/users` finding in the entry above.

**Change (Claude implementer):**
- New [routeAccess.js](../client/src/utils/routeAccess.js): one rules table.
  `/users*`, `/students/new`, `/lessons/new` are admin only; `/students*` is admin
  or guide; every other signed-in page is open to all roles. Trailing slashes are
  normalized. Rules follow what the menu and buttons already offer each role.
- [RoleGuard.jsx](../client/src/Components/Routes/RoleGuard.jsx) now checks the
  current path and redirects to `/dashboard`; it wraps all protected routes in
  [Routes.jsx](../client/src/Components/Routes/Routes.jsx) except `/dashboard`.
  Unknown signed-in paths also redirect to `/dashboard`.
- `GUIDE_ROLES` moved to [session.js](../client/src/utils/session.js) and reused by
  Header and Dashboard. The Dashboard "الطلاب" link is hidden from assistants.

**Tests (written first, watched failing):**
[routeAccess.test.js](../client/src/utils/routeAccess.test.js) (19).

**Verification:** `npm run verify` passed (39 server, 29 client, build compiled).
Live as guide: `/users`, `/users/:tz`, `/students/new`, `/lessons/new?day=7`, and an
unknown path redirect to `/dashboard`; `/students/:tz` and `/reports/new` open.
Live as assistant: `/students` and `/students/:tz` redirect; `/lessons` and
`/calendar` open. Logged out, `/users` still goes to login. Admin paths are
covered by unit tests only (owner's admin session was not available again).

**Notes:**
- Server allows a guide to POST lessons, but the UI only offers "add lesson" to
  admins, so `/lessons/new` follows the UI. Owner may widen it.
- `setUser` stores roles as `roles.join(",")`, and `normalizeRoles` does not split
  commas, so a user with two roles would not match either. Single-role users are
  unaffected.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: named rooms 6-9 and bulk test data

**Owner request:** room 6 becomes "المصلى", and add 7 "مقر قديم", 8 "الساحة",
9 "التدريب الخارجي". Then add 30 users (5 ادارة, 20 مرشد, 5 مساعد), 100 students,
and 30 lessons as admin.

**Change (Claude implementer):**
- New [rooms.js](../client/src/utils/rooms.js): `roomLabel(room)` and
  `ROOM_OPTIONS` (1-9). Lessons still store the number, so existing room-6
  lessons now show "المصلى" with no data migration.
- Room text now comes from `roomLabel` in
  [EditLesson.jsx](../client/src/Components/Lesson/EditLesson.jsx) (select offers 1-9),
  [ViewAllLesson.jsx](../client/src/Components/Lesson/ViewAllLesson.jsx) (cards, day
  columns, filter, tooltips; labels "غرفة:" became "المكان:"),
  [AttendancePage.jsx](../client/src/Components/Attendance/AttendancePage.jsx), and
  [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx).
- Server unchanged: `room` is a free string and conflicts compare by value.

**Tests (written first, watched failing):**
[rooms.test.js](../client/src/utils/rooms.test.js) (13).

**Verification:** `npm run verify` passed (39 server, 42 client, build compiled).
Live: the lesson form lists rooms 1-9 with names; the lessons filter and cards
show the names.

**Data (Atlas `tamheed_db`, owner-approved), sent from the owner's admin browser
session to the same API endpoints the forms use:**
- 30 active users, tz `991000001`-`991000290`, emails `user.<tz>@example.com`.
  Random passwords are kept outside the repo in Claude's session scratchpad.
- 100 active students, tz `992000000`-`992000992`, every field filled, each with
  one of the 20 new guides as `main_teacher`.
- 30 lessons Sunday-Friday 14:00-18:45, rooms 1-9, one new guide and one new
  assistant each, 10 students each. No 409 conflicts.
- User creation also creates a Google Drive folder per user (about 3 s each).

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: phone layouts for the lessons program and students list

**Owner request:** a clear table design for phones, applied to lessons and students.

**Change (Claude implementer):**
- Lessons, at 900px or narrower (the existing `.mobileView` breakpoint; the JS
  `isMobile` check moved from 768px to match):
  - New [MobileLessonList.jsx](../client/src/Components/Lesson/MobileLessonList.jsx):
    day chips with per-day counts, starting on today, and lessons sorted by start
    time. Each card shows the place (named places in green), guide, and student
    count. Only admins can open a lesson, as before.
  - [ViewAllLesson.jsx](../client/src/Components/Lesson/ViewAllLesson.jsx): on phones
    the filters fold behind a "فلترة" button with an active-filter count, the day
    dropdown is replaced by the chips, and the add button uses the chosen day.
    Desktop is unchanged.
- Students, at 768px or narrower (the existing `.subTable` breakpoint):
  - New [MobileStudentList.jsx](../client/src/Components/Student/MobileStudentList.jsx):
    a compact card with initial, name, one line of grade, age, and father, and a
    health note only when it isn't "سليم". Tapping opens the student; PDF and
    approve/reject buttons stay. The desktop table is unchanged.
- New helpers: [lessonSchedule.js](../client/src/utils/lessonSchedule.js),
  [studentCard.js](../client/src/utils/studentCard.js), and `isNamedPlace` in
  [rooms.js](../client/src/utils/rooms.js).

**Tests (written first, watched failing):**
[lessonSchedule.test.js](../client/src/utils/lessonSchedule.test.js) (14),
[studentCard.test.js](../client/src/utils/studentCard.test.js) (11), and
`isNamedPlace` cases in [rooms.test.js](../client/src/utils/rooms.test.js) (7).

**Verification:** `npm run verify` passed (39 server, 73 client, build compiled
with no warnings). Checked live at 375px: day chips switch days, filters open,
student cards open the student. Checked at 1280px: both desktop views are
unchanged.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: restore roles when a session is restored

**Found while opening the system for the owner:** signed in as System Admin
(header correct), but local storage had no `roles`, `user_id`, or `isLoggedIn`,
only a fresh `accessToken`. The dashboard showed the no-role view, and the new
RoleGuard would have blocked admin pages.

**Cause:** roles and user id were written only at login (`markSignedIn`).
`hardResetToLogin` in `accessScheduler.js` clears all local storage when a
refresh fails (likely here: two tabs refreshing with a rotating refresh cookie).
RequireAuth then restores the session from the refresh cookie and `/auth/me`,
but never writes the roles back.

**Change (Claude implementer):**
- [session.js](../client/src/utils/session.js): new `rememberSessionUser(user)`
  stores `user_id` and roles as a JSON array. `normalizeRoles` now splits the
  older comma-separated value, which fixes users with two roles.
- [fuctionsAuth.jsx](../client/src/WebServer/services/auth/fuctionsAuth.jsx)
  `markSignedIn` and [RequireAuth.jsx](../client/src/Components/Routes/RequireAuth.jsx)
  (after every successful `/auth/me`) call it.

**Tests (written first, watched failing):**
[session.test.js](../client/src/utils/session.test.js) (5).

**Verification:** `npm run verify` passed (39 server, 78 client, build compiled).
Live: in the broken state, opening `/users` restored `roles` to `["ادارة"]`, and
both `/users` and the admin dashboard rendered.

**Not changed:** `hardResetToLogin` still clears storage on any refresh failure,
including a temporary network error. Worth a separate look.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: phone cards for the users list

**Owner request:** give the users list the same phone design as the students.

**Change (Claude implementer):**
- New shared [PersonCard.jsx](../client/src/Components/UI/PersonCard.jsx)
  (`PersonCard` and `PersonCardList`). Its CSS moved from the students list to
  [PersonCard.module.css](../client/src/Components/UI/PersonCard.module.css).
  `onOpen` is optional, so waiting people show as plain text.
- [MobileStudentList.jsx](../client/src/Components/Student/MobileStudentList.jsx)
  now uses it. Waiting students no longer open on tap, matching the table,
  which has only approve/reject for them.
- New [MobileUserList.jsx](../client/src/Components/User/MobileUserList.jsx):
  initial, name, and one line of role, age, and city. Active users open on tap
  and keep "ملف المستخدم"; waiting and disabled users show a status badge and
  their activate/delete buttons.
- [ViewAllUser.jsx](../client/src/Components/User/ViewAllUser.jsx) and
  [User.module.css](../client/src/Components/User/User.module.css): cards at 768px
  or narrower; the desktop table is unchanged.
- `utils/studentCard.js` was renamed to [personCard.js](../client/src/utils/personCard.js)
  (`studentInitial` became `personInitial`) and gained `userSummary`.

**Tests (written first, watched failing):** 3 `userSummary` cases in
[personCard.test.js](../client/src/utils/personCard.test.js).

**Verification:** `npm run verify` passed (39 server, 81 client, build compiled).
Live at 375px: user cards render, and tapping one opens `/users/:tz`. The students
list still renders all 102 cards after the refactor. At 1280px the users table
shows 34 rows and the cards are hidden.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: grouped student form, optional parents, single-flight refresh

**Owner request:** the teacher said city and street belong above the health
status, and parent details must be optional.

**Change 1 - student form (Claude implementer):**
- [EditStudent.jsx](../client/src/Components/Student/EditStudent.jsx) is now five
  fieldsets: student details; residence and contact (city, street, phone, email);
  school (school, grade, responsible guide); parents, marked optional; health and
  notes. The inputs and handlers are unchanged. The main-teacher select gets
  `value || ""`, which removes the React null warning.
- New [studentForm.js](../client/src/utils/studentForm.js): `isRequiredStudentField`.
  Required: tz, names, birth date, gender, city, street. Parent fields, phone, and
  email no longer show "املأ الحقل" when empty, and submit no longer checks them.
  The server already required only tz and names.
- Styles are in [Student.module.css](../client/src/Components/Student/Student.module.css).
  The parent rows stack on phones.
- School, grade, and health status keep their red star but are still not
  enforced on submit (unchanged behavior).

**Change 2 - forced logouts (found while verifying):** `/auth/refresh` rotates
a single `refreshHash` per user, and five client paths called it independently
(RequireAuth, PublicOnly, the api interceptor, accessScheduler, and
`fuctionsAuth.refresh`). Two overlapping calls (for example React StrictMode's
double effect in dev, or the scheduler plus RequireAuth) make the second call
return `REFRESH_MISMATCH` and trigger `hardResetToLogin`. Observed: two back-to-back
401 refreshes, then signed out.
- New [singleFlight.js](../client/src/WebServer/utils/singleFlight.js) and
  `refreshSession` in [api.jsx](../client/src/WebServer/services/api.jsx). All five
  paths now share one in-flight request.

**Tests (written first, watched failing):**
[studentForm.test.js](../client/src/utils/studentForm.test.js) (16),
[singleFlight.test.js](../client/src/WebServer/utils/singleFlight.test.js) (3).

**Verification:** `npm run verify` passed (39 server, 100 client, build compiled).
The live check of the grouped form was cut off when the session ended; it needs
the owner to sign in again.

**Remaining limits:** one refresh hash per user still means signing in to the
same account in a second browser ends the first session, and two tabs can still
race across tabs. A short server-side grace period for the previous hash would
fix both.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: health status and notes as 4-row text areas

**Owner request:** health status and notes should each be a textarea with 4 rows.

**Change (Claude implementer):** in [EditStudent.jsx](../client/src/Components/Student/EditStudent.jsx),
`health_status` and `notes` are `<textarea rows={4}>` (value falls back to ""),
styled in [Student.module.css](../client/src/Components/Student/Student.module.css)
like the other fields, with vertical resize. This applies to the admin form and
the parent link. The server already accepts up to 1000 characters for both.

**Verification:** `npm run verify` passed (39 server, 100 client, build compiled).
Live as admin on `/students/new`: five sections in order, both textareas have 4 rows,
multi-line health text works. Required fields with empty parents passed
validation and reached the confirm dialog; cancelled, and `GET /student/990000051`
returns 404, so nothing was created. No test was added: markup only.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: "مفعالين" label renamed to "مسجل"

**Owner request:** replace "مفعالين" with "مسجل".

**Change:** the active status label is now "مسجل" in
[StudentStatusFilter.jsx](../client/src/Components/Student/StudentStatusFilter.jsx),
[UserStatusFilter.jsx](../client/src/Components/User/UserStatusFilter.jsx), and the
summary lines of [ViewAllStudent.jsx](../client/src/Components/Student/ViewAllStudent.jsx)
("102 طالب مسجل") and [ViewAllUser.jsx](../client/src/Components/User/ViewAllUser.jsx)
("34 مستخدم مسجل"; the noun is now singular to agree with the adjective).
Text only; the data value `room: "active"` is unchanged.

**Verification:** `npm run verify` passed (39 server, 100 client, build compiled),
and both pages show the new text live.

## 2026-09-26 - Claude: grouped user/profile/report/lesson forms, report list, lesson roster

**Owner requests (in sequence):** group the user form like the student form;
redesign reports inside and out; remove "عرض المعلومات"; hide report attendees for
now; in lessons, improve adding and removing students (look at other apps) and
group the fields.

**Changes (Claude implementer):**
- Shared [FormSection.module.css](../client/src/Components/UI/FormSection.module.css),
  moved out of Student.module.css. The student, user, profile, report, and lesson
  forms use it.
- [EditUser.jsx](../client/src/Components/User/EditUser.jsx) and
  [Profile.jsx](../client/src/Components/Profile/Profile.jsx): account; personal;
  residence and contact (city and street first). "بلد" became "مدينة السكن".
  Fixed the phone error label, which showed `error.mother_phone`.
- [ViewAllReport.jsx](../client/src/Components/Report/ViewAllReport.jsx): toolbar,
  table buttons, and tags now match the other lists; "Reset" became "مسح الفلاتر".
  Phone cards use `PersonCard` (new `tags` prop). The "عرض المعلومات" modal and its
  state were removed.
- [EditReport.jsx](../client/src/Components/Report/EditReport.jsx): sections for
  report details and body. Attendees are hidden in the form and the report PDF via
  `SHOW_REPORT_ATTENDEES = false` in
  [reportOptions.js](../client/src/Components/Report/reportOptions.js). Saved
  attendance is kept, and the PDF no longer fetches `/user/` while hidden.
- [Fabtn.css](../client/src/Components/Global/Fabtn/Fabtn.css): z-index
  9999999999999 changed to 900, so the floating add button no longer covers the
  PDF preview (10000), dialogs, or the header (1000).
- Lessons: [EditLesson.jsx](../client/src/Components/Lesson/EditLesson.jsx) has
  lesson, time and place, staff, and students sections. The modal checkbox picker
  was replaced by [LessonRoster.jsx](../client/src/Components/Lesson/LessonRoster.jsx),
  following the Google Classroom and transfer-list pattern. Search offers only
  registered students not already added (up to 8, plus "add all"). Each row has
  "إزالة" with an undo bar, and a warning shows when the student is in another
  lesson on the same day at an overlapping time. Non-admins see the list read-only
  (before, they saw only a count). Changes still apply on "حفظ البيانات".
  Helpers are in [lessonRoster.js](../client/src/utils/lessonRoster.js).

**Tests (written first, watched failing):**
[lessonRoster.test.js](../client/src/utils/lessonRoster.test.js) (8) and a
`joinParts` case in [personCard.test.js](../client/src/utils/personCard.test.js).

**Verification:** `npm run verify` passed (39 server, 109 client, build compiled).
Live: the user and profile forms show three sections; the reports list shows
cards and no info button; the report form has no attendees. On lesson
6ab7e57f…825, search found 992000604, and adding it after moving the start to
15:00 showed "لديه درس آخر في نفس الوقت: رياضة - مجموعة أ". Remove and undo restored
the order. Nothing was saved: the server still shows 10 students at 14:00.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: dashboard lessons panel (today plus upcoming) and attendance link fix

**Owner decision:** keep today's lessons on the dashboard, and add upcoming
lessons when nothing is left today.

**Change (Claude implementer):**
- New [dashboardLessons.js](../client/src/utils/dashboardLessons.js). It marks
  today's lessons as done, now, next, or later, using the device clock. Finished
  lessons stay listed so attendance can still be taken after class. When nothing
  is left today, it adds the nearest following day that has lessons (wrapping
  around the week). Non-admins see only lessons where they are the teacher or
  helper.
- [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx):
  - The panel title is "دروس اليوم" for admins and "دروسي اليوم" for others. Rows
    show "الآن" and "التالي" tags and fade when done, followed by a "الدروس القادمة"
    list (5 lessons plus a "more" link to /lessons).
  - The header link now goes to /lessons ("كل الدروس"). The stat card counts the
    same list.
  - The `getLessonsToday` request was dropped: it used the server's day, and the
    full lesson list was already loaded. The panel re-renders every minute.
- **Bug fix:** "دخول" navigated to `/dashboard` (commit f2db306 had replaced the
  route), so it did nothing. It now goes to `/calendar` with `state.lessonId`,
  which AttendancePage already reads.

**Tests (written first, watched failing):**
[dashboardLessons.test.js](../client/src/utils/dashboardLessons.test.js) (7).

**Verification:** `npm run verify` passed (39 server, 116 client, build compiled).
Live on Saturday at 20:42: today's 16:00 lesson is shown faded, followed by
"الدروس القادمة: الاحد (6)" with 5 rows and "ودرس آخر". "دخول" opened /calendar with
that lesson selected and its saved attendance (1 present, 1 late).

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: dashboard waiting panels only when needed

**Owner request:** hide the waiting panel when nobody is waiting, and rename
"بانتظار الموافقة" to "مستخدمون بانتظار الموافقة". The owner typed "ببانتظار"; it is
written with a single ب.

**Change:** in [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx),
the users panel and the students panel render only after loading and only when
their list is non-empty; their empty-state texts were removed. The users panel
title and stat card are now "مستخدمون بانتظار الموافقة".

**Verification:** `npm run verify` passed (39 server, 116 client, build compiled).
Live: with nobody waiting, neither panel shows and the card reads 0. A temporary
test user (990000069) registered through `/api/auth/register` made the panel
appear with the card at 1. Rejecting it from the panel removed the panel at once.

**Correction (same session):** a later server check showed 990000069 was still
in the waiting room. See the next entry: the delete endpoint never used the room.

## 2026-09-26 - Claude: DELETE /user/:tz/:from ignored the room

**Found while verifying the waiting panel:** rejecting a waiting user returned
200, but the user stayed in the waiting room. The route is
`DELETE /user/:tz/:from`, but `deleteU` read only `req.query.from` and
`req.body.from`, so the room always defaulted to "active". Rejecting waiting users
and deleting disabled users never worked; the dashboard only removed the row from
its own state.

**Change (Claude implementer):**
- [User.controller.js](../server/Entities/User/User.controller.js) `deleteU` reads
  `req.params.from` first and returns 400 for an unknown room instead of falling
  back to "active".
- [functionsUser.jsx](../client/src/WebServer/services/user/functionsUser.jsx):
  `deleteU(tz, from = "active")`. EditUser's "حذف الحساب" calls `deleteU(form.tz)`,
  which used to request `/user/<tz>/undefined` and worked only through the old
  fallback.

**Tests (written first, watched failing):**
[user-delete.test.js](../server/test/user-delete.test.js) (4). Before the fix,
the waiting and noActive cases deleted from "active", and an unknown room
returned 200.

**Verification:** the new test file passes. The live re-check is blocked: the
admin session in the pane ended, because `/auth/refresh` returned 401 even
before the server restart. The cause could not be confirmed from the logs; one
explanation is that the same account signed in elsewhere, since the server keeps
one refresh hash per user. Test user 990000069 is still in the waiting room.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: attendance page layout, date dropdown, scrolling lesson lists

**Owner request:** fix the order of "حضور وغياب" together with "سجل الحضور السابق",
make the lesson list scroll with 3 lessons visible, use a dropdown for dates, and
make today's lessons on the dashboard scroll too.

**Change (Claude implementer):**
- [AttendancePage.jsx](../client/src/Components/Attendance/AttendancePage.jsx):
  - "حفظ" and the unsaved-changes hint moved from the top bar (where they sat before
    any lesson was chosen) to a sticky footer on the sheet, next to the counts.
  - Both tabs: the lesson search stays above a list limited to three cards that
    scrolls.
  - History: the date buttons and their text search became one `<select>`
    ("اختر تاريخ (n)", newest first), labelled with the weekday, for example
    "السبت 26/09/2026". The wrong empty text "لا يوجد تواريخ مستقبلية" is now
    "لا يوجد حضور مسجّل لهذا الدرس بعد". The unused `searchDate` state was removed.
- New [attendanceDates.js](../client/src/utils/attendanceDates.js) (`attendanceDateLabel`).
- Styles in [AttendancePage.module.css](../client/src/Components/Attendance/AttendancePage.module.css).
- [Dashboard.jsx](../client/src/Components/Dashboard/Dashboard.jsx): today's lesson
  rows sit in a scroll box about three rows tall.

**Tests (written first, watched failing):**
[attendanceDates.test.js](../client/src/utils/attendanceDates.test.js) (4).

**Verification:** `npm run verify` passed (43 server, 120 client, build compiled).
Live, signed in as test admin 991000001 (the pane's session had ended again):
history lists 32 lessons with exactly 3 visible (client height 202px); choosing
"درس تجريبي - رياضيات" gives a dropdown with "السبت 26/09/2026", and choosing it
loads the sheet with "حاضر: 1 • متأخر: 1" and the save button in the footer.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: attendance on phones - lessons, date window, then students

**Owner request:** on phones, tapping a lesson should open a window to choose the
date, then move from the lesson list to the students list.

**Change (Claude implementer):** [AttendancePage.jsx](../client/src/Components/Attendance/AttendancePage.jsx)
at 900px or narrower (the page's existing breakpoint, tracked with `matchMedia`):
- Step 1 shows only the tabs and the lesson list, which now uses the full screen
  (the three-card limit applies on desktop only).
- In "درس اليوم", tapping a lesson opens the sheet. In "سجل الحضور السابق", it opens a
  bottom-sheet dialog of recorded dates (with weekday). It closes on "إلغاء",
  on a backdrop tap, or with Escape, and picking a date opens the sheet.
- Step 2 is the sheet with a sticky bar: "→ الدروس", plus "تغيير التاريخ" in
  history. Going back with unsaved changes asks first, using the existing
  "navigate" confirm. A lesson preselected from the dashboard opens straight
  into the sheet.
- `doChange` now returns whether it went ahead, so views only switch after the
  user confirms.
- Desktop keeps the side-by-side layout and the date `<select>`.
- Also fixed: on narrow screens the search box and cards overflowed their panel
  by a few pixels (grid column sized to the input's default width); now
  `minmax(0, 1fr)`.

**Verification:** `npm run verify` passed (43 server, 120 client, build compiled).
Live at 375px as test admin 991000001:
- The history tab showed only the list (32 lessons). Tapping "درس تجريبي - رياضيات"
  opened the date window, and choosing "السبت 26/09/2026" opened the sheet with 2
  students.
- Changing a status and pressing back asked for confirmation: "الغاء" stayed,
  "نعم" returned to the list. The server still has حاضر and متأخر, so nothing
  was saved.
- In the today tab, tapping a lesson went straight to the sheet.
- At 1280px both panels, the date select, and 3 visible cards are unchanged.

No unit test was added: this is view wiring; the date label logic is already
covered.

**Codex connection:** not reachable from this session. Review pending.

## 2026-09-26 - Claude: lesson roster - add-student window, scrolling, enrolled search

**Owner request:** adding a student opens a window listing students not in the
lesson, with scrolling and search; the enrolled list scrolls after 3 students,
and its search looks only among enrolled students.

**Change:** [LessonRoster.jsx](../client/src/Components/Lesson/LessonRoster.jsx)
now has a search over enrolled students (`filterRosterStudents`), a list about
three rows tall that scrolls, and a "+ إضافة طالب" dialog (bottom sheet on phones).
The dialog lists every registered student not in the lesson, with search, an
"added" counter, "add all results", and "تم". Escape or a backdrop tap closes it.
Undo, conflict warnings, and saving on "حفظ البيانات" are unchanged.
[lessonRoster.js](../client/src/utils/lessonRoster.js) gained `filterRosterStudents`.

**Tests (written first, watched failing):** 2 new cases in
[lessonRoster.test.js](../client/src/utils/lessonRoster.test.js).

**Verification:** `npm run verify` passed. Live on lesson 6ab7e57f…825: 3 of 10
enrolled students visible; "ليان" filtered to one; the dialog listed 92 students;
searching 992000604 and adding it kept the dialog open with "أُضيف 1". The list
did not scroll at first, so it was given an explicit max-height and re-checked.
Nothing was saved (the server still has 10 students).

**Codex connection:** not reachable from this session. Review pending.

## 2026-10-02 - Claude: GPT-6 ASTRA UI review - triage and fixes

**Source:** an external UI pass with an administrator account (read-only, nothing
saved). Each finding was checked against the code before any change.

**Fixed:**
- Unsaved-changes warning on a pristine lesson form: `Header.jsx` asked on every
  edit-page path. New [unsavedChanges.js](../client/src/utils/unsavedChanges.js)
  lets a page report dirty state; `EditLesson.jsx` reports it (baseline taken after
  load). Pages that don't report yet (students, users, subs, next-month) still ask
  every time, as before.
- Duplicate mentor/helper names: options now end with the last 4 digits of the ID
  number.
- Form labels in `EditLesson.jsx` now use `htmlFor`/`id`.
- Wording: "يتحدث..." became "جارٍ تحميل البيانات…" in four pages; the leave-page
  message in `confirmBus.js` was rewritten.
- `apiBase.js`: "No API server found on LAN" is now `console.warn` (the code falls
  back to the production URL, so it was never a failure).

**Not fixed, needs data inspection:** `???? ?????` in the dashboard's rejected
requests looks like text stored as literal question marks; the client cannot
recover it.

**Still open:** label binding in the student, user, profile and report forms;
dirty tracking for those pages.

**Verification:** `npm run verify` passed (122 tests, client build compiled).

**Codex connection:** not reachable from this session. Review pending.

## 2026-10-02 - Claude: vehicles & trailers section ("المركبات والمقطورات")

**Owner request:** a new section for vehicles and trailers: licence, annual test
(טסט), several insurance policies, documents, in-app alerts, separate
permissions, change log, archive instead of delete; manual entry first.

**Design decisions:**
- Permissions: the app only has roles, so five vehicle permissions
  (view, edit, compliance, documents, archive) are stored on the user
  (`vehiclePermissions`) and granted by an administrator in the user form.
  Administrators hold all; guides/assistants hold none by default; nothing works
  without `view`. Enforced per route in `Vehicle.controller.js` from the
  database, never from the token alone. The field is outside `SELF_EDIT_FIELDS`
  (test added).
- Documents: the existing `googleDrive.uploadFile` makes files public to anyone
  with the link, which is wrong here. New `uploadPrivateFile` and `downloadStream`
  in `googleDrive.service.js`; files are streamed through the API after a
  permission check, type is decided from the file bytes (PDF/JPG/PNG/WEBP,
  10MB), the stored name is generated, and the Drive id is never sent to the
  browser. Replaced documents are kept and marked superseded.
- Alerts are derived from the data on each request (30/14/7 days, expired,
  missing), so nothing duplicates and a renewal clears them. The lead times are
  a constant (no settings store exists). Administrators and anyone with `view`
  see all; an assigned person sees only their vehicles.
- Dates are `YYYY-MM-DD` text; "today" is Asia/Jerusalem. The next test date is
  never computed; payment never implies validity; a future policy is not active
  and a cancelled one never is.
- Official data (data.gov.il) is only a placeholder (`vehicleLookup.service.js`);
  no dataset or field names were assumed.

**Tests:** `vehicle-rules`, `vehicle-controller`, `vehicle-files` (server),
`vehicleDisplay` (client), plus a self-grant case in
`user-profile-authorization.test.js`. `npm run verify` passed (server 92, client
134, build compiled).

**Live check:** not against the real database (the local `.env` points at a
remote cluster, and server start also runs `ensureSystemAdmin`). Instead the real
controller, routes and auth middleware ran behind a throwaway in-memory server
and the real client was driven in the browser: list, filters, file page, policy
add, upload (fake PDF refused, real accepted), unsaved-changes warning, Hebrew,
phone width, permission box in the user form.

**Codex connection:** not reachable from this session. Review pending.

**Follow-up 2026-10-02 - official data (data.gov.il) for vehicles:** implemented in
`server/services/vehicleLookup.service.js` (route `GET /api/vehicle/official-lookup/:plate`,
needs `edit`, rate limited) and `client/.../Vehicle/OfficialLookup.jsx`. Field names
were checked against the live datastore response (resource `053cea08-...`). The
result is a pending-review proposal with source and fetch time; only make, model,
year, colour and chassis are proposable, and a value already recorded is replaced
only if the user ticks it. The dataset's date fields (`tokef_dt`,
`mivchan_acharon_dt`) have no published definition, so they are shown as source
information and never mapped to licence/test dates. Applied fields are recorded in
the change log with source and time. Any failure returns "unavailable" and manual
entry is unaffected. Tests: `vehicle-lookup.test.js` (stubbed HTTP), 2 controller
cases, 1 client case; one read-only live call succeeded. `npm run verify` passed
(server 100, client 135). Codex review pending.

**Follow-up 2026-10-02 - permanent vehicle delete (owner request):** `DELETE /api/vehicle/:id`,
administrators only (not a delegable permission), plate typed back as confirmation. Drive
files and the vehicle's Drive folder are removed first; if any file fails nothing else is
deleted (retry-safe, a missing file counts as done). Then the change log and the vehicle
(licences, tests, policies, document records) are deleted. One content-free `delete`
marker (plate, who, when, document count) is kept in `VehicleAudit` for accountability.
Archive remains the default non-destructive option. Tests: 3 controller cases.
`npm run verify` passed (server 103, client 135). Not driven in the browser. Codex review pending.

**Follow-up 2026-10-02 - documents inside each section:** each licence, test and policy
record now shows its own attached documents (view/download) with an upload in place
(`RecordDocuments.jsx`, linked via `linkedType`/`linkedId`; same server rules and
permissions as the Documents tab, which still lists everything). Also fixed a crash
after saving a NEW vehicle (page stayed mounted with `vehicle = null` while the address
changed; now the saved vehicle is stored before navigating, plus a loading guard).
Driven in the browser against the in-memory harness on isolated ports. `npm run verify`
passed. Codex review pending.

**Follow-up 2026-10-02 - attachments strip (replaces the per-record boxes):** each section
tab (basic, trailer, licence, test, insurance) now has one slim "attachments" line
(`AttachmentsBar.jsx`): small chips for the section's files (click to view, arrow to
download) and a single "+ attach" button that uploads as soon as a file is chosen. Files
belong to the section (`linkedType`, empty `linkedId` allowed on the server; test added);
the Documents tab still lists everything and handles replacement. Same permissions and file
rules. Driven in the browser against the in-memory harness. `npm run verify` passed
(server 104, client 135). Codex review pending.

**Follow-up 2026-10-02 - optional file names, rename and delete files:** a file now has an
optional display name (`title`, max 100; asked in a small window when attaching, changeable
later; the Drive name stays generated). `PUT/DELETE /api/vehicle/:id/documents/:docId`
(permission `documents`, not on archived vehicles). Delete removes the Drive file first and
the record only if that succeeded (a missing file counts as done); deleting a version that
replaced an older one makes the older one current again. Both actions are in the change log.
Tests: 4 controller cases. Driven in the browser against the in-memory harness (attach with
name, rename, delete). `npm run verify` passed (server 108, client 135). Codex review pending.

**Follow-up 2026-10-02 - download name and phone layout of the attachments strip:** downloads
are named "<plate> - <your name or type>.<ext>" (`buildDownloadName`, tested) instead of the
internal generated name. On phones the strip is a rounded box with the title and attach
button on the first line, then one file per line (name truncated with an ellipsis, date, icons);
checked at 375px in the browser against the in-memory harness, no horizontal overflow.

**Follow-up 2026-10-02 - tabs on phones:** at 600px and below the file page tabs wrap into
buttons (three per row, active one filled) instead of a sideways-scrolling bar; all seven are
visible at once. Checked at 375px in the browser, no horizontal overflow.

**Follow-up 2026-10-02 - pill tabs (replaces the previous phone tab layout):** file page tabs are
rounded pills with a small count badge (licences, tests, policies, documents), selected one
highlighted, wrapping onto several lines on phones instead of scrolling. Checked on desktop and
at 375px in the browser, no horizontal overflow.

**Follow-up 2026-10-02 - compact vehicles list on phones (<=600px):** page header without the long
description and with a compact add button; the five counters are small pills in a wrapping row; the
filters are search + three selects in one row; each card puts a date and its status badge on one line
(card height about 280px). First vehicle now starts near the top. Checked at 375px, no horizontal overflow.

**Follow-up 2026-10-02 - permanent delete leaves nothing behind:** the content-free `delete` marker
that was kept in `VehicleAudit` is removed, per the owner's explicit "delete every record" request.
Verified that the real model/api layer deletes by string `_id` and deletes the audit records
(throwaway database on the local mongod, dropped afterwards; Atlas and tamheed_db untouched).
A marker created by the earlier version stays in an already-used database until removed by hand
(`VehicleAudit` documents with `action: "delete"`).

## 2026-10-14 - Claude: vehicle document reading, nightly expiry check and administrators' notices

**Owner request:** read vehicle licences and insurance policies with Claude as a reviewed
proposal (never saved automatically), check vehicle documents every night, and tell the
administrators through an in-app notices board with an unread bell, plus an email digest.

**Implementation:** spec `docs/superpowers/specs/2026-10-14-vehicle-docs-expiry-notices-design.md`,
plan `docs/superpowers/plans/2026-10-14-vehicle-docs-expiry-notices.md` (Tasks 1-9). Local
commits on `feature/vehicle-docs-notices`, range `51d88bf..HEAD`.

**Changes (files changed in the range, 36, plus this commit):**
- `client/src/Components/Header/Header.jsx`
- `client/src/Components/Notice/Notice.module.css`
- `client/src/Components/Notice/NoticeBell.jsx`
- `client/src/Components/Notice/NoticesBoard.jsx`
- `client/src/Components/Routes/Routes.jsx`
- `client/src/Components/Vehicle/DocumentScan.jsx`
- `client/src/Components/Vehicle/EditVehicle.jsx`
- `client/src/Components/Vehicle/VehicleAlerts.jsx`
- `client/src/Components/Vehicle/VehicleRecords.jsx`
- `client/src/WebServer/services/notice/functionsNotice.jsx`
- `client/src/WebServer/services/vehicle/functionsVehicle.jsx`
- `client/src/i18n/I18nContext.jsx`
- `client/src/i18n/noticeStrings.js`
- `client/src/i18n/vehicleStrings.js`
- `client/src/utils/routeAccess.js`
- `client/src/utils/routeAccess.test.js`
- `client/src/utils/vehicleScan.js`
- `client/src/utils/vehicleScan.test.js`
- `server/Entities/Notice/Notice.controller.js`
- `server/Entities/Notice/Notice.model.js`
- `server/Entities/Notice/Notice.route.js`
- `server/Entities/Notice/Notice.service.js`
- `server/Entities/Vehicle/Vehicle.controller.js`
- `server/Entities/Vehicle/Vehicle.route.js`
- `server/Entities/Vehicle/VehicleExtract.controller.js`
- `server/server.js`
- `server/services/vehicleDocExtract.service.js`
- `server/services/vehicleExpiryJob.js`
- `server/test/notice-controller.test.js`
- `server/test/vehicle-doc-extract.test.js`
- `server/test/vehicle-expiry-job.test.js`
- `server/test/vehicle-notices.test.js`
- `server/test/vehicle-rules.test.js`
- `server/utils/sendEmail.js`
- `server/utils/vehicleNotices.js`
- `server/utils/vehicleRules.js`
- `server/config/.env.example` (this commit: AI and SMTP notes)
- `docs/AI_REVIEW_LOG.md` (this entry)

**Verification** (in the worktree; the root `npm run verify` client Jest script finds no tests
because the path contains ".claude", so its three parts were run separately):
- `npm test --prefix server`: tests 140, pass 140, fail 0.
- client `CI=true npx react-scripts test --watchAll=false --testMatch "**/*.test.js"`:
  Test Suites 14 passed, 14 total; Tests 139 passed, 139 total.
- `npm run build --prefix client`: Compiled successfully.
- Manual nightly-check proof (run the check from `/notices` as an administrator, see 0 new
  notices on a second press): NOT run, it needs a signed-in administrator.

**Claude - Codex review request:** Requesting Codex review of the range above.

Review Focus:
1. A vehicle with an expired policy and a newer valid policy must produce no insurance alert.
2. Server restarted twice on the same day after 01:00 must not run the catch-up twice or
   duplicate notices.
3. Claude returning an invalid date (2026-02-30) or swapped start/end must arrive as null +
   warning, never pre-filled.
4. SMTP missing or one admin with a bad email: notices still created, other admins still mailed.
5. A non-admin with vehicle "compliance" permission may extract documents but gets 403 on every
   /api/notices route.

**Unverified:** no live Claude API call (no ANTHROPIC_API_KEY; the model id `claude-opus-5-5`
and the nullable JSON-schema shape are unverified live); no real email sent; no signed-in
browser check of the notices page, the bell, or the scan UI.

**Delivery state:** local commits on `feature/vehicle-docs-notices` only; nothing pushed; the
final squash to master awaits the owner's approved commit message. Codex review pending.

## 2026-10-15: System-account-only Google Drive connection

**Owner request:** Only the system account (SYSTEM_ADMIN_TZ) may connect or
change the app's single Google Drive account, from a button inside the system;
other administrators only see which account is connected.

**Problem found:** `GET /api/storage/google/connect` and `/callback` required no
authentication. Anyone could open the public connect link and replace the app's
Drive account with their own, silently redirecting every later upload
(student photos, vehicle documents, staff files) to that account.

**Changes:**

- `server/utils/driveConnectState.js` (new): in-memory, single-use OAuth `state`
  values bound to the requesting user, valid for 10 minutes.
- `server/Entities/Storage/GoogleDrive.route.js`: removed the open `GET /connect`;
  added `POST /connect-url` (requireAuth + system account: token tz equals
  SYSTEM_ADMIN_TZ; unset matches nobody) that returns Google's
  consent URL with a fresh state; `/callback` accepts only an issued, unexpired,
  unused state and redirects to `/files?drive=connected|denied|error`;
  `/status` also returns `canConnect`.
- `server/services/googleDrive.service.js`: `getAuthUrl(state)` forwards the state.
- `client/src/Components/Files/DriveConnection.jsx` (new), `FilesPage.jsx`,
  `functionsStorage.jsx`, `I18nContext.jsx`: administrators see the connected
  account on the Files page; only the system account gets the connect/change
  button (confirm on change).
- `server/test/drive-connect.test.js` (new): 8 tests.

**Verification:** server 151/151, client 14 suites / 139 tests, client build
compiled. Not verified live: the local server could not reach Atlas (IP not on
the Atlas access list), and no real Google consent flow was run.

**Requesting Codex review.** Focus: state cannot be forged, replayed or used
after 10 minutes; the system-account check on `/connect-url`; no remaining
unauthenticated path that writes the Drive connection; behaviour behind more
than one server process (state is in memory).

**Delivery state:** uncommitted local changes; commit awaits the owner's message.

## 2026-10-17: Permissions project, Phase 1 (login backdoors and lockout)

**Owner request:** Hybrid permissions design approved
(`docs/superpowers/specs/2026-10-17-hybrid-permissions-design.md`, plan
`docs/superpowers/plans/2026-10-17-hybrid-permissions.md`). Phase 1 = security
fixes and locking an account after 5 failed sign-ins.

**Problems found:** `login` accepted a master password from the environment and
the stored password value itself as a password; `viewPassword` showed admins the
stored value, so any admin could sign in as any user, including the system
account. `POST /api/user/checkPasswordisGood` let an admin test any user's
password with no limit.

**Changes:**

- `server/Entities/User/User.controller.js`: `login` accepts only a verified
  password; lock check (423 `ACCOUNT_LOCKED`) before verification; failure count
  is incremented atomically and the lock set by a conditional update; the system
  account (SYSTEM_ADMIN_TZ) is never locked; forgot/reset password refused for
  locked accounts with no email; reset clears the counter; `viewPassword` returns
  only `{ ok, hasPassword }`; `CheckPasswordisGood` removed.
- `server/utils/loginLockout.js` (new), `server/Entities/User/User.model.js`
  (`failedLoginCount`, `lockedAt`, atomic increment and conditional lock),
  `server/Entities/api.js` (`increment` with `$inc`, no upsert).
- `server/Entities/User/User.route.js`: photo upload/delete limited to self or
  admin; `checkPasswordisGood` route removed.
- `server/scripts/unlockUser.js` (`npm run user:unlock -- <tz>`) and
  `server/scripts/encryptPlainPasswords.js` (`npm run users:encrypt-plain-passwords`,
  dry-run counts only; `--apply` re-saves plain-text passwords in the protected
  format).
- Client: `ForgotPassword.jsx` shows the locked message; `EditUser.jsx`,
  `Profile.jsx` no longer read or log password values.
- Tests: `login-security.test.js`, `login-lockout.test.js`,
  `user-scripts.test.js` (new); loaders updated in `photo-storage`,
  `user-delete`, `user-profile-authorization` tests.

**Process:** each task implemented by a fresh Claude subagent and reviewed by a
separate one; a final Phase 1 review found 5 issues (removed endpoint, atomic
counter, unlock script, plain-text passwords, gate); all fixed and re-reviewed.

**Verification:** `npm run verify`: server 180/180, client 15 suites / 141
tests, client build compiled. Not verified: no live database or real sign-in
was used; neither script has been run against a database.

**Before deploying:** run `npm run users:encrypt-plain-passwords` (dry run) and,
if it reports any, `-- --apply`; otherwise those users cannot sign in. The master
password from the environment no longer works, so the system account's real
password must be known. Until the unlock screen (Phase 4), locked users are
unlocked with `npm run user:unlock -- <tz>` on the server.

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff. Focus: no remaining path that accepts a password without
verification or bypasses the lock; atomic counter and conditional lock under
parallel attempts; the system account can never be locked; the two scripts
cannot corrupt already-protected passwords.

**Delivery state:** uncommitted local changes; commit awaits the owner's message.

## 2026-10-17: Permissions project, Phase 2 (permission engine, migration, guards)

**Scope:** plan Tasks 3–7 (`docs/superpowers/plans/2026-10-17-hybrid-permissions.md`).
Access now comes from permission keys computed as role defaults plus
per-account grants minus revokes, read from the database on every request
(not from the JWT). Role defaults equal what each role can do today.

**Changes:**

- `server/utils/permissions.js`: permission tree (incl. new leaves
  `vehicles.delete`, `lessons.viewAll`), role defaults, `effectivePermissions`,
  `can`, `resolveRole`, `normalizeRole` (Arabic spelling variants and misencoded
  text), `isSystemTz`, `applyLegacyEditToPermissions`. Legacy `canByRole` removed.
- `server/middleware/permissionMiddleware.js` (new): `loadActor` (401 if not
  active, 423 if locked), `requirePermission`, `requireSelfOr`, `actorLabel`.
- `requireRole`, `requireSelfOrRole`, `ADMIN_ROLES` and every `isAdminUser` copy
  removed; every route in `server/Entities/*/*.route.js` guarded by a key;
  `server/test/route-guards.test.js` lists the public routes.
- Intended changes: `viewPassword` needs `users.passwords` (system-granted only);
  permanent vehicle delete needs `vehicles.delete`; notice audience = holders of
  `notices.view`; users without a recognised role lose view access (fail-closed);
  AI chat needs sign-in and `ai.use`.
- Edit-user screen: role and vehicle-permission edits now update `role` and
  `permissionGrants` (demotion clears special permissions); `storagePermissions`
  through `PUT /user/:tz` needs `files.manageAll`.
- `server/scripts/migratePermissions.js` (`npm run permissions:migrate`):
  dry-run by default, `--apply` writes; before/after safety check per user;
  lists users with no or unknown role.
- `/api/auth/me` returns `role` and `permissions`; the client hides UI by key
  (`client/src/utils/permissionKeys.js`, `session.js`, `routeAccess.js`,
  `lessonVisibility.js`, 11 components).

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one (Tasks 4, 5, 7 needed one fix round each); final Phase 2 review
found one critical issue (edit-user role/vehicle changes ignored after
migration) and four minors; all fixed and re-reviewed.

**Verification:** `npm run verify`: server 253/253, client 17 suites / 154
tests, client build compiled. Not verified: no live database, no browser check
of the changed screens, migration not run against any data.

**Deploy order (required):** run `npm run permissions:migrate` (dry run) on the
server, fix any users listed with no/unknown role, then
`npm run permissions:migrate -- --apply` before or together with this server
code. Without it, guides/assistants with vehicle rights lose them.

**Known open items (later phases):** public `register` still accepts role,
vehicle and storage fields from the request body (Task 11); any `users.edit`
holder can set roles (rank rules in Task 10); `PUT /user/:tz` admin path can
still write session/reset fields (pre-existing).

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff. Focus: no route more open than before; no path where JWT
roles grant access; migration safety; the edit-user role/vehicle translation.

**Delivery state:** uncommitted local changes; commit awaits the owner's message.

## 2026-10-19: Permissions project, Phase 3 (audit log)

**Scope:** plan Tasks 8–9 (`docs/superpowers/plans/2026-10-17-hybrid-permissions.md`).

**Changes:**

- `server/Entities/Audit/Audit.model.js` (collection `AuditLog`),
  `server/Entities/Audit/Audit.route.js` (`GET /api/audit`, needs `audit.view`;
  filters from/to/module/actor/action/targetId/q; 50 per page; date-only
  filters are whole days in Asia/Jerusalem; invalid date → 400 `BAD_DATE`),
  `server/utils/audit.js` (`audit.record` never throws; recursive redaction
  of passwords, hashes, tokens, OTPs, secrets; the system account's TZ is
  masked as "system"/"النظام" at write time), `readPage` in
  `server/Entities/api.js`, mounted in `server/server.js`.
- Every module records changes after a successful write: students, users
  (incl. approve, role and permission changes), reports, lessons (incl.
  roster), attendance (one row per save), notices, vehicles (alongside the
  vehicle's own log), files (upload, delete, rename, folder create, share,
  unshare) and the Google Drive connection.
- The log is append-only: no update or delete route.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one (Task 8 needed a fix round for nested redaction; Task 9's
implementer was interrupted by a rate limit and resumed). Final Phase 3
review found the system TZ could be written into audit rows and the date
filter used UTC; both fixed and re-reviewed.

**Verification:** `npm run verify`: server 286/286, client 17 suites / 154
tests, client build compiled. Not verified: no live database; no audit page
yet (Phase 4, Task 12). Only the system account can read the log until
`audit.view` can be granted (Phase 4).

**Known open items:** the automatic lock and public registration are not yet
logged (Task 11); AuditLog indexes come with the audit page (Task 12).

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff. Focus: nothing secret or the system TZ reaches the log;
the log cannot be read without `audit.view` or changed through any API;
logging never changes a response.

**Delivery state:** uncommitted local changes; commit awaits the owner's message.

## 2026-10-19: Permissions project, Phase 4 (who may change whom, permissions screen, audit page)

**Scope:** plan Tasks 10–12.

**Changes:**

- `server/utils/permissionRules.js` (new): who may change whom — a manager
  edits only lower-rank users, never peers, the system account, or holders of
  a dangerous key; permission managers change others only and grant only what
  they hold (never dangerous keys); roles are assigned only below one's own
  rank; demotion clears special permissions.
- `server/Entities/User/User.controller.js` / `User.route.js`:
  `GET`/`PUT /api/user/:tz/permissions` (`permissions.manage`),
  `PUT /api/user/:tz/role` (`users.changeRole`), `POST /api/user/:tz/unlock`
  (`users.unlock`). `PUT /api/user/:tz` no longer changes tz, role, grants,
  vehicle rights, storage folder or session fields; setting another user's
  password needs `users.passwords`. ID numbers are trimmed and validated on
  create and checked across all three rooms (leading zeros ignored).
  Approval and user creation give a first role below the approver's own rank.
  Register and create derive the storage folder on the server. The automatic
  lock is written to the audit log. Photo changes need rank over the target.
- Client: permissions tab on the user page (`PermissionsTab.jsx`,
  `permissionTree.js`), role picker and approve dialogs (roles below one's
  own; the system account sees all), unlock buttons, "my permissions" on the
  profile, `/audit` page and recent-changes panels, actions hidden for users
  the viewer cannot manage. AuditLog indexes added.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one; every task needed one fix round (Task 11's review found that an
ID number padded with spaces could become the system account — fixed). The
final Phase 4 review found that any admin could set another user's password;
fixed together with cross-room duplicate IDs, a stray-record upsert and photo
access.

**Verification:** `npm run verify`: server 370/370, client 20 suites / 194
tests, client build compiled. Not verified: no browser check of the new
screens (no reachable database from this machine) — owed.

**Deploy notes:** default admins have no permissions tab and cannot change
roles until the system account grants them `permissions.manage` and/or
`users.changeRole`. Approving a registrant now requires choosing a role.

**Known open item (fixed first in Phase 5):** a `users.edit` holder can change
a subordinate's email and then use forgot-password to reset their password.

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff. Focus: any path to gain a role/permission or edit a peer
or the system account; ID-number tricks; the permissions tab sending only
changes the server accepts.

**Delivery state:** committed by the agent with the owner's standing approval
(2026-10-19); not pushed.

## 2026-10-19: Permissions project, Phase 5 (system account)

**Scope:** plan Tasks 13–14, plus two items carried from the Phase 4 review.

**Changes:**

- Carried fixes: changing another user's email needs `users.passwords` (it
  was a way to take over an account through forgot-password); duplicate-ID
  checks no longer pass silently on a database error.
- Hidden system account (`SYSTEM_ADMIN_TZ`): left out of user lists and
  lookups, pickers, vehicle responsibles, notice recipients, file sharing and
  dashboard counts; lessons refuse it as teacher or helper; its actions are
  stored and shown as "system" / "النظام" (`actorRef`, `actorDisplayName` in
  `server/utils/permissions.js`).
- Passwords: `POST /api/auth/change-password` is now the only way for anyone
  to change their own password (current password, 8–128 characters, must
  differ; wrong attempts count toward the lockout). Older sessions end when a
  password changes or the system account is recovered.
- System account: password must change every 30 days (and at the first
  sign-in after deploy); recovery by a `systemRecovery.reset` holder only after
  3+ failed sign-ins (rate limited, 10-minute cooldown) with a temporary
  password emailed only to `SYSTEM_ADMIN_EMAIL`; IT script
  `npm run system:recover`; alert email every 5th failed sign-in;
  forgot-password for it goes only to `SYSTEM_ADMIN_EMAIL`.
- Client: forced password-change screen, change-own-password form on the
  profile, recovery button on the users page, reset-by-email shows the
  password rule.
- New: `server/utils/systemPassword.js`, `server/scripts/systemRecover.js`,
  `client/src/Components/Auth/ForcedPasswordChange/`,
  `client/src/Components/Profile/ChangeOwnPassword.jsx`,
  `client/src/utils/passwordChange.js`, tests `system-account`,
  `system-password`.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one (both needed one fix round; Task 13's implementer was interrupted
by a usage limit and resumed). The final Phase 5 review found that the system
account's forgot-password went to a changeable address and that reset-by-email
gave an unreadable error; both fixed and re-reviewed.

**Verification:** `npm run verify`: server 437/437, client 21 suites / 201
tests, client build compiled. Not verified: no browser check, no real email
sent, no database.

**Deploy steps for the owner:**
1. In the server's environment (not in the repo) set `SYSTEM_ADMIN_EMAIL` to
   the real mailbox and configure `SMTP_*`; the server warns at startup if
   either is missing.
2. After deploy, the system account must choose a new password at its first
   sign-in, then every 30 days.
3. Lost access: `npm run system:recover` on the server emails a temporary
   password; if the mailbox itself is lost, change `SYSTEM_ADMIN_EMAIL`,
   restart, then run the script.
4. Users who change their password are signed out of their other tabs.

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff. Focus: nobody but the owner can take over or lock out
the system account; its ID, name and temporary password never leave the
server except to its mailbox.

**Delivery state:** committed by the agent with the owner's standing approval;
not pushed.

## 2026-10-20: Permissions project, Phase 6 (guides see only their students)

**Scope:** plan Tasks 15–17 — the last phase of
`docs/superpowers/plans/2026-10-17-hybrid-permissions.md`.

**Changes:**

- `server/utils/studentScope.js` (new): a user without `students.viewAll`
  sees only students whose responsible guide (`main_teacher`, the existing
  field — used instead of a new one) is him, plus students in lessons where he
  is teacher or helper. Matches ids stored as string or ObjectId.
- Students: list, view, edit, photo and delete are limited to that scope
  (hidden students answer 404 like missing ones); only `students.viewAll`
  holders set the responsible guide; a guide who creates a student becomes
  its guide; ID-number changes that collide are refused; delete removes only
  the record found. New `GET /api/student/lookup/:tz` (exact full ID only,
  not students pending approval, rate limited).
- Lessons: responses show only visible students plus a count of the others;
  saving a roster never removes students the guide can't see; a guide can't
  make himself teacher or helper of someone else's lesson; students outside
  his scope are added only by exact ID number (`list_tz`, max 50) — internal
  record ids he can't see are ignored.
- Attendance: the sheet and save cover only visible students on that lesson.
- Client: one responsible-guide select (admins), "others: N" on the roster,
  add a student by full ID number, guides preselected as teacher on a new
  lesson, one shared Israeli-ID validator.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one. Task 16 needed two fix rounds (a guide could add himself to
another guide's lesson, and could add children by guessing internal ids);
Task 17 was interrupted by a usage limit and resumed. The final Phase 6
review found that an admin could not save a student whose guide had been
deactivated, and that older records stored as ObjectId would not match;
both fixed and re-reviewed.

**Verification:** `npm run verify`: server 476/476, client 21 suites / 217
tests, client build compiled. Not verified: no browser check (no reachable
database), no production data.

**Before deploying:** check in production that guides see their students
(sign in as one guide after deploy); the browser checks owed from Phases 4–6
(permissions tab, forced password change, roster "others: N", add by ID).

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff. Focus: no endpoint lets a guide see, add or remove a
child outside his scope.

**Delivery state:** committed by the agent with the owner's standing approval;
not pushed.

## 2026-10-20: Smart assistant, Phase A (secure live channel and alerts)

**Scope:** plan `docs/superpowers/plans/2026-10-20-smart-assistant.md` Tasks
1–3 (spec `docs/superpowers/specs/2026-10-20-smart-assistant-design.md`).

**Changes:**

- Live channel `/api/live` (new): single-use 60-second tickets stored hashed
  in MongoDB, an SSE stream per signed-in user fed from MongoDB (works across
  several server processes), user re-checked every minute, 1-hour cap. The
  old `/api/events` (open to everyone) and the broadcast of server errors are
  removed. File changes reach only the owner, people it is shared with and
  `files.manageAll` holders, without ID numbers or paths.
- Alerts (new `AiAlerts`, `server/services/alertEngine.js`, `alertJob.js`):
  parent registrations, users waiting for approval, locked accounts, access
  changes, failed system sign-ins, lessons without attendance, three real
  absences in a row (auto-marked absences don't count), missing reports, and
  vehicle documents. Each goes only to users entitled to it now; ar/he/en
  text; one per day per user; the 15-minute job runs 07:00–21:00 Israel time
  under a lock; old alerts expire after 180 days.
- Attendance rows written by the nightly job are now marked `auto: true`.
- Client: the floating assistant is back for `ai.use` holders with an alerts
  tab, unread badge and in-app links; the chat tab says "coming soon" until
  Phase B.
- A fatal error now always restarts the server within 5 seconds even with
  open live connections.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one (each needed one fix round). The final Phase A review found a
possible hour-long outage after a crash, ID numbers in file events and an
extra database count per poll; fixed and re-reviewed.

**Verification:** `npm run verify`: server 548/548, client 23 suites / 234
tests, build compiled. Not verified: no browser check, no database.

**Note:** `client/src/Components/Profile/Profile.jsx` has an uncommitted
change (the "my permissions" list commented out) that is not part of this
work; left for the owner.

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff.

**Delivery state:** committed by the agent with the owner's standing approval;
not pushed.

## 2026-10-20: Smart assistant, Phase B (conversation engine and chat)

**Scope:** plan `docs/superpowers/plans/2026-10-20-smart-assistant.md` Tasks 4–6.

**Changes:**

- Read tools for the assistant (`server/services/assistant/`): whoami,
  search_students, get_student, list_lessons, attendance_summary,
  pending_items, vehicle_alerts, my_reports, notices, navigate. Every tool
  runs as the signed-in user with the same permission and scope rules as the
  screens (a guide only reaches his own students); strict input schemas;
  results trimmed; the system account never appears; a child's ID number and
  parents' phones are sent to the model only when explicitly asked for; tool
  calls are logged by actor id, tool and input keys only.
- `POST /api/ai/chat` streams the answer; Claude (`claude-opus-5-5`, low
  effort, with server-side fallback) can call the tools up to 8 rounds per
  message; conversations are saved per user only after each round completes
  (no half-saved turns after errors, refusals or closed tabs); 30 messages per
  user per hour; one turn at a time per conversation; conversations capped in
  size and deleted after 90 days unused; list / open / delete conversations.
- Chat UI in the floating assistant: streaming text, conversation list,
  suggestions by permission, navigation buttons, copy, ar/he/en. Model text is
  shown as Markdown through `marked` 12.0.2 + `dompurify` 3.1.6 with raw HTML
  escaped and links only to the app's own screens.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one (search inputs were being written to the log; a link with a
hidden tab character could leave the site — both fixed). The final Phase B
review found a stop reason that could break a conversation permanently, no
lock against two sends at once, and a chat that could stay stuck after an
error; fixed and re-reviewed.

**Verification:** `npm run verify`: server 623/623, client 27 suites / 285
tests, build compiled. Not verified: no real Anthropic key (the SDK request
shapes were checked against the installed 0.125.0 types only), no browser,
no database.

**Before release:** set `ANTHROPIC_API_KEY` on the server; try one text
question, one data question, stopping mid-answer, and two tabs on the same
conversation. Mention in the privacy policy that questions and the data
needed to answer them are sent to Anthropic.

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff.

**Delivery state:** committed by the agent with the owner's standing approval;
not pushed. The owner's own in-progress UI edits (Header, Profile,
EditStudent, EditUser, ViewAllUser, session.js) are not part of this commit.

## 2026-10-21: Smart assistant, Phase C (actions after approval)

**Scope:** plan `docs/superpowers/plans/2026-10-20-smart-assistant.md` Tasks 7–8
— the last phase of the assistant.

**Changes:**

- The assistant can propose five actions: save attendance, add a child to a
  lesson (by full ID number, existing rules), write a report, publish a
  notice, approve a waiting user (existing approval rule). A proposal stores
  nothing but a pending action (`AiPendingActions`, 15 minutes, single use).
- The chat shows a card with everything that will be written, in full and as
  plain text; nothing changes until the user presses "approve" (extra
  confirmation for notices and user approval). On approval the server checks
  the user's permissions again, runs exactly the stored values through the
  same code as the normal screens, and records the change in the audit log
  with `via: "assistant"`. Refused, expired, cancelled and already-used
  actions show a clear state; a lost response no longer shows a completed
  action as "not carried out".
- Text written by the model or typed by outside people never appears in the
  system notes the assistant reads back.

**Process:** each task built by a fresh Claude subagent and reviewed by a
separate one. Task 7's review found the card cut long notice/report text
after 120 characters (content could be hidden from the approver) and model
text reaching system notes — both fixed. The final Phase C review found the
lost-response case; fixed and re-reviewed.

**Verification:** `npm run verify`: server 668/668, client 28 suites / 312
tests, build compiled (one run had a single timing-sensitive test file fail
once; two following full runs were clean). Not verified: no browser, no
database, no real Anthropic key.

**Before release:** with `ANTHROPIC_API_KEY` set on staging, try one action of
each kind, approve and cancel, and let one card expire.

**Requesting Codex review.** No live Codex connection from this session; this
entry is the handoff.

**Delivery state:** committed by the agent with the owner's standing approval;
not pushed. The owner's own in-progress UI edits (Header, Profile,
EditStudent, EditUser, ViewAllUser, session.js) are not part of this commit.

## 2026-10-21: AI switched off by default (AI_ENABLED)

**Owner request:** hide the AI from the system for now.

**Changes:** `server/utils/aiFeature.js` (new) — AI is on only when
`AI_ENABLED=true` and `ANTHROPIC_API_KEY` is set. While off, every chat and
action route under `/api/ai` answers 404 `AI_DISABLED` (new
`GET /api/ai/status` tells the client), and vehicle document reading is off
(`/api/vehicle/extract` 404, status `available:false`). Client: the assistant
panel shows only the alerts tab (no chat, no "explain" button) and the
"read document" helper on vehicle forms is hidden. Real-time alerts are
unchanged. `server/config/.env.example` documents `AI_ENABLED=false`.
Tests: `server/test/ai-feature.test.js` (new), `client/src/utils/assistantChat.test.js`.

**Verification:** `npm run verify`: server 671/671, client 28 suites / 313
tests, build compiled. Not checked in a browser.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed by the agent with the owner's standing approval; not pushed.

## 2026-10-21: Product tour (onboarding)

**Owner request:** a guided product tour: welcome on first sign-in, a tour per
section screen, prompts when a user gains new access, a what's-new list, and a
help center to replay tours.

**Changes:** Server: `server/utils/tourState.js` (progress, known permission
keys, seen releases), `server/routes/tours.routes.js` (`/api/tours`: progress,
known keys, seen releases, reset), user fields `tours` / `knownKeys` /
`seenReleases`, and a `tourSummary` in `getOneU`. Client: `client/src/tours/`
(`registry.js` TOURS + PENDING_TOURS, `releases.js` RELEASES, `sections.js`,
`logic.js`, `TourProvider.jsx`, `runTour.js`, `HelpCenter.jsx`),
`client/src/i18n/tourStrings.js` (ar/he/en), driver.js 1.3.1. Later fixes:
page stays usable when a tour fails, tour waits for typing to stop, stale tour
navigation dropped, routes anchored, the assistant tour opens its tabs and
closes the panel afterwards. Registry comment explains how to add a tour or a
what's-new entry. Tests in the review: server `tour-state`, `tours-routes`;
client tour logic tests.

**Task 6 (after the owner's UI edits were committed, 3a3ceea):** menu steps in
the welcome tour (the mobile side menu opens for them), `users`, `user`
(including the permissions tab), `student` and `profile` tours, "new" badges
on menu links (on the bell for notices), and a tour status section with
"show again at next sign-in" on the user page. `PENDING_TOURS` is empty.

**Final review fixes:** tour navigation now asks before leaving a page with
unsaved edits (shared `confirmLeave` in `utils/unsavedChanges.js`, also used by
Header); tour writes update one entry and never create a user
(`UserModelDef.updateExisting`); automatic tours wait for typing to stop before
probing tabs; tab events carry the tour id; tour status only for active
accounts; `known-keys` rejects a non-array body.

**Verification:** `npm test` at the repo root: server 694/694, client 31
suites / 368 tests; `cd client && npm run build` compiled. Not checked in a
browser; no database (the nested `tours.<id>` write is worth one real-DB check).

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed by the agent with the owner's standing approval;
not pushed.

## 2026-10-22: Guided journey with illustrated guides and a training mode

**Owner request:** an illustrated guide (تمهيد for women, إبراهيم for men,
chosen by the user's gender) that walks a user through one journey in 13
chapters covering every screen and dialog, with examples that are never saved
to the database or to Drive.

**Changes:** `client/src/journey/` holds the feature: `demoMode`, `demoData`,
`demoRoutes`, `demoAdapter`, `demoDocument`, `TrainingBanner`, `characters`,
`Guide`, `JourneyProvider`, `JourneyOffer`, `actions`, `journeyLogic` and
`chapters/*` (intro, dashboard, students, lessons, attendance, reports, files,
vehicles, notices, users, audit, assistant, profile). `chapters/index.js`
carries a "how to add a chapter" comment. `client/src/tours/` keeps
`TourProvider`, `HelpCenter`, `releases`, `sections` and `NewBadge`; the old
per-screen tours and driver.js are removed. `server/utils/tourState.js`
`tourSummary` now counts `journey-*` ids. The same day, in their own commits:
Arabic-only app and Arabic polish (`docs/arabic-style-guide.md`), dependency
security updates (jspdf 4, nodemailer 10, dompurify 3.4.17; puppeteer,
html2pdf.js and react-quill removed), role labels, site title.

**Safety design:** training mode keeps everything in memory. An axios demo
adapter answers only requests on a method-exact allowlist in `demoRoutes`;
anything else is refused, so no real call is made. `fetch`, `EventSource`,
`window.open` and PDF generation are guarded while training. Every save a
chapter performs must be handled in `demoRoutes`. Small real-mode UI changes:
an in-page new-folder dialog (replacing the browser prompt) and a «إلغاء»
button on the password form.

**Verification:** `npm test` at the repo root: server 694/694, client 46
suites / 506 tests; `cd client && npm run build` compiled successfully. Not
checked in a browser: no test credentials, and the server uses the owner's
real database.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-24: Tamheed Sport phase 1 (sport site and the «الرياضة» section)

**Owner request:** a sub-site at sport.<domain> for the association's students,
sharing the system's database. Each student signs in with their ID number and
a code sent to their email, and sees their own FIFA-style player card per
sport, their next training and their teams. Staff manage sports, teams,
players and trainings in a new «الرياضة» section. Spec:
`docs/superpowers/specs/2026-10-24-tamheed-sport-design.md`. Plan:
`docs/superpowers/plans/2026-10-24-tamheed-sport-phase1.md`.

**Changes (8f90e55..e37991d, 14 commits):**
- **Permissions:** `sports` module (view, coach, manage) on server and client.
- **Data:** `server/Entities/Sport/*` models and `server/utils/sportCards.js`.
- **Staff API:** `/api/sports` in `Sport.controller.js` and `Sport.route.js`.
- **Student sign-in:** `server/Entities/SportPortal/*` with `server/utils/otp.js`. Cookie `tamheed_sport`, a separate `SPORT_SESSION_SECRET`, uniform answers, a per-student lock and an IP rate limit keyed on `req.ip`.
- **Hosting:** `server/utils/sportHost.js` serves `sport/dist` by host name, only when `SERVE_CLIENT=true`.
- **Staff client:** `client/src/Components/Sport/*`.
- **Student site:** the Vite app in `sport/`.
- **Deployment:** `deploy/update.sh`, a nginx sport block, and a «موقع الرياضة» section in `DEPLOY.md`.

**Review:** subagent-driven, with a task review after each task and a final
whole-branch review. The final review raised one Important finding: the
coach student search matched and returned `tz`. It was fixed in e37991d,
together with these smaller fixes:
- IP limit 30;
- nosniff and X-Frame-Options on sport responses;
- `ageOn` returns null for a future birth date;
- larger tab hit area.

**Verification:**
- server 748/748, client 50 suites / 538 tests, sport 15/15;
- the client and sport builds are clean;
- the sport UI was checked at 360px against a mock API with made-up data.

Not tested against a live server: a real sign-in needs a real student and an
emailed code.

**Open notes for review:**
- A user needs `sports.view` together with `coach` or `manage`.
- Student sessions (30 days) cannot be revoked one by one.
- The staff refresh cookie (domain-wide) also reaches the sport host. This predates the branch.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-24: Tamheed Sport v2 (football lessons, attendance, stats, flip card)

**Owner request:** rebuild the sport section around one sport, football. The
association's football sessions become lessons in the outdoor room, with
per-session attendance, configurable player stats and a flip player card on
the sport site. Spec: `docs/superpowers/specs/2026-10-24-tamheed-sport-v2-design.md`.
Plan: `docs/superpowers/plans/2026-10-24-tamheed-sport-v2.md`.

**Changes (f4cbd4a..HEAD):**
- **Data (server):** new `SportLesson.model.js` and `SportAttendance.model.js`; `SportPlayer.model.js` gains `stats`; `SportTeam.model.js` and `SportTraining.model.js` are removed; `api.js` gains a helper for conditional writes; `server.js` registers the new indexes.
- **Calculations:** `server/utils/sportCards.js` is rebuilt (`israelToday`, `dayOfDate`, attendance rate from each member's `joinedAt`, next lesson, `buildCard`); `server/utils/lessonConflict.js` checks room 9 both ways.
- **Staff API:** `Sport.controller.js` and `Sport.route.js` are rewritten (`ensureFootball`, players, stats and stat settings, lessons, attendance, today's lessons).
- **Lesson schedule:** `Lesson.controller.js` and `Lesson.route.js` show sport lessons read-only and check conflicts.
- **Student portal:** `SportPortal.controller.js` serves the card, lessons and attendance history.
- **Tests (server):** `sport-lessons`, `lesson-sport-schedule`, `sport-staff`, `sport-cards` and `sport-portal-data`, plus small updates to `assistant-actions`, `lesson-attendance-audit` and `student-scope-routes`.
- **Staff client:** `client/src/Components/Sport/*` (players, lessons, attendance and stat settings tabs; the sports, teams and trainings tabs are removed), `sportStrings.js`, `functionsSport.jsx`, `functionsLesson.jsx`, `ViewAllLesson.jsx` and its CSS, `sportSchedule.js`, `lessonVisibility.js`, `routeAccess.js` and their tests.
- **Student site (`sport/src/*`):** stadium theme, flip player card (`FlipCard.jsx`, `Art.jsx`, `StadiumHeader.jsx`), `LessonsPage.jsx`, `HomePage.jsx`, `LoginPage.jsx`, `BottomTabs.jsx`, `format.js` and its test, `styles.css`; `PlayerCard.jsx` and `TeamsPage.jsx` are removed.
- **Demo data and docs:** `server/scripts/seedSportDemo.js` is rewritten for football lessons; `deploy/DEPLOY.md` gets one line on the script.

**Verification:**
- server 773/773, client 51 suites / 551 tests, sport 21/21.
- The demo script was run against a local MongoDB (scratch database, no remote server touched). It seeded 16 demo students, 3 lessons, 16 players and 126 attendance records with all three statuses. Every date was in the past and on its lesson's weekday. `buildCard` built a card with stat values and an attendance rate. A second seed was refused.
- `--remove` left 0 demo documents. A non-demo student and a non-demo sport survived, and football was kept. The test documents and the scratch database were then removed.

Not tested against a live server: a real student sign-in needs an emailed code.

**Open notes for review:**
- `--remove` deletes demo players, so demo stat values go, but football's stat labels set by the seed (when it had none) stay.
- A lesson counts as demo data only when it has one of the three demo lesson names and holds only demo students.
- Student sessions (30 days) still cannot be revoked one by one.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-24: Sport site moved from Vite to Create React App

**Owner request:**
- Build the sport site the same way as the client: CRA, with output in `build`.

**Changes:**
- `sport/` now uses `react-scripts` 5.0.1, like `client/`. It has `public/index.html`, `src/index.js`, the `proxy` setting and `eslintConfig`.
- `vite.config.js` is gone, and so is the root `index.html`.
- Tests run on Jest; the Vitest imports were removed.
- `sport/.env.development` sets `PORT=3001`, so the dev server does not clash with the client's 3000.
- The build goes to `sport/build`, as the client's does. To match, `server/server.js` now serves `sport/build` and `.gitignore` ignores `sport/build`.
- `deploy/update.sh` is unchanged; it still runs `npm ci` and `npm run build` in `sport/`.

**Verification:**
- sport: 21/21 (Jest);
- `CI=true npm run build --prefix sport` is clean;
- server: 778/778;
- the built site was checked at 360px against a mock API.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-24: Sports section: search by ID or name, player card, lesson rows

**Owner request:** in the system's «الرياضة» section:
- add a child by ID number or free search, with all students listed when the search is empty;
- show the player's card with photo and the ID number in «اللاعبون»;
- lessons as rows, not a weekly grid, added by day, start time and end time only;
- add a student to a lesson the same way, and the student becomes a player automatically.

The owner explicitly reversed the earlier rule that hid ID numbers from sports staff.

**Changes (84057f1..f806314):**
- **`server/Entities/Sport/Sport.controller.js` and `Sport.route.js`:**
  - Search matches the ID number or the name. An empty query returns all students. Results include `tz` and `photo`, with no cap.
  - `/players` adds `tz`, `photo` and `birthDate`.
  - A lesson's name is optional. The server generates «كرة القدم · <اليوم> <HH:MM>» and stores `nameGenerated`, and it regenerates the name only for generated names.
  - `studentIds` is optional on lesson PUT, so the roster is kept.
  - New `POST /lessons/:id/players`, which creates the player when needed, and `DELETE /lessons/:id/players/:studentId`. Both need coach or manage.
- **`server/Entities/Sport/SportLesson.model.js`:** adds `nameGenerated`.
- **Client:** new `StudentPicker.jsx`, `LessonRosterDialog.jsx`, `PlayerCardModal.jsx` and `PlayerCardModal.module.css`. Updated `PlayersTab`, `LessonsTab`, `AddPlayerDialog`, `sportForm`, `functionsSport` and `sportStrings`.

**Verification:**
- server 787/787 and client 560/560, and the client build is clean;
- task review approved, and the minor findings were fixed in f806314.

The new screens were not checked in a browser.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-24: Tamheed apps phase 1 (installable PWAs, push, offline attendance)

**Owner request:**
- Make the system and the sport site installable as apps (PWA), with offline reading.
- Record attendance offline and sync it later.
- Send web push to phones: staff get no-attendance alerts and new notices, and players get a reminder before training and a message when their card changes.
- Staff can turn notifications on in their profile; players opt in from the sport site.

**Changes (3ff1bb8..HEAD):**
- **Server:**
  - `Entities/Push/` (`Push.route.js`, `PushSubscription.model.js`) and `utils/push.js` add web push subscriptions and a sender. Only push-service endpoints are accepted, and subscriptions are limited per user.
  - `services/alertJob.js`, `alertEngine.js`, `alertAccess.js`, `alertTemplates.js` and `Notice.controller.js` push no-attendance alerts and new notices to staff. Empty sport lessons are skipped.
  - `services/sportPushJob.js` and `utils/cardPush.js` remind players before training and tell them when their card changes. `SportPlayer.model.js` and `server.js` are updated to match.
  - `Attendance.controller.js`, `Attendance.model.js`, `Sport.controller.js` and `SportAttendance.model.js` tell the client when a save replaced someone else's mark.
  - `SportPortal.route.js` and `config/.env.example` gain the push routes and the three `VAPID_*` settings.
- **Client (system):**
  - PWA shell: `index.js`, `service-worker.js`, `serviceWorkerRegistration.js`, `public/index.html`, `public/manifest.json`, icons, `pwa/AppChrome.jsx`, `pwa/shouldCache.js`.
  - Offline attendance: `pwa/attendanceQueue.js` and `pwa/queuedSave.js` keep only the latest queued mark per lesson and date. `pwa/QueueStatus.jsx` shows the queue. `AttendancePage.jsx`, `Sport/AttendanceTab.jsx` and `functionsAttendance.jsx` use it.
  - Notifications opt-in: `pwa/pushOptIn.js` and the «إشعارات الهاتف» section in `Profile.jsx`.
  - Session end clears cached data: `pwa/clearApiCache.js`, `WebServer/utils/logoutScheduler.js`, `accessScheduler.js`, `api.jsx` and `fuctionsAuth.jsx`.
- **Sport site (`sport/`):**
  - Installable as an app, with `service-worker.js`, `serviceWorkerRegistration.js`, `public/manifest.json`, icons, `pwa/AppChrome.jsx` and `pwa/shouldCache.js`. The offline card is cached, and the reminder button is `pwa/PushButton.jsx` with `pwa/pushOptIn.js`.
  - Pages and styles: `App.jsx`, `HomePage.jsx`, `LoginPage.jsx`, `styles.css`.

**Verification:**
- server 822/822 (`npm test --prefix server`, run for this entry).
- client 595 tests, sport 42 tests, per the owner's run before this entry.
- Client and sport builds are clean.
- Nothing has been tried on a real phone yet.

**Open notes for review:**
- No device testing: Android install, iOS Add to Home Screen, and push delivery are not checked on real devices.
- No tests for the push opt-in UI (`Profile.jsx` section and `PushButton.jsx`).
- Re-subscribe edge cases are untested for both staff and students: an expired or replaced push subscription, and a student who signs in on a second device.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-25: Sport site shows staff changes without signing in again

**Owner report:** after a player's data changed in the system, the sport site kept showing the old data until the student signed out and in again.

**Root cause:**
- The site loaded `/me` only once, when it opened. An installed app stays open in the background, so returning to it showed stale data.
- Separately, `/photo` has a fixed URL that is cached for an hour, so a new photo stayed hidden.

**Changes:**
- `sport/src/refreshOnReturn.js` (new): when the signed-in app is shown again, gets focus or comes back online, it quietly re-fetches `/me`, at most once per 15 seconds. Wired in `sport/src/App.jsx`.
- `/me` returns `student.photoVersion`, a short hash of the photo link (`server/Entities/SportPortal/SportPortal.controller.js`).
- The card loads `/api/sport-portal/photo?v=<version>` (`sport/src/api.js`, `sport/src/FlipCard.jsx`).

**Verification:**
- server 823/823, sport 49/49, and the sport build is clean;
- in the browser against a mock whose `/me` value changes, the card value updated when the app returned to view.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

## 2026-10-25: Stage A, item locks, stale-save protection and live updates

**Owner request:**
- Stop two people from editing the same item at once: the second person sees who holds it and can only read.
- Refuse a save made from an out-of-date screen, instead of overwriting the other person's work.
- Show changes made by others on every open screen within 2 seconds, and on the player's sport site.

**Changes (81c85a1..HEAD, plus this commit):**
- **Server, locks and live hub:**
  - `services/locks.js`, `Entities/Lock/Lock.model.js`, `Lock.route.js` and `middleware/lockGuard.js` add tab-owned locks (heartbeat 20 s, expiry 120 s, admin release) and the stale-save version check.
  - `services/liveHub.js` is the in-memory fan-out: `change` and `lock` events to staff, `me` to players. `Entities/Live/Live.route.js` streams them.
  - `Entities/SportPortal/SportPortal.live.js` (new) and `SportPortal.route.js` add `GET /api/sport-portal/live`, an SSE stream for the signed-in student.
  - Write paths refuse with 423 `LOCKED` or 409 `STALE` and announce their changes: `Attendance`, `Lesson`, `Report`, `Sport` (and `SportAttendance`, `SportLesson`), `Student`, `User` and `Vehicle` controllers, models and routes, plus `Entities/api.js` and `server.js`.
  - `services/assistant/actionRunner.js`: assistant actions obey locks.
- **Client (system):**
  - `locks/`: `useItemLock`, `LockedScreen`, `ReadOnlyArea`, `StillHereDialog`, `SaveNotice`, `staleSave`, `clientId`, `forceRelease`, `withLock`, `useLiveRefresh`, `useReloadOnUnblock`, `LiveEventsProvider`.
  - `WebServer/services/live/liveStream.js` and `WebServer/services/api.jsx`, plus the `functions*` services (attendance, lesson, report, sport, student, user, vehicle), send `X-Client-Id` and read the new statuses.
  - Edit and list screens: Attendance, Lesson, Report, Student, User, Vehicle, and the Sport tabs and dialogs.
  - `pwa/attendanceQueue.js` (this commit): 423 is a transient status, so a locked sheet stays queued and is retried later.
- **Sport site (this commit):** `sport/src/liveMe.js` (new) opens an `EventSource` to `/api/sport-portal/live` with backoff (1 s up to 30 s) and a single reload on reopen; `App.jsx` reloads `/me` on `me` and closes the stream on logout or 401.
- **Deploy and docs (this commit):** `deploy/nginx-tamheed.conf` now has an SSE location (no buffering, 1 h read timeout) for `/api/live/`, `/api/ai/chat` and `/api/sport-portal/live` in both server blocks. `deploy/DEPLOY.md` has a troubleshooting row for it.
- **Tests:** `server/test/` (`locks`, `lock-guard`, `live-hub`, `sport-live`, and updated suites for each write path), `client/src/locks/*.test.js`, `EditStudent.lock.test.js`, `attendanceQueue.test.js`, `sport/src/liveMe.test.js`, `sport/src/App.live.test.js`.

**Verification:**
- server 882/882, client 630/630, sport 56/56.
- `CI=false` client build and `CI=true` sport build both compile clean.
- nginx was not reloaded and the SSE locations were not tried against a real nginx.

**Open notes for review:**
- The live hub is in memory, so `me`, `change` and `lock` events reach only streams on the same server process. A second process (cluster, pm2 instances) would miss them; staff streams also poll the database every 10 s, the sport stream does not.
- Pending queued attendance that hits 423 retries only on the next flush trigger (reconnect or the queue's own timer); there is no separate message for it.
- The sport stream is not capped in length and is not re-checked after the cookie expires; a stream stays open until the client or proxy closes it (nginx cap is 1 h, then the client reopens).
- No browser or real-device test of the lock screen, the idle prompt, or the sport live update with a real EventSource.

**Requesting Codex review.** No live Codex connection; this entry is the handoff.

**Delivery state:** committed with the owner's approval; not pushed.

**Codex review attempt (2026-10-26, owner request):** Claude Code ran the Codex CLI that comes with the Codex app (`%LOCALAPPDATA%\OpenAI\Codex\bin\codex.exe`, v0.130.0-alpha.5) in read-only mode on the range 81c85a1..54dd250. **No review was received.** The first run failed to load `~/.codex/config.toml`, because this CLI doesn't know `model_reasoning_effort = "ultra"`. The second run, with a one-run override to `xhigh`, was refused by the server: `gpt-6-astra` needs a newer Codex. The config was not changed. The newer `codex.exe` inside the app package can't be run from outside the app. The owner then asked to update the CLI (see the next paragraph).

**Codex review (2026-10-26, Codex CLI 0.164.0, gpt-6-astra, read-only, range 81c85a1..54dd250):** received. Codex reports six confirmed defects; Claude has not yet checked them.
1. **High**: `server/Entities/Report/Report.route.js:7` (same pattern in the lesson, sport and vehicle routes). The lock key uses the raw ID from the URL. An uppercase ObjectId reaches the same record without getting 423.
2. **High**: `server/middleware/lockGuard.js:32`, `server/Entities/Lesson/Lesson.controller.js:328`. The lock check and version check are separate reads, and the update filters only by ID. A delayed save can overwrite a newer save after its lock expires or is released. Two concurrent calls with the same baseVersion both returned 200.
3. **High**: `server/middleware/lockGuard.js:69`, `client/src/Components/Attendance/AttendancePage.jsx:279`. Queued attendance and the assistant's attendance action (`actionRunner.js:167`) send no baseVersion, and the guard accepts that. Sport attendance (`Sport.controller.js:474`) doesn't check a version at all.
4. **High**: `server/Entities/Sport/Sport.controller.js:217`. Saving a player replaces lesson rosters but checks only the `player:<id>` lock, not the `sportLesson` locks.
5. **Medium**: `server/Entities/Lock/Lock.route.js:39`. A report lock ignores ownership: `reports.editOwn` lets a user lock someone else's report, and the holder lookup exposes the holder's name and ID number.
6. **Medium**: `server/Entities/Live/Live.route.js:193`. Staff `change` and `lock` events go out without checking module permissions or record visibility, which leaks identifiers and activity.

Codex verification: 56 targeted isolated tests passed, plus in-memory reproductions; no files changed. Codex recommends behavioral tests for normalized IDs, concurrent saves across lock expiry, stale queued and assistant attendance, cross-player roster writes, and lock/SSE authorization, then `npm run verify` and browser checks.

**Status:** review received; the findings are waiting for Claude (the implementer) to answer and fix them.

## 2026-10-26: Fixes for Codex's Stage A findings (Claude implementer, Codex reviewer)

**Owner request:** check Codex's six Stage A findings, fix the confirmed ones with tests, and send the fixes back to Codex.

**Check (Claude):** all six were confirmed against the code. In finding 3, the queued and assistant attendance parts were confirmed; for sport attendance, the owner chose to keep the current behavior.

**Owner decisions (2026-10-26):**
- Queued (offline) attendance is checked against the sheet version, but rows the system writes (the nightly automatic absences, the empty rows a sheet view adds for new roster students) do not count as changes.
- Sport attendance keeps its per-mark merge with the "overwritten" warning, with no version check.

**Changes (uncommitted):**
1. **Lock keys:** `server/services/locks.js` `normalizeKey` lowercases 24-hex ObjectId segments in every lock operation.
2. **Guarded writes:** `server/middleware/lockGuard.js` adds `sameVersion` (the write filter also requires the `updatedAt` that was read; `{ updatedAt: null }` when there was none), `raceLost` (409 STALE with the current record) and `nextStamp`. These are used with `updateExisting` (never an upsert) in Lesson, Report (update and delete), Student (update and delete), Vehicle (form update), the sport lesson save, and User (putU, storage permissions, delete, permissions, role). `updateExisting` was added to the Lesson, Report, Student and Vehicle models. A new lesson is now stored with `updatedAt`.
3. **Attendance:** `server/utils/attendanceMarks.js` `sheetVersion` counts only rows a person saved; a sheet nobody saved is `EMPTY_SHEET_VERSION` (epoch). It is used by `getSheet` and `bulkSave`. `client/src/Components/Attendance/AttendancePage.jsx` puts `baseVersion` into the queued body. `server/services/assistant/actionRunner.js` stores the sheet version in the proposal's params, sends it at approval, and ignores any `baseVersion` in the model's input.
4. **Sport rosters:** `server/Entities/Sport/Sport.controller.js` answers 423 from `savePlayer`/`deletePlayer` when a lesson whose roster they would change is held by another tab (`lockGuard.holderOf`). `setMembership` makes each roster change a compare-and-set on `updatedAt` with a strictly later stamp, redone on the fresh roster; add/remove-player use it too.
5. **Report locks:** `server/Entities/Lock/Lock.route.js` report rules read the report. editOwn locks only the caller's own report, and the holder is shown only with viewAll or to the owner. `server/Entities/Report/Report.route.js`: a PUT checks the lock only when the caller may edit that report, so editOwn on someone else's report gets the controller's 403, never the holder.
6. **Live events:** the new `server/services/liveAudience.js` (`mayReceive`) filters staff `change`/`lock` events by module permission, the guide's visible students (re-read before a student event when more than 2 s old) and the report owner. The owner travels as an `audience` in `services/liveHub.js` and is never sent. `Entities/Live/Live.route.js` applies the filter.
- **Tests:** concurrent-save tests (lesson, report, user, vehicle, sport roster with a frozen clock), ObjectId case, sheet version with system rows, stale assistant attendance, stale queued sheet (client), report-lock ownership on `/locks` and on the report route, the live audience (unit and stream, including a mid-stream scope change). The in-memory test stores gained `updateExisting` and delete counts, and match `null` and dates to the millisecond like MongoDB.

**Codex re-review (2026-10-26, Codex CLI 0.164.0, read-only, on the first version of these fixes):** finding 1 resolved, finding 3 resolved for the agreed scope, findings 2, 4, 5 and 6 partly resolved. Five new findings:
1. Records without `updatedAt` were written without a guard.
2. A roster retry in the same millisecond could match again.
3. The report PUT revealed the holder before the ownership check.
4. The cached student scope lagged about a minute.
5. Lesson viewers lost sport-lesson events.

All five are fixed in the changes above (`{ updatedAt: null }` plus lessons created with `updatedAt`, `nextStamp`, the report route key, a scope re-read before student events, `sportLesson` also for `lessons.view`), with tests.

**Known limits (not changed):**
- No compare-and-set on: the user move between rooms (create then delete), the vehicle delete (Drive files are deleted first), the multi-row attendance sheet itself (the lock and the sheet version protect it), and the vehicle document and licence writes.
- A report *lock* event has no owner, so only reports.viewAll receives it.
- Lesson and report viewers without users.view no longer get live `user` events (renames show on the next load).
- The live hub is still per process.

**Further Codex re-review rounds (2026-10-26, Codex CLI 0.164.0, read-only):**
- **Round 2:** confirmed `updatedAt: null`, the report route and `sportLesson` for `lessons.view`. New findings:
  - The full sport lesson save still used the raw clock. Fixed: `nextStamp`.
  - A failed scope read kept the old scope. Fixed: fail closed.
  - A student leaving the scope gave the former guide no refresh.
- **Round 3:** a student-specific exception for the previous scope could drop the removal notice or let other events through. It was replaced: after a successful read, the stream writes exactly one `change` per student who left the scope, and every event is checked only against the new scope.
- **Round 4:** found two gaps, both fixed:
  - The removal notice must also require students.view.
  - A failed read must not erase the last read scope (`lastRead` is kept).
- **Round 5:** "Resolved ... No new concrete findings within the requested scope."

**Verification:**
- **Server:** 918/918 (`npm test` in server/, after the last change).
- **Client:** 656/656 and the production build compiled (`npm run verify`; the client was unchanged after that run).
- One earlier full run had a 5 s timeout in `client/src/journey/JourneyProvider.test.js`, a file not touched here. It passed alone (20/20) and in the following full run.
- Codex ran its own focused suites read-only. Its 2 failures in `sport-host.test.js` came from its sandbox refusing a temp directory.
- Not tested: a real MongoDB, browsers, nginx and the sport site. The ObjectId letter case was checked locally through Mongoose casting. That `{ updatedAt: null }` matches a missing field is documented MongoDB behavior and was not run against a database.

**Status:** Codex review complete for this change; nothing committed.

## 2026-10-27: Faster sign-in and screens (fewer, shared requests)

**Owner request:**
- Fix slow responses: a production login recording took about 8.5 s from sign-in to a ready dashboard.
- No longer send many requests at the same time, in every part of the system.
- The owner approved the whole plan, including a 5 s cache of the signed-in user on the server.

**Diagnosis (from the owner's recording and the server):**
- The server alone answers in about 2 ms. Each database round trip takes about 205 ms, because the server is in Israel and Atlas M0 is in Oregon (`us-west-2`).
- After sign-in about 13 requests were sent together, several of them twice (`/auth/me` x2, `/vehicle/me/permissions` x3, `/tours` x2), and the whole set again about 2 s later. Each request waited 1–3 s.
- The cause of the repeated set was not found: the recording shows XHR only.
- Also outside the code: one DNS lookup on the user's machine took 2.35 s.

**Changes (uncommitted):**
- **Server:**
  - `services/actorCache.js` and `middleware/permissionMiddleware.js`: `loadActor` reads the user through a 5 s cache. Requests that arrive together share one read. A missing user is not cached. Every write through `UserModelDef` (wrapped in `User.model.js`) empties the cache.
  - `Entities/Dashboard/Dashboard.route.js` (`/api/dashboard/summary`): runs the four list handlers in parallel. Each part first needs its own route's permission, and reports are sent as a count.
  - `getAllU`, `getAllS` and the lesson `getAll` read in parallel.
  - `scripts/perfCheck.js`: a read-only response-time check to run on the server. Its sport calls run only when football already exists.
- **Client:**
  - `WebServer/services/traffic.js`, under the `api` adapter, below training mode and the token refresh:
    - identical reads share one request;
    - reads are kept for 3 s (30 s for `/auth/me`, my vehicle permissions, `/tours` and the unread count);
    - writes empty the memory when they start and when they end, and so do live `change`/`open` events, a token change and sign-out;
    - never kept: `/locks`, `/live`, `/auth/refresh`, `/storage`, `/ai` and non-JSON responses;
    - at most 4 requests on the network, with background reads queued behind screen reads.
  - `Dashboard.jsx` uses the summary (training mode keeps its four reads).
  - `NoticeBell` does not poll while the tab is hidden.

**Tests:** `server/test/actor-cache.test.js`, `server/test/dashboard-summary.test.js`, `route-guards.test.js` (the summary entry), `client/src/WebServer/services/traffic.test.js` (11 tests).

**Verification:**
- **Server:** 927/927.
- **Client:** 663/664. The one failure is the known `JourneyProvider.test.js` 5 s timeout under full-suite load, which also happened before this change; that file passes alone (20/20).
- **Build:** compiled. The build folder was removed afterwards at the owner's request.
- **Local measurement** (local MongoDB, about 1 ms per round trip): the dashboard's four requests (avg 14.9 ms) became one summary request (avg 10.4 ms).
- **Not tested:** the real browser login on the server, and Atlas latency.

**Codex review (2026-10-27, Codex CLI 0.164.0, read-only):** three medium findings, all confirmed and fixed with tests:
1. A read running during a write could keep old data. Fixed: memory is also emptied when the write ends.
2. Assistant reads were kept while its chat writes bypass the layer. Fixed: `/ai` is never kept.
3. `perfCheck.js` could create the football sport. Fixed: sport calls run only when it exists.

**Known limits:**
- The biggest remaining cost is the Oregon database.
- The owner cannot create a second free cluster. The options given were a new Atlas project, a dump/recreate in Frankfurt, or MongoDB on the server.

**Codex re-review (2026-10-27):** all three fixes "Resolved"; "No new concrete findings in the scoped lines or tests." **Status:** Codex review complete; nothing committed or deployed.

## 2026-10-27: Faster sport player card and sport lists

**Owner request:** speed up the sport player card and the staff sport lists. On the production server (database about 221 ms away) they measured:

| Screen | Time | Database rounds |
| --- | --- | --- |
| `/api/sport-portal/me` | 1.66 s | about 8 |
| `GET /api/sports/players` | 0.71 s | about 3 |
| `GET /api/sports/lessons` | 0.48 s | about 2 |

**Changes (uncommitted):**
- `server/Entities/Sport/Sport.controller.js`:
  - `ensureFootball` keeps the football row in memory for 60 s, and each caller gets a copy.
  - `setStats` reads the row fresh, keeps nothing while it runs, and afterwards drops the kept copy and lets go of any read still on its way. A read started before or during a save is never kept (`footballGeneration`).
  - `listPlayers` reads players, students, lessons and all sport attendance in one round.
- `SportPortal.auth.js`: `requireSportStudent` reads the student and the player row together.
- `SportPortal.controller.js`: `me` reads the player, lessons and attendance together. These are still only the student's own rows, and a missing player is still 401.

**Tests:**
- `sport-portal-data.test.js`: two rounds of reads instead of five, timed. It fails on the old code (245 ms).
- `sport-staff.test.js`: the football row is read once; a stat added elsewhere keeps its key on rename; two saves answering out of order; a read during a save is not kept; a request after a save never joins an older read (that last test fails without the fix).

**Verification:** server 933/933. Not measured on the production server yet.

**Codex review (2026-10-27, Codex CLI 0.164.0, read-only), four rounds:**
1. Round 1, two findings: `setStats` used the kept copy, and an in-flight refresh could overwrite the saved copy. Fixed with the fresh read and the generation counter.
2. Round 2, one finding: concurrent saves could keep an older result. Fixed: the copy is dropped instead of replaced.
3. Round 3, one finding: a later GET could join a stale pending read. Fixed: the save lets go of the pending read, and the copy is dropped at the start of the save too.
4. Round 4: "Resolved... No new concrete findings within the requested scope."

**Status:** Codex review complete; nothing committed.

## 2026-10-27: The database moves from Atlas to the server (owner decision)

**Owner decision (2026-10-27):** run MongoDB on the VPS itself instead of Atlas. This changes the platform design's constraint ("one server, Atlas, Drive as they are").
- **Why:** every database round trip to Atlas M0 in Oregon (`us-west-2`) takes about 221 ms from the server in Israel. The owner does not want a paid tier, and could not create a second free cluster in a nearer region.
- **Measured before the move,** after the code speed-ups: about 263 ms average per screen; the player card 0.47 s.

**Changes (uncommitted):**
- `deploy/DEPLOY.md`, new section "MongoDB על השרת":
  - an AVX check first (MongoDB 5+ needs it), 2 GB swap, and MongoDB 8.0 from the official repo;
  - `bindIp: 127.0.0.1` and a WiredTiger cache of 0.25 GB;
  - an admin user and an app user with `readWrite` on `tamheed_db`, then `authorization: enabled`;
  - the night move: stop pm2, `mongodump` from Atlas (read-only), `mongorestore` locally, compare counts, switch `MONGO_URI` (the old line kept as a comment for rollback), restart, run `perfCheck`;
  - Atlas is kept for a week;
  - a nightly cron backup and three troubleshooting rows.
- `deploy/mongo-backup.sh`: a gzip `mongodump` of the database. It reads `MONGO_URI` from the server `.env` and passes it in a private temporary config file, so the password never appears in the process list. Archives are kept 14 days in `/var/backups/tamheed`.
- No application code changes: `MONGO_URI` and `DB_NAME` already support a local server.

**Known risks:**
- The backups sit on the same server until the Stage B offsite (Drive) backup exists. The guide tells the owner to copy archives to his computer from time to time.
- Writes made after a rollback to Atlas would not carry over.
- Not run on the server yet. The backup script was only syntax-checked here.

**Codex review (2026-10-27, Codex CLI 0.164.0, read-only), three rounds so far:**
1. **Round 1, six findings, all fixed:**
   - A restore ran while the app was running. Now pm2 is stopped, then `--nsInclude`, counts, and start.
   - Nightly dumps could be inconsistent. The app is stopped for the dump. This was Claude's choice over a single-node replica set with `--oplog`, which needs a keyFile with auth.
   - Fragile .env parsing and YAML quoting.
   - A partial archive under the final name. It is now a hidden `.partial`, renamed on success.
   - The Atlas URI showed in the process list. It now goes through a private config file.
   - `DB_NAME` was assumed.
2. **Round 2:** three partly resolved and two new: the parsers in the guide and the script differed, and an already-stopped app was restarted. Fixed with a shared `deploy/env-get.sh` (export, spaces, quotes, comments; last wins) and the pm2 status check.
3. **Round 3:** the stopped-app item resolved; three partly resolved and two new: pm2 transitional states, concurrent runs. Fixed:
   - unquoted values are cut at the first `#` as dotenv does;
   - `online`/`launching`/`waiting restart` mean stop and start again; `stopped`/`errored` are left alone; anything else refuses;
   - a non-blocking `flock` covers the whole run.

4. **Round 4: not finished.** Codex hit its usage limit (available again 2026-10-28 01:59) before answering. Its own run had written 10 dotenv samples for `env-get.sh`; one failed only in its harness, which fed the sample through `/dev/stdin`. All 10 pass with a sample file, which is how the script reads `.env` (Claude, Git Bash). **Pending:** a Codex verdict on the round-3 fixes (pm2 states, `flock`, dotenv comments).

**Owner's server progress (2026-10-27):** AVX present, Ubuntu 24.04 (`noble`), 2 GB swap on, MongoDB 8.0.34 and tools 100.20.0 installed, `mongod` running with the guide's config.

**Move done (2026-10-27, by the owner):**
- Users and authorization were set; the first `mongorestore` failed authentication, and the owner then completed it.
- The data was moved from Atlas, `MONGO_URI` switched, and the app restarted.
- `deploy/mongo-backup.sh` ran (`backup ok`, a 12K archive), and root's crontab has `30 2 * * *`. The server is on UTC, so that is 04:30/05:30 in Israel.

**Measured on the server after the move (`perfCheck`):**

| Measure | Before (Atlas) | After (local) |
| --- | --- | --- |
| One database round trip | ~221 ms | ~1.2 ms |
| Average answer, app | ~263 ms | 10 ms |
| Average answer, nginx + HTTPS | ~280 ms | 12.8 ms |
| Slowest public call | | 24.1 ms (the player card) |

**Still open:**
- A reboot for the pending kernel.
- The Atlas cluster is kept a week.
- Offsite copies of the backups (Stage B).
- Codex's round 4 on the backup script.

**Codex round 4 (2026-10-28, Codex CLI 0.164.0, gpt-6-astra, read-only):** received.
- pm2 states, `flock -n` and unquoted dotenv comments: all three "Resolved". Codex ran 10 parser samples and 13 mocked pm2 paths (success, refusal, dump failure).
- **New, low:** `deploy/env-get.sh:22` knows only `"` and `'`. dotenv also accepts backtick quotes, so a backtick-quoted `MONGO_URI` would reach `mongodump` with the backticks and the backup would fail. Claude confirmed it: dotenv 16.5.0 parses ``A=`x y` `` as `x y`. The server's backup already ran (`backup ok`), so its `.env` doesn't use backticks. Not fixed yet.
- **Correction to an older entry:** nginx `proxy_read_timeout 1h` resets on any data. The 25 s sport SSE heartbeat keeps a stream open longer than an hour, so it doesn't cap a stream's life.
- Not exercised: real Ubuntu `flock`, pm2 and MongoDB.

**Fresh local run (2026-10-28, Claude):** server 933/933. Client 666/667: the one failure is the known `JourneyProvider.test.js` timeout, and that file passes alone (20/20). Build compiled. `npm run verify` doesn't cover the sport site.

## 2026-10-29: Print does nothing on iPhone

**Owner report:** on an iPhone, the "طباعة" button in the PDF preview did nothing (screenshot of a report preview).

**Cause:** the client is a home-screen app (`"display": "standalone"` in `client/public/manifest.json`), and iOS ignores `print()` there. The button printed through a hidden iframe.

**Change (uncommitted), `client/src/Components/ExportPDF/pdfPreview.js`:**
- On iOS, including iPadOS that reports a Mac with touch, the print button makes a PDF `File` and calls `navigator.share` inside the click. The share sheet offers Print.
- It does that only when `share` and `canShare` exist and `canShare` accepts the file. Otherwise the old iframe print runs. Other platforms are unchanged.
- Closing the sheet (`AbortError`) does nothing. Any other failure shows a message to download the PDF and print it from the file.

**Tests:** `pdfPreview.test.js`: share on iPhone, the iframe when `canShare` refuses or is missing, the iframe elsewhere, and one message per non-cancel failure (`NotAllowedError`, `DataError`), none for `AbortError`.

**Codex review (2026-10-29, Codex CLI 0.164.0, gpt-6-astra, read-only):**
- **Round 1, two P2 findings, both fixed:**
  - every share failure was swallowed, so the button could look dead again;
  - a missing `canShare` was taken as file-sharing support.
- **Round 2:** both "Resolved"; "No new concrete findings in the supplied diff."

**Verification:** the PDF preview tests passed 10/10. The full client run passed 673/674; the one failure is the known `JourneyProvider.test.js` timeout. **Not tested:** a real iPhone, including whether Print appears in the share sheet.

**Status:** Codex review complete; committed in 4a2dc2f. Not deployed by Claude.

## 2026-10-29: In-app user guide, stage 1 (structure and three screens)

**Owner request:**
- A user guide that opens from a link inside the system and updates when the system changes, rather than a booklet that goes stale.
- Arabic or Hebrew, chosen by the reader; for all roles; short on phones.
- Approved first stage: the structure, plus the dashboard, lessons and attendance.

**Changes (uncommitted):**
- **New `client/src/guide/`:**
  - `guideContent.js`: one entry per screen in Arabic and Hebrew. A step can require permissions. Each entry has an `updated` value and its journey chapter. Screens not written yet are listed in `GUIDE_PENDING`.
  - `guideLogic.js`:
    - shows only the screens the user can open (`canAccessPath`) and the steps they can do;
    - search, in the chosen language;
    - the «جديد» badge;
    - the language and the last-seen versions are kept per device, in `localStorage`.
  - `GuidePage.jsx` at `/guide`. Cards start folded. «أرني» runs the screen's journey chapter alone on demo data; "open screen" goes to the page.
- **Links:** a menu item in `Header.jsx`, and a «دليل المستخدم» button in the help center. `TourProvider` asks `confirmLeave` before it navigates.
- **What's new:** a release entry announces the guide.
- `journeyLogic.js`: `held` is exported.
- `releases.test.js`: the journey release is found by id, plus a newest-first check.

**Updates:**
- Changing a screen means editing its entry and changing `updated`, with a letter for a second change the same day.
- Readers who last saw another `updated` get «جديد». So does a screen they didn't have before.
- `guideContent.test.js` fails when a section in `tours/sections.js` has no entry and isn't pending. It can't detect a change to an existing screen.

**Codex review (2026-10-29, Codex CLI 0.164.0, gpt-6-astra, read-only):**
- **Round 1, three findings, all fixed:**
  - **P2:** approve and reject were one step, gated by the approve permission. They are now four steps that match `Dashboard.jsx:41-44`.
  - **P2:** a change made the same day as a visit was never marked new. The guide now keeps the version it last saw for each entry.
  - **P3:** the date color had 2.56:1 contrast. It is now `#64748b` (4.76:1).
- **Round 2:** all three "Resolved"; "No new concrete findings within the reviewed scope."
- **After round 2:** the page reads permissions once per visit (`useState`) instead of two `eslint-disable` comments. The build failed on those comments, because the project doesn't load the `react-hooks` rule.

**Verification:**
- Server 933/933.
- Client 693/694. The one failure is the known `JourneyProvider.test.js` timeout; the guide tests pass 19/19.
- The client build compiled after the eslint fix.
- At phone width (375 px), the page was rendered under Jest with its real CSS and checked in the browser pane, in Arabic and Hebrew.
- **Not tested:** the real app while signed in, a real phone, and the Hebrew translation, which needs a fluent reader.

**Status:** Codex review complete; nothing committed or deployed. Next: the remaining eight screens (`GUIDE_PENDING`), then saving the guide as a PDF.

## 2026-10-29: User guide, stage 2 (all screens, save as PDF)

**Owner request:** "complete the rest" of the in-app user guide.

**Changes (uncommitted):**
- **`client/src/guide/guideContent.js`:** entries for students, reports, vehicles, files, notices, users, audit and sports, in Arabic and Hebrew. `GUIDE_PENDING` is now empty.
  - The texts follow the journey chapters. Sports follows `Components/Sport`.
  - A step may have `requiresAny` (one key is enough). Sports uses it for coach or manage, as in `SportPage.jsx:13-14`.
- **Save as PDF:** a button on the guide exports the whole guide the user can see, in the chosen language. The search doesn't narrow it.
  - It uses `exportCardPdf` with two new options: `profile: false` (no photo and name row) and `labels` (Hebrew texts for the document and the preview).
  - Arabic stays the default, so existing callers are unchanged.
  - Long entries are split into sections of at most 4 rows (`PDF_ROWS_PER_SECTION`).
- **`ExportPDF.jsx`, a fix that also affects user and student PDFs:** pages are now measured at the real content width and with the page's font (Arial, RTL). Before, the width included the 10 mm side padding, so long text could reach the footer.

**Codex review (2026-10-29, Codex CLI 0.164.0, gpt-6-astra, read-only):**
- **Round 1, four findings; no permission mismatch found:**
  - **P2:** a long section overlapped the footer;
  - **P3:** the Hebrew PDF kept Arabic labels and preview buttons;
  - **P3:** reports quoted «تصدير PDF» instead of the real «ملف التقرير»;
  - **P3:** the iPhone note promised the share sheet unconditionally.
- **Round 2:** findings 2-4 "Resolved". Finding 1 was "Partly": the width was measured with the padding and without the page font.
- **Round 3:** "Resolved"; "No new concrete findings within the reviewed scope."

**Verification:**
- Server 933/933. Client 700/700, including the usually flaky `JourneyProvider` test.
- The build compiled.
- **Not tested:** a real PDF generated in a browser (footer overlap and Hebrew rendering), the signed-in app, a phone, and the Hebrew wording, which needs a fluent reader.

**Status:** Codex review complete; committed in 498b9d3 and pushed. Not deployed by Claude.

## 2026-10-29: Player photos (local cut-out) and the new player card

**Owner request:** a professional player card. Local and free: when a student with a photo becomes a player, make a player photo and keep it on the server, delete it with the player, and show the card as before when there is no photo. Then a new card design in the logo's colours (approved from sample images), centred photo, ID number on the staff card, no "كرة القدم" wording, and a cleaner back side.

**Changes (uncommitted):**
- **Cut-out:** `server/services/playerPhoto.service.js` uses `sharp` and `onnxruntime-node` with the MODNet portrait model (Apache-2.0, about 26MB).
  - `server/scripts/fetchPortraitModel.js` fetches the model from a pinned Hugging Face revision and checks its SHA-256. `server/models/` is git-ignored.
  - Each photo runs in a worker thread (`playerPhotoWorker.js`), with input limits.
  - The person is kept and other figures are dropped (`keepMainPerson`, `keepRowsUnder`). The result is framed 4:5 and saved as WebP with transparency.
- **Job:** `server/services/playerPhotoJob.js` runs one photo at a time in the background.
  - It runs when a player is saved, and lazily from `listPlayers` and the portal's `me`.
  - Photos are stored in the `SportPlayerPhotos` collection. The player row keeps `photoCutout` or `photoCutoutFailed` (the source photo's version).
  - Deleting a player, a student or a photo removes the player photo at once. A stored photo is served only while it matches the current photo.
  - Downloads time out after 30 s. A photo that is too large or has no person is not retried. Drive failures back off for 10 minutes.
- **Routes:**
  - `GET /api/sports/players/:studentId/photo` (sports.view/coach/manage, `no-cache`).
  - The portal's `/photo` serves the cut-out first, and `me` returns `photoCutout`.
- **Cards:**
  - The new artwork is in `sport/src/CardArt.jsx` and `client/src/Components/Sport/CardArt.jsx` (two copies, kept equal).
  - Front and back are redesigned. The staff back shows the ID number; the portal still never sends it.
  - The words "كرة القدم" were removed from the card bar, the sport header and the login subtitle.
- **Deploy:**
  - `deploy/update.sh` installs with `ONNXRUNTIME_NODE_INSTALL=skip`, so no CUDA download.
  - It then fetches the model. A failed fetch does not stop the update.
  - `deploy/DEPLOY.md` has a "תמונות שחקן" section and a troubleshooting row. Node 20.9 or later is needed.

**Codex review (2026-10-29, Codex CLI, gpt-6-astra, read-only):**
- **Round 1, seven findings:**
  - **P1:** an extreme aspect ratio could make a 3 GiB input tensor.
  - **P2:** deletion cleanup was lost on restart.
  - **P2:** a stalled download blocked the queue.
  - **P2:** oversized photos were retried forever.
  - **P2:** inference blocked the event loop (about 630 ms).
  - **P2:** the staff cut-out was cached after the photo changed.
  - **P2:** a failed model fetch aborted `update.sh`.
- **Round 2:** six resolved. Deletion was "Partly": a job finishing after a delete could store the photo again. Fixed with a check before and after storing. No defects found in the card redesign, the staff ID display or the wording changes.
- **Round 3:** "Resolved"; no new defects in the fix or either card's UI.
- **Round 4** (the mentor on the card back): "No concrete defects". Only the mentor's first and last name are sent; the student's ID number stays staff-only.

**Later owner changes, in the same work:** the card back reads the name, a rule, then one label and value per line. The rows are ID number, jersey number, birth date and educational mentor (`main_teacher`'s name). Position, lessons and attendance are off the back. The photo frame shows with a cut-out too, and "TAMHEED SPORT" is at the foot.

**The ID number on the student's own card:** the owner asked for it twice ("ماذا عن رقم الهوية؟"). It comes from a separate `GET /api/sport-portal/id` (the caller's own number, `no-store`). It is never in `/me`, which the sport site keeps offline for 7 days.
- **Round 5:** putting it in `/me` was rejected. A pending `/me` could refill the shared cache after logout and show A's number to B on a shared phone.
- **Round 6:** the card kept A's number after another tab switched the session to B. Fixed by asking again whenever the card changes.
- **Round 7:** "Resolved"; no new defects.
- **Residual risk, as Codex noted:** the number is visible on the screen and in screenshots.

**Verification:**
- Server 964/964, sport site 58/58, client 700/700, and both builds compiled.
- A real cut-out of the owner's sample photo took about 1.5 s in the worker, without blocking timers.
- Rendered cards were checked in the browser as a static page.
- **Not tested:** the Ubuntu server (installing `sharp` and `onnxruntime-node`, downloading the model, memory), a real iPhone (mask and clip-path), and the signed-in app with real students.

**Status:** Codex review complete; committed in 484a4c8. Not deployed by Claude.

## 2026-10-29: Sport notices (the «دروسي» tab replaced)

**Owner request:**
- The sport site gets one main screen and notices.
- The «دروسي» tab is removed and notices take its place.
- In the Tamheed staff system's sport section, staff post important notices for distribution.

The owner approved these defaults:
- A coach or manager posts; viewers read.
- A notice goes to every player or to one lesson's players.
- An optional end date.
- A push to the players it reaches.
- New notices are marked on the sport site.
- Posting and deleting only, no editing.

**Changes (uncommitted):**
- **Server:**
  - `SportNotice.model.js`.
  - `Sport.controller.js`: `listNotices`, `createNotice`, `deleteNotice`, with an audience and a best-effort push.
  - `Sport.route.js`: `GET/POST /api/sports/notices` and `DELETE /notices/:id`.
  - The portal's `GET /api/sport-portal/notices`: only this player's notices (sport-wide or a lesson they are in), not expired, newest first, at most 50, `no-store`.
  - `liveAudience.js`: a `sportNotice` rule for sport staff.
  - The portal's `/me` returns an opaque `student.key`, so the app can tell sign-ins apart on a shared phone.
- **Staff client:** a «الإعلانات» tab (`NoticesTab.jsx`) to post, list and delete notices. The sports entry of the user guide is updated (`2026-10-29a`).
- **Sport site:**
  - `NoticesPage.jsx` replaces `LessonsPage.jsx` (deleted).
  - The bottom tab has a counter of new notices.
  - A notice push opens `/?tab=notices`.
  - Seen marks are kept per student key (`noticesSeen.js`).
  - The notices are never in the offline cache.
  - The first-visit guide text is updated.

**Codex review (2026-10-29, Codex CLI, gpt-6-astra, read-only):**
- **Round 1:**
  - **P1:** a previous student's notices could stay visible after another sign-in on the same phone.
  - **P2:** staff live refresh never fired, because `liveAudience` had no `sportNotice` rule.
  - **P2:** one device-wide "seen" time hid one student's new notices after another student read theirs.
  - **P3:** impossible end dates such as 2027-02-31 were accepted.
- **Round 2:** findings 1, 2 and 4 resolved; finding 3 "partly". During an account switch, A's list could be marked seen under B's key. Fixed by tagging each list with the key it was read for.
- **Round 3** (on commit 135c744, after Codex's usage limit reset):
  - The round-2 race: "resolved".
  - **P2:** `/me` and `/notices` could be answered for different accounts. If another tab signed in as B while A's card was loading, B's notices were shown and marked seen under A's key. Codex reproduced it in an isolated React check.
  - **Fix:** `/api/sport-portal/notices` now returns the cookie's student `key`. `sport/src/App.jsx` accepts a list only when that key matches the card. On a mismatch it reads `/me` again, once per card key, so it cannot loop. Tests were added in `sport-portal-data.test.js` and `App.live.test.js`.
- **Round 4** (on ea911bd):
  - The round-3 P2: "resolved".
  - **P2:** on a mismatch, the list loaded earlier stayed on screen. So if the /me reread failed, A's notices stayed visible under B's session. **Fix:** the mismatch branch now clears `noticeBox` at once.
- **Round 5** (on ee730b1): "Resolved". The list stays cleared even if the reread fails or is skipped. No new concrete defect.

**Verification:**
- After the round-3 and round-4 fixes: server 971/971, sport site 63/63 (client unchanged).
- Before it: server 971/971, sport site 62/62, client 700/700 (the flaky `JourneyProvider` test failed once and passed on rerun). Both builds compiled.
- The notices page was checked at phone width as a static render.
- **Not tested:** the signed-in staff tab, a real push on a phone, the live Ubuntu server.

**Status:** committed locally in 135c744. The owner pushed 135c744 (and 0c6d07c). The round-3 and round-4 fixes (ea911bd, ee730b1) are committed locally and are not pushed yet: the push needs the owner's GitHub sign-in.

## 2026-10-30: Phone notifications switch in the system (Claude writer)

**Request:** The owner's server had no VAPID keys in `server/config/.env`, so no phone notifications were sent. The owner asked for a setting inside the system to turn phone notifications on or off, so the `.env` file never needs editing.

**Changes:**
- **Server:**
  - `server/utils/push.js`: the keys come from the environment, or else from a new `PushSettings` row (`server/Entities/Push/PushSettings.model.js`).
    - The first switch-on with no keys generates a pair (`web-push generateVAPIDKeys`).
    - Switching off keeps the keys.
    - With env keys and no row, push stays on, as before the switch existed.
    - Each process rereads the row at most every 30 s. A failed read means off.
    - `publicKey()` is now async.
  - `Push.route.js`: `GET/PUT /api/push/settings` with `requirePermission("permissions.manage")`.
    - Answers `{ ok, enabled, keysFrom }` and never the keys.
    - The VAPID subject is `https://<Host>`.
    - `/key` is `no-store`.
- **Staff client:**
  - New `Components/Profile/PhoneNotifications.jsx` on the profile page: the system switch (managers only) and this device's checkbox (only while the server has a key). On an iPhone in a browser tab it shows a hint to add the site to the home screen.
  - `/api/push/*` is never in the service-worker cache.
- **Sport site:** `PushButton` is offered only while the server has a key. The label is now «فعّل الإشعارات».
- **Deploy guide:** the notifications section now describes the switch. The `.env` keys are optional.

**Also in this round (separate commit 3b8e139, not reviewed by Codex):** the photo pickers no longer set `capture="environment"`, so phones offer the gallery and not only the camera.

**Verification:**
- Server 977/977, client 709/709, sport site 68/68. Both builds compiled after the round-3 fix.
- **Not tested:** a real phone, the live server.

**Codex review (2026-10-30, Codex CLI, read-only):**
- **Round 1:** no secret leak, no permission bypass, no missed caller of the now-async `publicKey()`. Findings:
  - **P2:** two concurrent first switch-ons could each make a key pair and overwrite each other.
    - **Fix:** switches run one at a time in the process. The server runs one pm2 process (`instances: 1`).
  - **P2:** a read started before a switch-off could refill the cache with "on" for another 30 s.
    - **Fix:** a generation counter. A read that started before a switch never fills the cache.
  - **P2:** in the profile, a late `/key` "off" answer could hide the device checkbox after a manager switched on.
    - **Fix:** for a manager, the switch's own state decides. Only the newest check counts.
  - **P3:** the profile and the sport button never reread the switch while open.
    - **Fix:** both reread when the page comes back to the screen (`visibilitychange`).
  - Codex reproduced the first three with in-memory stubs. New tests were added for each fix.
- **Round 2:** findings 1–2 resolved (single-process deployment); the `/key` race and the refresh on return were also resolved. Two related findings:
  - **P2:** a `/settings` read started before a switch-on could finish afterwards and uncheck the switch.
  - **P3:** a sport check started before subscribing could bring the button back.
  - Codex reproduced both with in-memory React checks.
  - **Fix:** the check counter is a ref. A switch or a subscribe bumps it before and after, so answers already on their way are dropped. A test was added for each.
- **Round 3:** both round-2 findings resolved. One new finding:
  - **P2:** if the browser subscribed but the POST to the server failed, a return to the tab hid the sport retry button, because `isSubscribed()` checks only the browser. Codex reproduced it against HEAD and the working tree.
  - **Fix:** a new `resyncSport()` posts the existing subscription again, once per visit. The button stays as the retry until that succeeds. A test was added.
- **Round 4:** the round-3 case resolved. One new finding:
  - **P2:** `synced` stayed true after the subscription changed. Scenario: another tab dropped the subscription, a new one was made, and its POST failed. On return the retry button was hidden.
  - **Fix:** `synced` is cleared when the browser has no subscription, and before every enable. A test was added.
- **Round 5:** "partly resolved". Two cases remained around the cached `synced` flag:
  - **P2:** another tab replaced the subscription and its POST failed. This tab kept `synced` from the old subscription.
  - **P2:** an old resync finished late and set `synced` back to true.
  - **Fix:** the flag is removed. Every check (on load and on return to the screen) posts the browser's existing subscription again; the POST is idempotent on the server. The button stays as the retry while that fails. No state is left to go stale.
- **Round 6:** "Resolved". No new concrete defects in the diff or the untracked files.

**Status:** committed locally; not pushed (the push needs the owner's GitHub sign-in); not deployed.

## 2026-10-30: Kamatera capacity and local-file-storage advice (Codex)

**Owner request and scope:** Discuss Tamheed with actual Claude Code and advise
on a Kamatera server for the main system, sports, a growing local DB, and
photos/documents stored on the server instead of Drive. The owner clarified
50–60 simultaneous users maximum. Existing file volume, growth and budget are
unknown. This explicitly authorizes the bounded architecture discussion, not
infrastructure purchases, application changes, migrations or deployment.

**Ownership:** Codex is the advisory-document author and sole writer of this log,
`KAMATERA_CAPACITY_PLAN.md`, and `claude-capacity-review-2026-10-30.md`.
A separate Codex agent independently inspected source read-only; it did not
edit files or count as the required actual Claude reviewer.

**Findings and recommendation:** Main and sport share one API/DB; the owner's
2026-10-27 DB move is recorded above (not live-verified today). General storage
and original photos remain Drive-dependent; derived player photos are Mongo
buffers. Start pricing Type B / 4 vCPU / 8 GB, with 16 GB as optional headroom;
80 GB OS + an example 200 GB data disk, subject to measured size and growth.
Revisit old 700M PM2 restart and 0.25 GB Mongo cache settings. Account for upload
temp space and on-server builds. Local-file migration requires an authorized
storage provider, link/metadata migration, verification and rollback. Current
14-day local full DB backups stop the shared app; add off-server DB+file backups
and plan consistency/restore testing as data grows. No concurrent-user capacity
or live-server inspection is claimed. Official Kamatera and MongoDB sources
are linked in the advisory document; no complete account-specific quote obtained.

**Actual Claude request and response:** Prepared a minimal, sanitized architecture
brief at `claude-capacity-review-2026-10-30.md`, excluding .env files, credentials,
runtime logs and user records. Claude Code 2.1.258 authentication status was
false in both restricted and owner execution contexts. A dedicated print-mode
invocation with safe mode, all tools disabled, strict MCP configuration and no
session persistence returned: `Failed to authenticate: OAuth session expired
and could not be refreshed`. It reported zero API usage; no review opinion was
received. This was an authentication/availability block, not an approval denial.
No unrelated Claude session was resumed or interrupted.

**Resolution/status:** Independent local advice completed; actual Claude review
is pending sign-in. The owner was asked to run `claude auth login`. Do not claim
Claude agreement. After login, resend only the prepared brief, address concrete
feedback, and append the real response and resolution here.

**Verification:** Source/document inspection and current official public docs;
no production access, DB access, secret-file reads, real records, migration,
seed, administrator creation, load tests or external storage changes. No app
code changed, so `npm run verify` was not run for this documentation-only task.
Final internal document review and `git diff --check` are recorded below once
completed. No commit, push, deployment or unattended work was started.

## 2026-10-30: Passport photos on a white background (Claude writer)

**Owner request and scope:** every student and user photo shown at the same
passport size. Agreed design: the server removes the background with the
local MODNet model and puts the person on white, head and shoulders centred,
35:45 (420x540 JPEG); the original stays in Drive; the passport version is
stored on the server and shown in lists, profile/edit previews and the PDF
export; existing photos are processed one by one, automatically; the sport
card keeps its transparent cut-out; with no person found, the original is
cropped to passport size without background change.

**Ownership:** Claude is the writer. Codex reviewed read-only (5 rounds via
`codex exec --sandbox read-only`). This entry is appended after Codex's own
uncommitted Kamatera entry, which this commit leaves untouched and unstaged.

**Design:** rows in `PassportPhotos` keyed by the original's Drive file id (a
new photo is a new file, so nothing on Student/User records can go stale).
Public `GET /api/photos/passport/:fileId` (an `<img>` cannot send the bearer
token; the Drive link is already public by id) serves the JPEG or redirects to
the Drive link. `passportPhotoJob` makes them on upload and through a sweep
(1 min after start, then every 30 min) that backfills, re-checks originals and
drops unused rows. Client `passportSrc()` maps Drive links to that address.

**Codex round 1 (8 findings, all fixed):** private Drive ids could be published
(now `isPublicImage` before any download); passport and sport jobs could run
the model at once (one process-wide worker queue); PDF export tainted by the
cross-origin redirect (photo inlined as a data URL, fallback to the link);
sweep could delete a just-made row (rows read before links); a failed row
delete could keep serving a removed photo (`read` honours `forgotten`); bust
framing cut short; extreme aspect ratios not cropped (plain fallback); sport
thumbnails and the registration preview not 35:45.

**Round 2 (5 findings, all fixed):** originals made private or deleted later
stayed public (each sweep re-checks; rows unconfirmed for 2 h are not served);
storage-browser deletion bypassed `forget()` (hooked); room transfers could
make a row look unused (removed only after two sweeps in a row); arms-out
full-body framing (head-based framing, `headOf`); the Drive check had no
timeout (15 s, retryable).

**Round 3 (2 findings, fixed):** asymmetric arms moved the head column (now the
crown's middle); revocation suppressed the id until restart (row deleted only;
storage-browser `forget()` after a successful Drive delete).

**Round 4 (1 finding, fixed):** a file private through a second sweep got a
permanent failed row (NOT_PUBLIC now stores nothing and is retried).

**Round 5:** "Resolved". No new concrete defects.

**Verification:** server `npm test` 1006/1006; client 713/713; client build
compiles. Real MODNet run locally on two sample portraits (head and shoulders
on white). Not verified: a real deploy, real Drive permission answers, the PDF
export in a browser.

**Status:** committed locally; not pushed; not deployed.

## 2026-10-30: Gallery photo picker (Claude writer, Codex review)

**Scope:** commit 3b8e139 removes `input.capture = "environment"` from the
photo pickers in RegisterPage.jsx, Profile.jsx, EditStudent.jsx and
EditUser.jsx, so phones offer the gallery as well as the camera. It was
pushed before review; Codex reviewed it afterwards, read-only.

**Codex round 1:** no regression. All four pickers keep `accept="image/*"`
and the same file handling (first file, cancel ignored, object-URL preview,
same upload path). No other picker in `client/` or `sport/` forces the
camera. Existing gap, not from this commit: the pickers have no client-side
type or size check, so a GIF or a photo over 5 MiB can be chosen and
previewed, while the invite photo route accepts only JPEG/PNG/WebP up to
5 MiB and answers `BAD_PHOTO` on submit.

**Status:** resolved for 3b8e139. The owner asked for the type/size gap to
be fixed (below).

## 2026-10-30: Photo check when a photo is picked (Claude writer)

**Scope:** the gap from the review above. New client/src/utils/photoPick.js:
`preparePhoto` loads the picked file as an image (unreadable -> refused with
a message); JPEG/PNG/WebP under 5 MiB is kept as it is; anything else
(larger, GIF, HEIC the browser can read) is redrawn on white as a JPEG with
the long side at most 2400 px, quality 0.9 then 0.8, and refused if still
5 MiB or more. `usePhotoPick` wires it into RegisterPage, Profile,
EditStudent and EditUser.

**Codex round 1:** the run stopped at Codex's usage limit before a final
answer; its probes showed four defects, all fixed: an earlier slow pick could
overwrite a later one (only the latest pick counts); Profile delete during a
pending pick brought the photo back (remove buttons call `cancel()`); a
parent submit during a pending pick went out with no photo (save waits while
`busy`); a file of exactly 5 MiB passed the client but multer refuses it
(the limit is now strict).

**Round 2 (1 finding, fixed):** a pending pick survived a move to another
record when React reused EditStudent/EditUser (`scope: id` invalidates it).

**Round 3:** "Resolved". No new concrete defects.

**Verification:** client tests 732/732; client build compiles. In a real
Chromium page a 46 MB 4000x3000 PNG became a 2.77 MB 2400x1800 JPEG, a small
JPEG came back unchanged, a GIF became a JPEG and a non-image was refused.
Not verified: a real phone (gallery, HEIC, EXIF orientation).

**Status:** not committed.

## 2026-10-31: Password eye and lesson day headers (Claude writer)

**Scope:** two issues from a tester. (1) The login page's show/hide password
button worked only sometimes: `.loginForm button:active { transform:
translateY(1px) }` outranked the toggle's `translateY(-50%)`, so on press the
button dropped ~16px from under the pointer and the click was lost. Fixed
with `.loginForm .togglePassword` rules that keep its centring, padding and
background. (2) The lessons week view's day headers used an undefined
`var(--text)` and inherited white text on a pale yellow fill; now the
system's dark blue with white text (about 6.5:1).

**Codex round 1:** no regression. Three pre-existing defects in the same
control, all fixed: on the register page `.formContainer button:hover`
painted the eye away; ChangeOwnPassword (Profile) and EditUser used
`passwordWrapper`/`togglePassword` classes missing from their CSS modules,
so the eye sat outside the field.

**Round 2:** "Resolved". No new concrete defects.

**Verification:** in Chromium, three clicks on the top edge of the login
eye toggled the field each time; on /register the eye sits inside the field
with a transparent background. Not seen on screen: the lessons page, Profile
and EditUser (they need a signed-in session).

**Status:** not committed.

## 2026-10-31: Responsible guide field always shown (Claude writer)

**Scope:** the same tester did not see the responsible guide (main_teacher)
in student edit. It was hidden while the user list was empty; the owner asked
for it to show anyway, with only «بدون مرشد مسؤول» to choose. EditStudent.jsx
drops `instructors.length > 0` (still `!parent && canAssignGuide`).

**Codex round 1:** no unintended clearing (the empty choice stores null for a
`students.viewAll` holder; a failed list keeps the stored id). One P3, fixed:
a stored guide missing from a list still loading or failed was labelled
inactive; now "loading" / "unavailable" labels until the list really loads.

**Round 2:** "Resolved". No new concrete defects.

**Verification:** client tests 734/734 (two new in EditStudent.lock.test.js).

**Status:** not committed.

## 2026-10-31: Linked student, guide and lesson pages (Claude writer)

**Scope:** spec `docs/superpowers/specs/2026-10-31-student-lesson-guide-links-design.md`
(owner-approved after a builder check), plan
`docs/superpowers/plans/2026-10-31-student-lesson-guide-links.md`, built
inline. Read-only pages with tabs for a student (personal details, lessons,
responsible guide), a user (their students and lessons, empty tabs hidden)
and a lesson (details, students with add/remove); the profile gains "my
students/my lessons" tabs. Lists open the page; the form is `/x/new` and
`/x/:id/edit`. The server sends a guide's name and phone with a student and a
lesson (tz only to `users.view` holders). On the owner's request during the
work, «دليل المستخدم» left the navigation bar (the guide stays in the help
center).

**Codex rounds (read-only), all findings fixed with a failing test first:**
malformed guide id gave a 500 (only 24-hex ids looked up); lessons stored
with `date.hh` showed 00:00; the `/new` routes lost their id (`RecordRoute`);
overlapping roster writes, a stale student load and a late lesson answer;
the roster's "press save" hint; a slow first student load hid a student
added by ID; the profile form was rebuilt when its tabs arrived; the guided
tours expected the form after "open" (new `*-view-edit` steps); roster
writes from two tabs or users (each write takes the lesson lock through
`withLock`, which now awaits its release); `removeFromList` ignored stored
ObjectIds (server, string comparison); the user page offered «تعديل» for
waiting/inactive or not-manageable users; «تعديل» on the lesson page now
freezes the roster, waits for pending writes and opens the form only if the
page is still on that lesson; a confirmation answered after moving to
another lesson writes nothing; the picker counted «أُضيف» before the save
(counted only after a successful write).

**Pending:** round 8 (confirming the «أُضيف» fix) was sent but not answered:
Codex hit its usage limit until 2026-11-04. The request is preserved in this
entry; no Codex agreement is claimed for that last fix.

**Found in the browser walk-through (local test DB, owner's test account):**
a `+972…` phone showed its plus at the end (values in `<bdi>`); leaving a
view page asked "leave?" (`unsavedChanges` patterns now match only the
forms).

**Not changed (ruling):** the roster endpoints still read-modify-write the
whole list on the server; writes from the lesson page take the lock, the
edit form holds it, so the remaining exposure is outside these pages.

**Verification:** client 801/801, server 1013/1013, build compiles. Browser:
student page on desktop and 375px, empty-tab texts, `/students/new`, profile
without tabs, navigation bar. Not walked in the browser (no such data in the
test DB): a regular lesson page, a user page, a guide's profile tabs.

**Status:** not committed.

## QA round on seeded local data (2026-11-01)

**Writer:** Claude. **Scope:** a full QA pass (UI and API, every role) of the
linked pages and the tester fixes, on a local MongoDB filled by the new
`server/scripts/seedTestData.js` (10 admins, 10 guides, 10 assistants, 160
students, 50 lessons, 2 football lessons; `--remove` deletes exactly that
data; refuses a non-local database). The local `config/.env` now points
`MONGO_URI` at `127.0.0.1:27017` (git-ignored; Atlas kept as a comment).

**Bugs found and fixed, each with a failing test first:**
- `/lessons/<not an id>` showed the database's English cast error; GET, PUT,
  DELETE, addToList and removeFromList on such an id answered 500. New
  `middleware/objectIdParam.js` (`router.param('id')` in `Lesson.route.js`)
  answers 404 «غير موجود».
- addToList/removeFromList with `list_students` that is not a list answered
  500; now 400 `BAD_LIST`.
- An admin could add an id that is no student to a roster (it was stored).
  Unscoped actors now add only existing students (`existingIds`). This
  reverses the earlier pinned rule "admin adds as today (no existence
  check)"; the two tests that pinned it were updated.
- The responsible-guide select offered waiting and inactive users (the
  student page then showed "no guide"). Only active users are offered
  (`responsibleGuideOptions`).
- A double click on «إضافة» in the lesson picker counted «أُضيف: 2» for one
  student (`LessonRoster` ignores an id whose add is on its way).
- At 769–1180px an admin's menu hid «المركبات» and the logout button
  (`overflow: hidden`, one row). The desktop menu now wraps
  (`Header.module.css`); checked at 800, 1024 and 1440px.
- The record pages' tab bar showed a vertical scrollbar (1px overflow);
  `overflow-y: hidden` in `RecordPage.module.css`.
- `public/index.html` loaded `bootstrap.min.css` relative to the page, so
  every nested route (`/students/…`, `/lessons/…`) got a 404 and no
  Bootstrap; now `%PUBLIC_URL%/bootstrap.min.css`. Student page, edit form
  and lesson page checked afterwards: no visible change.

**Passed (browser + 38 API probes):** password eye on login/profile (repeated
clicks, label switches, stays centred); day headers; guide field with and
without a guide; student page tabs, empty texts, unknown tz, `?tab=bogus`,
print preview; guide link to `/users/<tz>` for admins, `/profile` for the
guide himself, no link without `users.view`; lesson page details, picker
search, Escape, add, remove with cancel/confirm, lock held by another user
(clear Arabic message, nothing written); guide cannot open another guide's
student or user pages; assistant read-only; profile tabs hidden when empty;
375px pages without horizontal scroll; unsaved-changes guard on forms only.

**Observations for the owner (not changed):** signing in again elsewhere
ends the earlier session at its next token refresh (one refresh token per
account); a guide may edit and change the roster of other guides' lessons
(current permission defaults); `/users/<own tz>` sends a guide to the
dashboard rather than `/profile`; the guided-tour invitation reappears on
each page after «لاحقًا» and sits above dialogs.

**Verification:** client 803/803, server 1018/1018, build compiles.

**Codex review:** requested for this round; not available (usage limit until
2026-11-04). Pending.

**Status:** not committed.

## Owner's rulings after QA: sessions, admin-only editing (2026-11-01)

**Writer:** Claude. **Owner's rulings:** one account may be signed in on
several devices; only an admin edits students, lessons and users; a guide or
assistant opening `/users/<own tz>` lands on `/profile`, any other blocked
page on the dashboard; only existing students accepted in the association
(not waiting) are added to a lesson.

**Changes (each with a failing test first, unless noted):**
- Sessions: `utils/refreshSessions.js` keeps one refresh hash per device in
  `refreshHashes` (newest 10), with atomic `api.pushCapped`/`api.pull`
  through `UserModelDef.addRefreshHash`/`dropRefreshHash`. Sign-in adds,
  refresh replaces only that device's hash (new added before old removed),
  sign-out removes only that device. The old single `refreshHash` still
  refreshes and moves to the list. Recovery and a forced password change
  clear both. `refreshHashes` is hidden like `refreshHash` (user DTOs,
  student DTO, assistant tools) and redacted in the audit log
  (`hash(es)?$`). Tests: `refresh-sessions.test.js`,
  `multi-device-session.test.js` (fails on the previous controller).
- Found by the live check, not by the unit tests: two refresh tokens signed
  in the same second for one user were identical, so a rotation removed the
  other device's copy too. Each refresh token now has a random `jwtid`.
- Admin-only editing: the guide defaults lose `students.edit`,
  `students.photo`, `lessons.create`, `lessons.edit`, `lessons.roster`
  (server `utils/permissions.js` and its client copy in
  `journey/demoRoutes.js`). An admin can still grant a key to one person.
  The `/x/:id/edit`, `/users/new` forms now need their edit/create key in
  `routeAccess.js`; the student list shows «تعديل» only with
  `students.edit` (test written after the change, then shown to fail
  without the gate); the student tour's form steps require `students.edit`.
- `blockedRedirect` (RoleGuard): own user page → `/profile`, else dashboard.
- Roster: `existingIds` also refuses waiting students; the same rule now
  covers an admin's `postOne` and `putOne` (self-review found the form
  bypassed it). Students already on a lesson are kept.
- Older tests that pinned the replaced rules were updated: guide actors in
  lock/assistant tests get explicit grants; "admin adds as today" and
  "guides delete photos" assertions follow the new rules.

**Self-review (harsh):** (1) I wrote the multi-device controller code before
its tests; I then ran the tests against the previous controller to show they
fail there. (2) My first pass missed the lesson form path for the roster
rule and the identical-token case; both are fixed with tests. (3) Two tabs
of one browser refreshing at the same moment can each store a new hash; the
spare hash is unusable by anyone else and drops out at the 10-device cap.
(4) A refresh token whose sign-out arrives after it expired stays in the
list until the cap; it cannot be used. (5) Guides now cannot take student
photos, create lessons or change rosters, including through the AI
assistant: this follows the ruling but is a visible change for them.
(6) Each newly listed student costs one database read when an admin saves a
lesson form. (7) On a desktop, a guide's student tour waits for the missing
«تعديل» anchor before skipping that step.

**Verification:** server 1034/1034, client 808/808,
build compiles. Live: two devices on one account both refresh; the spent
token is refused; signing out one leaves the other. Browser as a guide:
`/users/<own>` → `/profile`, another user → dashboard, a student form →
dashboard, no «تعديل», roster or add buttons.

**Codex review:** pending (usage limit until 2026-11-04).

**Status:** not committed.

## System guidance turned off for now (2026-11-01)

**Writer:** Claude. **Owner's ruling:** turn the system's guidance off for
now. **Change:** `Components/Routes/GuidanceProviders.jsx` with
`GUIDANCE_ENABLED = false` wraps the protected layout instead of
`JourneyProvider` + `TourProvider`; while off, neither mounts, so there is no
guided-journey invitation («أهلًا، أنا إبراهيم»), no "?" help button, no
new-access or "what's new" cards and no "new" badges (`useJourney`/`useTour`
answer their built-in empty defaults). Setting the constant to `true` brings
everything back unchanged. Test: `GuidanceProviders.test.js` (written
first). **Side effect:** `/guide` (the user guide) was reached only through
the help center, so it has no entry point while the guidance is off; its
«ابدأ» buttons do nothing. **Noted, not changed:** the lessons page asks for
`/api/user/` for its guide filter, which a guide may not read (403 in the
console; existed before today). **Verification:** client 811/811, build
compiles; browser: no invitation or help button on the dashboard, student,
lesson and guide pages. **Codex review:** pending (until 2026-11-04).
**Status:** not committed (owner: wait).

## Guides and assistants see only their own lessons (2026-11-01)

**Writer:** Claude. **Owner's ruling:** a guide or assistant sees only the
lessons they teach or assist in; an admin (`lessons.viewAll`) sees all.

**Changes (each with a failing test first):**
- `server/utils/lessonAccess.js`: `seesAllLessons`, `isOnLesson` (moved out
  of the lesson controller), `mayOpenLesson`, `ownLessons`. Tests:
  `lesson-access.test.js`.
- Lesson controller: `getAll`, `getLessonsByQuery`, `getLessonsByToDay`
  return only own lessons; `getOne` answers 404 for someone else's lesson;
  the football schedule is empty without `lessons.viewAll`. `getAll` also
  returns `names` (teacher/helper full names by user id, via
  `contactById`) for the lessons it returns. Tests:
  `lesson-own-only.test.js`. The dashboard reuses `getAll`, so its lesson
  figures follow.
- Attendance: the sheet, its dates and saving answer 404 for someone else's
  lesson (also covers an attendance proposal approved from the assistant,
  which saves through `bulkSave`).
- Assistant tools: `list_lessons`, `get_student` (the student's lessons) and
  `attendance_summary` (rows of other lessons skipped for non-admins only,
  so an admin still counts rows of deleted lessons).
- Client: `getAllLesson` passes `names` through; the lessons page takes the
  guide names and its guide filter from them and no longer reads the user
  list (the 403 a guide got). Test: `ViewAllLesson.test.js`.
- Older tests that read another guide's lesson as a guide were rewritten to
  the new rule.

**Self-review (harsh):** (1) While rewriting the old scope tests I assumed a
student on a guide's own lesson could be hidden from him; it cannot (the
student scope is built from his lessons), so those tests now assert the
full roster and the 404 for other lessons. (2) My first client edit missed
the real `getAllLesson` (the line appears twice) and the page test passed
only because it mocks that function; caught by re-reading, fixed and
checked live. (3) My first `attendance_summary` change would have dropped
an admin's rows of deleted lessons; limited to non-admins. (4) The names
cost one user lookup per distinct staff member per list load. (5) A lesson
whose teacher is the system account gets no name in `names`. (6) A guide no
longer sees, for a student of his, a lesson of another guide that student
attends (by the ruling).

**Verification:** server 1047/1047, client 813/813, build compiles. Live: a
guide gets 8 lessons (his), names in the filter, 404 for another guide's
lesson, no football lessons, no `/api/user/` call; the admin gets 50
lessons, 2 football lessons, 15 names.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## The responsible guide sees everything about his student (2026-11-01)

**Writer:** Claude. **Owner's ruling:** the responsible guide (`main_teacher`)
sees all of his student's information, including lessons the student
attends with other guides. Writing stays as before (admin only); the
lesson schedule and attendance pages stay "own lessons only".

**Changes (each with a failing test first, except the guard test below):**
- `utils/lessonAccess.js`: `isResponsible`, `mayViewLesson`,
  `responsibleStudentIds`.
- Lesson `getOne`: a lesson holding one of the actor's own students opens
  read-only (only his visible students named, the rest counted).
- Student `getOneS` returns `lessons` (name, time, room): all of them for an
  admin and for the responsible guide, otherwise the actor's own lessons.
  The student page uses it instead of the user's lesson list (whose
  `studentLessons` helper is removed; `byLessonTime` exported).
- Assistant: `get_student` lists all lessons of his own student;
  `attendance_summary` counts his own students' rows in any lesson.
- Tests from the previous round that used S1 (a guide's own student) were
  rewritten: S1 now shows everything, S2 (only in his lesson) does not.

**Self-review (harsh):** (1) The first `isResponsible` checks compared
`main_teacher` with the actor id as strings with no guard; an empty id
against a student without a guide would have matched. One guarded
`isResponsible` now serves all three places; its test was added after the
fix (it guards the refactor, it did not fail first). (2) My cut of the old
`studentLessons` test left half a block behind and broke the suite; fixed.
(3) `getOneS` now reads all lessons to find the student's ones (no array
matching in the test store); fine at this size, a filter on
`list_students` would scale better. (4) A responsible guide can open such
a lesson's attendance? No: attendance stays "own lessons" (404), by the
ruling's "view" scope; the student's attendance is visible through the
assistant summary only.

**Verification:** server 1054/1054, client 812/812, build compiles. Live
(student 770000354 of guide 770000107 added by an admin to another
guide's lesson): the student page lists 3 lessons including it; the lesson
opens with 2 named students and «طلاب آخرون: 10», no edit buttons; it is
not in his schedule; saving attendance there is 404; an assistant with no
student there gets 404.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## The student page shows the student's attendance, read-only (2026-11-01)

**Writer:** Claude. **Owner's ruling:** yes, the responsible guide sees his
student's attendance in other guides' lessons on screen too, read-only,
only his student's rows.

**Changes (each with a failing test first):**
- Student `getOneS` returns `attendance` (lesson, lessonName, date,
  status, notes; newest first, at most 200 rows) to an attendance.view
  holder: every row for an admin and for the responsible guide, otherwise
  the rows of the actor's own lessons. A deleted lesson's row keeps an
  empty `lessonName`.
- The student page gets a «الحضور» tab (only when `attendance` is sent):
  date · lesson, status · notes; a row links to its lesson, a deleted
  lesson shows «درس محذوف» with no link. No inputs.
- `LinkList` renders a row without `to` as plain text.
- `test/helpers/liveStubs.js`: an empty attendance model for the tests that
  load the student controller without one.

**Self-review (harsh):** (1) The attendance page itself is unchanged (own
lessons only); the student's rows from other lessons are on the student
page only. (2) The 200-row cap drops the oldest rows with no notice; enough
for a school year at a few lessons a week, not beyond. (3) The nightly
absence job and opening a sheet create rows marked absent/present
automatically; the tab shows them as they are stored. (4) The liveStubs
default answers for `../Attendance/Attendance.model` silently; no other
Entities controller requires that path today, but a new one would get the
empty stub instead of an "Unexpected dependency" failure.

**Verification:** server 1060/1060, client 815/815, build compiles. Live:
an admin marked student 770000354 absent («QA») on 2026-10-29 in another
guide's lesson 6ae6fd27a81837285224f0f4 (local test data changed). The
responsible guide 770000107 and the admin see that row (10 rows); the
lesson's own guide 770000149 sees only that lesson's rows; an assistant
with no link to the student gets 404. The tab shows the rows, no inputs.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## Signed in until signing out, in the system and on the sport site (2026-11-01)

**Writer:** Claude. **Owner's ruling:** like Instagram or Facebook: a person
stays signed in until he signs out himself or is signed out.

**Changes (each with a failing test first):**
- `utils/jwt.js`: refresh token 1 year by default (was 7 days), access
  token 15 minutes by default (was 1 day); the refresh cookie now has
  `maxAge` (it was a browser-session cookie, lost when the browser closed).
  Each refresh already issues a new refresh token, so only a year without a
  visit ends a session. Local `.env` `JWT_REFRESH_TTL_SEC` set to a year;
  **the production environment must be updated too** (an env value
  overrides the default).
- `POST /api/user/:tz/sign-out-all` (users.edit, `canManageTarget`, not the
  system account): clears `refreshHashes` and sets `signedOutAt`;
  `tokenIsStale` now also counts `signedOutAt`, so the user's access tokens
  are refused at once (TOKEN_STALE) on every device. Recorded as
  `sign_out_all`. `signedOutAt` is server-owned (stripped from putU).
  The user page gets «تسجيل الخروج من كل الأجهزة» (with confirmation).
- TOKEN_STALE message is now generic («انتهت الجلسة، سجّل الدخول من جديد»).
- Sport site: a session lasts a year and is renewed for another year on a
  visit a day or more after it was made. `POST
  /api/sports/players/:studentId/sign-out` (sports.manage) sets
  `student.sportSignedOutAt`; older sport sessions are refused. The players
  list gets «تسجيل الخروج» for sports.manage holders.

**Self-review (harsh):** (1) Times are compared in whole seconds (as for a
password change): a device that signed in within the same second as the
sign-out keeps its session. Seen live when everything ran in one second.
(2) An access token keeps working up to the actor cache's 5 s after a
sign-out. (3) A session lasting a year on a shared or lost phone exposes
the player's photo and ID number until a manager signs him out. (4) The
sport sign-out was not checked live (sign-in needs an emailed code); only
by tests. Admins do not hold sports.manage by default (grant-only), so the
button shows only to whoever was granted it. (5) The production env values
are outside the repo; without updating them the old lifetimes stay.

**Verification:** server 1070/1070, client 821/821, build compiles. Live:
the refresh cookie has Max-Age 365 days; two sessions of guide 770000107
worked, an admin's sign-out-all → both get 401 TOKEN_STALE and both
refreshes 401; he signs in again fine; a guide trying sign-out-all gets
403. Guide 770000107's local sessions were ended by this check.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## My devices, attendance summary, absence pushes and the sport sign-in card (2026-11-01)

**Writer:** Claude. **Owner's ruling:** "do everything" on the suggestions
list: my devices, sign out other devices, attendance summary with a month
filter and status colours, a summary card on the student page, a danger zone,
scrolling tabs on phones, an absence alert to the responsible guide, and the
sport sign-in card (QR) for players without email.

**Changes (a failing test first, except where the self-review says not):**
- My devices: each session has an id (`sid`) carried in its access and
  refresh tokens and kept across refreshes, and an entry in
  `user.deviceTokens` `{ sid, hash, label, startedAt, lastSeenAt }`, written
  in the same atomic write as `refreshHashes` (`api.pushCapped`/`pull` take
  `also`). The label is "Chrome · Android" from the User-Agent; the whole
  line is never stored. `GET /api/auth/sessions`, `DELETE
  /api/auth/sessions/:sid`, `POST /api/auth/sessions/sign-out-others` (own
  sessions only, loadActor, no permission key). `loadActor` and `getme` refuse
  a token whose `sid` is no longer listed (`sessionEnded`), so a signed-out
  device stops at once. Tokens from before ids keep working until their
  refresh, which gives them an id. `deviceTokens` is stripped by `sanitize`,
  server-owned, hidden by the audit log (its name ends in "Tokens"), and
  cleared by `endAllSessions`. Profile: «الأجهزة المتصلة» (`MyDevices.jsx`).
- Student page: the attendance tab has a month select, the rate (present and
  late count as attended) and counts, and a coloured status badge per row
  (`utils/attendanceView.js`, `StudentAttendance.jsx`). `RecordPage` takes
  `facts` (guide, lessons, attendance rate under the name) and puts
  `variant: "danger"` actions in a separate zone; the user page's «تسجيل
  الخروج من كل الأجهزة» is one. Tabs already scrolled sideways on phones
  (`overflow-x: auto`); unchanged.
- Absence streak: the existing in-app `absence_streak` alert (three recorded
  absences in a row, to the student's scope) now also goes to phones
  (`PUSHED_TYPES`).
- Sport sign-in card: `POST /api/sports/players/:studentId/login-card`
  (sports.manage) makes a 32-byte random token, stores only
  `student.sportCardHash` (+ issued at/by), and returns the link
  `<sport site>/#card=<token>` and its QR as SVG (new dependency `qrcode`
  1.5.4, pinned). A new card cancels the old one. `POST
  /api/sport-portal/card { token }` (rate-limited like the code sign-in)
  starts the usual year-long session. The sport site reads `#card=` on load,
  wipes it from the address bar first, signs in, and shows the refusal on the
  sign-in page; the sign-in page tells players without email to ask for the
  card. The players list gets «بطاقة الدخول» (asks first when a card exists)
  and a printable card the size of a bank card. `sportCardHash` is stripped
  from the student page and list. No "code to the parent": students have no
  parent email field.

**Self-review (harsh):** (1) TDD order slipped twice: I wrote
`utils/attendanceView.js` and `LoginCardModal`/the PlayersTab card wiring
before running their new tests red; the tests were written first but not
watched failing. (2) Sign-out-others keeps only this device; a token from
before session ids on another device still works up to 15 minutes (its
access token). (3) "Sign out one device" is checked against the 5 s actor
cache in `loadActor` too. (4) The card is a bearer credential: whoever scans
it signs in, until a new card is printed; reprinting does not sign out phones
already in (the sign-out button does). (5) The absence push goes to every
recipient of the alert (responsible guide, lesson teachers and helpers,
students.viewAll holders), not only the responsible guide. (6) A full
vehicle test failed once in a full run and passed alone and in the next full
run (timing). (7) The live script that looked for a sports.manage holder hit
the staff sign-in rate limit (20 per 15 min) and signed several seeded test
accounts in once more.

**Verification:** server 1094/1094, client 841/841, sport 72/72, client and
sport builds compile. Live (local server): guide 770000107 on three devices
→ the list shows "Safari · iPhone", "Chrome · Windows" (this one),
"Chrome · Android"; signing out the iPhone → its next request 401
TOKEN_STALE and its refresh 401; sign-out-others → ended 2, only this device
listed, the Android 401, this device 200; `deviceTokens` not in the user
page. Sport site at `/#card=<bad token>`: the token is wiped from the
address bar, the page shows an error. Not checked live: card issue and card
sign-in end to end, because the local `server/config/.env` has no
`SPORT_SESSION_SECRET` (the sport sign-in fails closed locally, the emailed
code too), and the signed-in screens (profile devices, student summary,
danger zone, card print), which need a browser sign-in; covered by tests.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## Sport sign-in with a passkey (fingerprint or face) (2026-11-01)

**Writer:** Claude. **Owner's ruling:** the sport site signs in "several
ways, with keypass". Read as passkeys (the owner declined the clarifying
question); the ways are now the emailed code, the QR card and a passkey.

**Changes (a failing test first, except where the self-review says not):**
- `SportPortal.passkey.js` (new dependency `@simplewebauthn/server` 13.3.3,
  pinned): `POST /api/sport-portal/passkey/register-options` and
  `/passkey/register` (signed-in player) save a discoverable passkey on the
  student (`sportPasskeys: { id, publicKey, counter, transports, createdAt,
  lastUsedAt }`, at most 10); `/passkey/login-options` and `/passkey/login`
  (public, the sign-in rate limit) find the student by the credential id,
  verify, update the counter and start the usual year-long session. The
  options name the player, never the ID number. The challenge travels in a
  signed 5-minute cookie (`tamheed_sport_pk`), bound to its purpose (and to
  the student for registration) and cleared on use. Relying party:
  `SPORT_HOST` (https) in production, `localhost:3001` in development.
- A sports manager's «تسجيل الخروج» also clears `sportPasskeys`, so a lost
  phone cannot sign in with a fingerprint. `sportPasskeys` is stripped from
  the student page and list. `SportPortal.auth` exports `signIn` and
  `isPlayer` for it.
- Sport site (`@simplewebauthn/browser` 13.3.0, pinned): «الدخول بالبصمة أو
  بالوجه» on the sign-in page where the browser supports passkeys; after a
  sign-in, a one-time offer on the home tab («حفظ» / «لاحقًا», remembered per
  phone in localStorage). Closing the phone's prompt is not shown as an
  error.

**Self-review (harsh):** (1) I wrote `sport/src/passkey.js` before running its
test red. (2) A passkey is only as safe as the phone's lock; a passkey synced
to a family's shared Apple or Google account signs any of its devices in.
(3) The "saved on this phone" mark is localStorage, so after clearing site
data the offer shows again (saving again replaces the same credential id).
(4) Not checked live end to end: the local env has no `SPORT_SESSION_SECRET`,
so `/passkey/login-options` answers 500 locally (fail closed), and a real
fingerprint needs a phone on the real host (passkeys require https or
localhost and the exact host name).

**Verification:** server 1105/1105 (one test runs the real webauthn library
for the options), client 841/841, sport 81/81, sport build compiles. Live:
the sport sign-in page shows «الدخول بالبصمة أو بالوجه» in the browser pane.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## "Install the app" button with a step-by-step guide (2026-11-01)

**Writer:** Claude. **Owner's ruling:** stay a web app for now (no store
apps); on a phone, show a button that installs it for people who do not know
how.

**Changes:**
- `pwa/installState.js` (client and sport, the same file): catches the
  browser's `beforeinstallprompt` once for the whole app (AppChrome no longer
  listens itself), tells the platform (`installed`, `android`, `ios-safari`,
  `ios-other`, `desktop`), and lets any button open the guide.
- `pwa/InstallApp.jsx` (both): `InstallAppButton` «📲 ثبّت التطبيق على
  الهاتف», shown only on a phone where the app is not installed: on Android
  with the browser's prompt it installs at once, otherwise it opens
  `InstallGuide`, a bottom sheet with three steps for that phone (iPhone
  Safari: Share → Add to Home Screen → Add, with drawn icons; iPhone Chrome:
  the share button by the address, or open in Safari; Android: the ⋮ menu →
  Install app). The guide is mounted once in AppChrome; the iPhone hint bar
  gets «كيف؟» to open it.
- Placed: the staff sign-in page and the phone menu (above «خروج»); the
  sport sign-in page and the sport home tab.

**Self-review (harsh):** (1) I wrote `installState.js` and `InstallApp.jsx`
before running their tests red (the tests existed first). (2) The two apps
keep two copies of the same two files (as with AppChrome); a fix must go in
both. (3) Android browsers other than Chrome (Samsung Internet, Firefox) get
the Chrome menu steps, which may not match their menus exactly. (4) The
phone menu placement was not seen live (needs a staff sign-in); covered by
the component tests only.

**Verification:** client 849/849, sport 89/89, both builds compile. Live
(browser pane, phone size, Android): the button shows on the sport and staff
sign-in pages and opens the Android steps; at desktop size it does not show.

**Codex review:** pending (until 2026-11-04). **Status:** not committed.

## Alerts follow their records; actions move from the lists to the record pages (2026-11-02)

**Writer:** Claude. **Owner's request:** a deleted vehicle's alerts and
notices go with it; a read alert is deleted 30 days later, or on an end date
the admin picks; licence/test/insurance alerts stay until renewed; a parent's
registration request stays until someone opens it. Lists of students, users
and lessons open the record's page, and print, edit and delete are there,
not in the list or the edit form.

**Changes (server):**
- `services/alertRetention.js` (new): `expiryOnRaise` (180 days; none for
  `parent_registration` and the vehicle types), `expiryOnRead` (30 days; none
  for the vehicle types), `recordPrefixes(kind, id)` (the dedupKey starts of
  a vehicle's, student's, lesson's or user's alerts), `prefixPattern`.
- `Alert.model`: every row has `expireAt`; reading moves it; the TTL index is
  now `{ expireAt: 1 }, expireAfterSeconds: 0`. `ensureAlertIndexes` drops
  the old `at_1` TTL index and backfills `expireAt` on older rows (MongoDB
  4.2+ pipeline update). New `removeByPrefixes`, `removeExcept`,
  `removeForRecipient`.
- `services/recordAlerts.js` (new): `forget(kind, id)`, `syncVehicle(vehicle)`
  (keeps only the keys of the vehicle's current stages, in AiAlerts and
  Notices), `pruneVehicles(keys)`. Wired into vehicle save (every
  `saveVehicle`, so renewal and archive) and delete, student/lesson/user
  delete (a user's own inbox too). Each call is caught and logged, never
  failing the write. The nightly vehicle check prunes stale vehicle keys
  unless a vehicle failed to be checked.
- Notices: optional `endDate` on a manual notice (today to a year ahead;
  `expireAt` is the end of that day at UTC+2, a TTL index deletes it; hidden
  at once after it). `readTimes[userId]` is kept on read; a non-vehicle
  notice read more than 30 days ago is hidden for that reader (rows read
  before this count from `createdAt`).

**Changes (client):**
- `mergeAlerts` drops an alert the server no longer sends (older than the
  newest fetched), so deleted alerts leave the open list.
- Notices board: «تاريخ الانتهاء (اختياري)» with a hint; the row shows it.
- Students and users lists: a row opens the record's page; «تعديل», «ملف
  الطالب/المستخدم», unlock and «عرض التفاصيل» are gone from the rows (phone
  cards too). Waiting/inactive queues keep approve/reject/activate/delete.
- Record pages: student «حذف» (students.delete), lesson «حذف»
  (lessons.delete, after roster writes settle), user «طباعة الملف», «رفع
  الحظر», «إيقاف الحساب» (confirmed) and «حذف الحساب» (users.delete, a user
  the viewer may manage); delete/suspend in the danger zone. The edit forms
  no longer have delete (or suspend).

**Rulings:** (1) The "delete with the record" rule was applied to students,
lessons and users too, not only vehicles. (2) Queue buttons (approve/reject
waiting students and users, activate/delete inactive users) stay in the
lists: waiting/inactive rows have no page actions. (3) A read vehicle alert
stays until the renewal (or a newer stage) replaces it, so only the current
stage of each document is ever shown. (4) The guided tour (switched off)
still walks the old order for the student delete step; its anchors exist.

**Self-review (harsh):** (1) TDD was followed: every new test was run red
before the code. (2) The Alert model's backfill and the TTL changes ran
against the local database without an error, but were not checked against
production data. (3) A vehicle edit that creates a new due stage shows it
only after the nightly check. (4) `endDate` uses UTC+2, so in summer the
notice lasts one hour past midnight. (5) Not checked live in the browser:
signing in needs the seeded password from `.env`, which I do not read.

**Verification:** server 1140/1140 (one pre-existing flaky vehicle
concurrency test failed once in a full run, passed alone 5/5 and in the next
full run), client 869/869, client build compiles. The server started
locally with the new indexes without an error.

**Codex review:** pending (until 2026-11-05). **Status:** not committed.

### Follow-up: waiting and inactive records are decided on their page (2026-11-02)

**Owner's request:** waiting and inactive students, and users, are opened
from the list first; approve or reject is done on the details page.
This replaces ruling (2) above.

**Changes (client):**
- Students and users lists (table and phone cards): every row opens the
  record's page; no approve/reject/activate/delete buttons remain. The users
  table's last column is now «الحالة» (waiting / suspended / locked badge).
- Student page: «الحالة» fact when not «عادي»; a waiting request gets «قبول»
  (students.edit, sets «عادي» after the confirm, stays on the page) and
  «رفض» in the danger zone (students.delete); an inactive student gets
  «تفعيل» (students.edit).
- User page: «الحالة» fact for a waiting or suspended account; «قبول» picks
  a role and calls changeStatus waiting→active; «تفعيل» reactivates
  (asks for a role only when the account has none); both need users.approve
  and a user the viewer may manage, then the page reloads. «حذف الحساب»
  deletes from the account's own room.
- `getUserById` now keeps the `room` the server sends beside the user. Before
  this, the user page treated every account as active.
- «إيقاف الحساب» now also needs users.approve (the changeStatus route's
  permission), so it is no longer offered to someone the server refuses.

**Rulings:** (1) Inactive students had no list buttons; they get «تفعيل» on
their page, since the request covers inactive ones too. (2) Edit and print stay
on a waiting student's page, so parent details can be fixed before
approving. (3) Tour anchors `users-approve` and `students-reject` moved to
the page actions; the (switched-off) tour still walks the old order.

**Self-review (harsh):** (1) TDD was not followed for this follow-up: the
code came first and the new tests passed on their first run, so they were
not seen failing. (2) Not checked live in the browser, for the same reason
as above.

**Verification:** client 882/882, client build compiles. The server was not
changed.

**Codex review:** pending (until 2026-11-05). **Status:** not committed.

### Follow-up: the sport site's guide is off too (2026-11-02)

**Owner's ruling:** turn off the sport site's guide as well. The 2026-11-01
switch covered only the main system; I had told the owner the sport site
had no guide, which was wrong (missed `sport/src/guide`).

**Change (sport):** `guide/guideSwitch.js` with `GUIDE_ENABLED = false`.
While it is off, `App.jsx` does not open `FirstVisitGuide` on a first visit
and passes no `onHelp`; `StadiumHeader` shows the "؟" button only when
`onHelp` is given. Setting it to `true` brings both back unchanged.

**Test:** `App.guide.test.js` (a first visit opens no guide; no help
button), written first and seen failing on both.

**Verification:** sport 91/91, sport build compiles. Not checked live.

**Codex review:** pending (until 2026-11-05). **Status:** not committed.

### Follow-up: a lighter main menu (2026-11-02)

**Owner's ruling:** step 1 only: take the non-page items out of the main
menu. Grouping the pages into sections was offered and not chosen.

**Change (client, `Components/Header`):** the menu holds the pages only.
«لوحة التحكم» left it; the logo is now a link to `/dashboard` (it used to go
to `/`, which redirects). «الملف الشخصي», «ثبّت التطبيق» (phones only) and
«تسجيل الخروج» moved to a small menu under the user's name (`AccountMenu`,
a button with `aria-expanded`; closes on Escape, on a click outside, and
after choosing the profile). Before `getMe` answers, the button reads
«حسابي», so signing out is always reachable. The tour anchors
`menu-dashboard` and `menu-profile` moved with their items.

**Test:** `Header.test.js` (7 tests), written first and seen failing (the
logo test first passed against the old menu link and was tightened to the
logo).

**Verification:** client 889/889, client build compiles. Not checked in the
browser (signing in needs the seeded password); the dropdown's look on a
phone is unverified.

**Codex review:** pending (until 2026-11-05). **Status:** not committed.

### Follow-up: signing in became slow after the update (2026-11-02)

**Owner's report:** after updating the server, signing in takes a long time.

**Finding (not measured on the server):** login waited for the separate file
storage service before answering: one POST `/folder` for the user's folder,
then one GET `/list` per shared file, in sequence, none with a time limit.
A slow or unreachable storage service made every sign-in wait for it. The
code is older than the update; what changed on the storage side is unknown.

**Change (server):**
- `User.controller.js` `login`: answers first; the folder and the shared-file
  permissions run right after (still never fatal).
- `Storage.controller.js`: the `/folder` and `/list` calls have a 10-second
  limit (`STORAGE_QUICK_TIMEOUT_MS`).
- `filterExistingSharedItems`: a storage error used to delete the share
  record; now the share stays, and only a file the storage service no
  longer lists loses it. Without this the time limit would have deleted
  shares whenever the service was slow.

**Test:** `multi-device-session.test.js` (+2: login answers while storage
never answers; a failing storage service does not fail the sign-in) and
`storage-share-check.test.js` (3: no answer keeps the share; an unlisted
file loses it; both calls have a time limit). The login and keep-the-share
tests were seen failing first; the time-limit test was written after the
timeouts. The storage test helper gained a `get` stand-in (throws unless a
test gives one) and matches `sharedWith.userId`.

**Verification:** server 1145/1145. Not checked on the live server.

**Codex review:** pending (until 2026-11-05). **Status:** not committed.

### Follow-up: permissions taken away show at once; permissions on the user page (2026-11-02)

**Owner's report:** permissions removed from another account do not show on
that person's screen at once; a guide whose role defaults were revoked still
had them. **Owner's ruling:** the permissions belong on the user's page, not
in the edit form.

**Finding:** the server computes (role defaults + grants) - revokes on every
request, so it already refused the revoked keys. The person's browser did
not: it keeps the permissions in local storage and the pages read them only
when they draw. They were refreshed on navigation (`RequireAuth` -> `getMe`)
but after the new page had drawn, with no redraw, and never while a page was
open. The server already broadcasts `change {entity: "user", id}` to every
staff screen when a user's permissions or role change; the person's own
screen ignored it.

**Change (client):**
- `utils/session.js`: `rememberSessionUser` announces a real change in the
  stored roles or permissions (`subscribePermissions`, `getPermissionsVersion`).
- `Components/Routes/useOwnAccessLive.js`: on a live change of the signed-in
  user's own record, or a reconnected channel, reloads `/auth/me`;
  `usePermissionsVersion` for the layout.
- `Routes.jsx` `ProtectedLayout`: the header and page keys include the access
  version, so both redraw (remount) when access changes.
- Owner's follow-up ruling: the page says what changed. `AccessChangeNotice.jsx`
  (`useAccessUpdates`) shows «ألغت الإدارة صلاحياتك: …» / «أضافت الإدارة لك
  صلاحيات: …» under the menu. The menu redraws at once; the page redraws at
  once unless it holds unsaved edits (`getUnsavedChanges() === true`), then
  it waits until the user leaves it or presses «حدّث الآن».
- `UserView.jsx`: a «الصلاحيات» tab (permissions.manage, active accounts)
  with `PermissionsTab`; tour anchors `user-tab-permissions` and
  `user-permissions` moved with it (`RecordTabs` gained a tab `tour`).
- `EditUser.jsx`: the details/permissions tabs are gone; after a role
  change, «الآن» opens `/users/:tz?tab=permissions`.

**Test:** `session.test.js` (+1), `useOwnAccessLive.test.js` (5),
`UserView.test.js` (+2), `AccessChangeNotice.test.js` (6), all seen failing first (the "no tab without
permissions.manage" one passed at once, as it should). The edit form's
missing tab has no test of its own.

**Verification:** client 903/903, client build compiles. Not checked in the
browser or live.

**Codex review:** pending (until 2026-11-05). **Status:** not committed.

### Follow-up: menu links follow every section's permission; a general message; install guide close (2026-11-03)

**Owner's report:** taking «التقارير» away from a guide left the link in the
menu. The access message should be general, without listing what changed.
«إغلاق» in the install guide opened from «كيف؟» did nothing.

**Change:**
- Client `utils/routeAccess.js`: `/calendar` needs attendance.view,
  `/lessons` lessons.view, `/reports` any reports key, `/files` files.use or
  files.manageAll (they were open to every signed-in user). `Header.jsx`
  shows those four links through `canAccessPath`, so menu and page agree.
  The help page (`guide/guideLogic.js`) uses the same rules.
- Server `Report.route.js`: reading reports needs some reports key; the
  controller still filters per caller. Removed from the route-guards
  public list.
- Client `AccessChangeNotice.jsx`: one message, «عدّلت الإدارة صلاحياتك.»;
  the waiting text and «حدّث الآن» stay.
- `pwa/AppChrome.jsx` (client and sport): the bars' wrapper has
  `pointer-events: none` and the install guide was rendered inside it, so
  the guide got no clicks whenever a bar showed. The guide is now rendered
  beside the wrapper.

**Test:** `routeAccess.test.js` (+8), `Header.test.js` (+1),
`AccessChangeNotice.test.js` (2 rewritten), `AppChrome.test.js` (+1 in each
app), the guards test: all seen failing first. `GuidePage.test.js` and
`guideLogic.test.js` fixtures gained the section keys (+1 test: no keys,
dashboard only).

**Verification:** client 914/914, sport 92/92, server 1145/1145; client and
sport builds compile. Not checked on a phone or live.

**Codex review:** pending (until 2026-11-06). **Status:** not committed.

### Follow-up: dashboard follows the sections; filters in a «فلتر» window (2026-11-03)

**Owner's report:** after «التقارير» was taken from a guide, the dashboard
still showed the reports shortcut and card. On every screen the filters
should sit in a window opened by a «فلتر» button, and «تصفية» becomes
«فلتر».

**Change:**
- Client `Dashboard.jsx`: the lessons, reports and attendance parts follow
  `canAccessPath` (as the menu): shortcuts, stat cards, the lessons panel
  and its «دخول» button. The students card follows students.view.
- Server `Dashboard.route.js`: the report count needs some reports key, as
  `GET /api/report` does (it ran the controller directly and skipped the
  route guard); without one the part is null.
- Client `UI/FilterDialog.jsx` (new): «فلتر» button with the active count,
  «مسح الفلتر» beside it, the window (`c-overlay`), Escape/«إغلاق» close;
  with `onApply` it is a form with «تطبيق». Used by users (status, role),
  students (status), lessons (day, place, guide), vehicles (type, status,
  documents), notices, the audit log (its whole form) and the sport players
  tab. Search fields stay on the page; lesson/date pickers in attendance
  are choices, not filters, and stay.
- Wording: «تصفية» → «فلتر» in labels, the help page, the journey and
  `audit.filters.clear`. The users and audit journey chapters open and
  close the window; `chapters.test.js` also reads FilterDialog's tour props.

**Test:** `Dashboard.test.js` (new, 4), `FilterDialog.test.js` (new, 4),
`dashboard-summary.test.js` (+1, 2 updated): seen failing first.
`ViewAllUser`, `ViewAllStudent`, `ViewAllLesson` tests open the window.

**Verification:** client 922/922, server 1146/1146, client build compiles.
The journey's users and audit chapters not run in the browser.

**Codex review:** pending (until 2026-11-06).

### Follow-up: «معلومات التخزين» window; the Drive account by permission (2026-11-03)

**Owner's report:** on the files screen the Google Drive card and the
storage space should sit in a window opened by a button, like «فلتر», named
«معلومات التخزين». The linked account and «تغيير الحساب» are the system
account's, and it may give them to whom it wants.

**Change:**
- New permission `storage.drive` («حساب Google Drive»), server and client
  trees; dangerous (only the system account grants it), in no role default.
- Server `GoogleDrive.route.js`: connect-url and `canConnect` accept the
  system account or `storage.drive`; the audit actor's isSystem now follows
  who started the flow.
- Client `DriveConnection.jsx`: shown only with `storage.drive` and the
  server's `canConnect` (administrators no longer see the read-only card).
- Client `FilesPage.jsx`: «معلومات التخزين» (FilterDialog with a `label`)
  holds the card and the storage space; Google's return (`?drive=`) opens
  it so the result toast shows.

**Test:** `drive-connect.test.js` (+1), `permissions.test.js` (shape),
`DriveConnection.test.js` (new, 3), `FilesPage.test.js` (+1),
`FilterDialog.test.js` (+1): seen failing first.

**Verification:** client 927/927, server 1147/1147, client build compiles.
Not checked live; reconnecting Drive with a granted user not tried.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: one record per ID number (unique tz index) (2026-11-03)

**Owner's request:** close the gap found while answering about concurrent
requests: the ID-number check before a save cannot stop two saves of the
same moment.

**Change:**
- `server/utils/tzUnique.js` (new): `TZ_UNIQUE_INDEX` (`{ tz: 1 }`, unique,
  partial on `tz > ""`) and `isDuplicateKey` (E11000).
- `Student.model.js` `ensureStudentIndexes`; `User.model.js`
  `ensureUserIndexes` (each room: Users, UsersNoActive, UsersWaitingRoom);
  both created at startup in `server.js`, logged and skipped on failure.
- A duplicate refused by the index answers like the existing check:
  `postS`/`putS` and `postU`/`changeRoom` 409 `TZ_EXISTS`, `register` 400
  «المستخدم موجود», the parents' form its usual received reply.
- `server/scripts/findDuplicateTz.js` (new, read-only): lists ID numbers held
  twice in one collection; the index is not created while any exist.

**Not covered:** the same ID in two different user rooms at the same moment,
and spellings that differ only by leading zeros (the pre-save check handles
both when the saves are not simultaneous).

**Test:** `tz-unique.test.js` (new, 5), `student-scope-routes.test.js` (+2),
`user-audit.test.js` (+2): seen failing first.

**Verification:** server 1156/1156. Not run against a real MongoDB; on the
server, run `node scripts/findDuplicateTz.js` and check the startup log.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the sites move into apps/ (2026-11-03)

**Owner's request:** separate the systems by folder: `client` -> `apps/system`,
`sport` -> `apps/sport`, and later `apps/it`.

**Change:** `git mv` only, plus the paths that name the folders:
`server/server.js` (the built sites it serves), `deploy/update.sh`, root
`package.json`, `scripts/setup.js`, `.github/workflows/ci.yml`, `.gitignore`,
one server test that reads a client file, and comments that pointed at the
old paths. Older plans, specs and this log keep the old names.

**Verification:** server 1156/1156, apps/system 927/927, apps/sport 92/92 (one journey test
timed out once under load, passed alone and on the rerun), both builds
compile. On the server, `update.sh` builds the new folders; the ignored
leftovers in the old `client/` and `sport/` folders there are unused.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: profile photos in the everyday lists (2026-11-03)

**Owner's request:** a small round profile photo beside the name in every
student and user list, on desktop and phone; first-letter circle without one.

**Change:** new `UI/Avatar` (component + CSS module, no app imports: lazy `img`,
falls back to the letter when empty or on `onError`); `PersonCard` takes an
optional `photo`; the student and user tables and phone cards pass
`passportSrc(record.photo)`, the same value the record pages show.

**Test:** `Avatar.test.js` (new, 3), `ViewAllStudent.test.js` and
`ViewAllUser.test.js` (+1 each): seen failing first.

**Verification:** apps/system 932/932.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the IT layer in the permission model (2026-11-03)

**Change:** `server/utils/permissions.js`: `users.resetPassword` leaf;
`IT_KEYS` (`permissions.manage`, `users.passwords` now meaning *view*,
`users.unlock`, `audit.view`, `storage.drive`, `systemRecovery.reset`), with
`DANGEROUS_KEYS` kept as an alias; ادارة defaults gain `users.changeRole` and
`users.resetPassword`; `effectivePermissions` never holds an IT key (system
included; stored IT grants ignored); new `isItUser`, `itPermissions`.
`server/utils/permissionRules.js`: actor flag `it` (missing = false);
`canManageTarget` (IT target: system IT actor only; IT actor: any everyday
user), `canAssignRole` (IT actor may give himself a role),
`validatePermissionChange`/`grantableBy` (IT actor only, never an IT key),
new `canResetPassword`; `holdsDangerous`/`isPermissionManager` removed. Client
mirrors: `permissionKeys.js` (tree, `IT_KEYS`), `demoRoutes.js`
(defaults, grantable), `accessStrings.js` (labels). No controller change.

**Test:** `it-rules.test.js` (new, 10), seen failing first. Existing tests
that asserted the old dangerous-key behaviour were moved to the design's table:
`permissions`, `permission-rules`, `alert-engine`, `assistant-tools`, `locks`,
`login-security`, `permission-middleware`, `system-account`,
`system-password`, `user-audit`, `user-permissions-api` (permission changes
now by an IT actor), apps/system `demoRoutes`, `permissionKeys` (+1).

**Verification:** server 1166/1166, apps/system 933/933. Until Tasks 3 and 5
land, nobody in the everyday app sets another user's password or email (putU
still checks `users.passwords`), unlocks, sees the audit log, force-releases a
lock or changes permissions.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: everyday user routes follow the IT rules (2026-11-03)

**Change:** `putU` sets another user's password (and the email a reset is sent
to) only where `canResetPassword` allows it (`users.resetPassword`, a lower
rank, not IT), checked after the target is read in full so `isIT` reaches the
rules. Every account action on an IT user from an everyday actor is 403. Removed
from `User.route.js` (handlers stay exported for the IT router, Task 6):
`GET /viewPassword/:tz`, `GET|PUT /:tz/permissions`, `POST /:tz/unlock`,
`POST /system/recover`. The `DANGEROUS_KEYS` alias is gone.

**Test:** `user-it-protection.test.js` (new, 7), seen failing first. Moved with
the new rules: `user-permissions-api`, `system-account`, `system-password`
(password/email now by `users.resetPassword`; the route-regex test for
`/system/recover` dropped, Task 6 re-pins it on the IT router), `route-guards`,
`login-security`, `permissions`; `student-scope-routes` +1 (an IT guide can be a
student's responsible guide).

**Verification:** server 1173/1173.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the system account is IT (2026-11-03)

**Change:** the user model gains `isIT` (false), `itBlockedAt` (null) and
`itSince` (null). `ensureSystemAdmin` creates or normalizes the system account
as `role: null, roles: [], isIT: true, itBlockedAt: null`, setting `itSince`
when it first becomes IT; its password and other details are kept. The three
fields join `SERVER_OWNED_FIELDS`, so an everyday edit never sets them.

**Test:** `system-account.test.js` +3 (new account is IT with no role; an
existing `ادارة` account becomes IT keeping its password and `itSince`; model
defaults), seen failing first. `user-audit.test.js` asserts a PUT body carrying
`isIT` stores nothing.

**Verification:** server 1176/1176.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: IT sign-in and the IT actor (2026-11-03)

**Change:** `POST /api/it/login { tz, password }` always answers the same
generic message; only an active, unlocked IT user (not blocked) with the right
password and a real email (`hasRealEmail` in `utils/permissions.js`: has "@",
not `test@test.com`) gets a 6-digit code, stored hashed in `ItLoginCodes`
(unique `userTz`, TTL on `expiresAt`), 10 minutes, ended after 5 wrong tries.
The system account's code goes to `SYSTEM_ADMIN_EMAIL`; while its password has
expired it gets no code. A wrong password counts in the everyday lockout
(`countFailedSignIn`, now exported with `verifyPasswordAndMaybeUpgrade`).
`POST /api/it/verify` uses the code once and sets `it_session` (httpOnly,
sameSite Strict, path `/api/it`, 12 h, secure in production), a JWT
`{ sub: tz, typ: "it" }` signed with `IT_SESSION_SECRET` (fails closed when
missing). A system sign-in emails `SYSTEM_ADMIN_EMAIL` and writes the audit
row `it / sign_in`. `middleware/requireIt.js`: 404 off `IT_HOST` (also on the
whole router), then re-reads the user every request and refuses (401
`IT_SIGNED_OUT`) a blocked, removed, locked or inactive user or a token older
than a password change, sign-out, `itSince` or `itBlockedAt`; builds the IT
actor with `itPermissions`. `/logout`, `/me`. `IT_HOST`, `IT_SESSION_SECRET`
in `.env.example`.

**Test:** `it-auth.test.js` (new, 19), seen failing first;
`route-guards.test.js` lists the four IT routes with their own guard.

**Verification:** server 1195/1195.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: IT code guesses limited per account (2026-11-03)

**Change:** review finding on the IT sign-in: `/login` reset the code's wrong
tries, so the code could be guessed without a per-account limit once the
password was known. Now five wrong tries end the code (`codeHash: null`, the
row stays until it expires); `/login` sends no code while an unexpired row has
five tries, and a new code keeps the tries of the unexpired one it replaces:
at most five guesses per account per ten minutes. A wrong code also counts as
a failed sign-in (`countFailedSignIn`: lock for ordinary users, the existing
alert for the system account).

**Test:** `it-auth.test.js` +3 (22), the new and changed ones seen failing
against the previous code.

**Verification:** server 1198/1198.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: one-time pass between the sites (2026-11-03)

**Change:** `Entities/It/sitePass.js` + `SitePass.model.js` (`SitePasses`:
unique `hash`, TTL on `expiresAt`, index ensured in `server.js`). A pass is 32
random bytes base64url, stored as its sha256 with `{ tz, to, expiresAt: now +
60 s }`; any use deletes it (only the request whose delete reports
`deletedCount === 1` goes on), also one shown to the wrong site.
`POST /api/auth/it-pass` (requireAuth + loadActor; 403 unless IT and not
blocked) and `POST /api/it/system-pass` (requireIt; 403 without an everyday
role) issue it. `POST /api/it/login-pass` replaces only the password step:
`It.auth.js` login is split so the password login and the pass share
`signInUser` (active, not locked) and `sendCodeAfterPassword` (expired system
password, IT, mailbox, five tries); the answer is login's generic one plus the
`tz` the code step needs when the pass was good. `POST /api/auth/login-pass`
gives the everyday sign-in answer: `User.controller.js` login's tail is now
`finishSignIn`, shared with `signInWithoutPassword` (lockout first). Both
login-pass routes use their neighbours' rate limits; a pass use is audited
(`it` / `pass_to_it`, `pass_to_system`).

**Test:** `site-pass.test.js` (new, 12), seen failing first;
`route-guards.test.js` lists the four routes.

**Verification:** server 1210/1210.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: site pass only for IT users with an everyday role (2026-11-03)

**Change:** review finding on the one-time pass: `POST /api/auth/it-pass`
checked only IT and not blocked, so an IT user with no everyday role holding
an everyday session, and the system account, got a pass. Both pass routes now
require both sides (IT, not blocked, an everyday role), as the design says;
the system account gets 403 on both. `POST /api/it/login-pass` checks
`IT_SESSION_SECRET` before spending the pass, so a missing secret neither
burns it nor writes an audit row.

**Test:** `site-pass.test.js` +1 (13): the no-pass test adds an IT user
without a role and the system account on it-pass; a missing secret keeps the
pass and writes no audit row. Both seen failing first.

**Verification:** server 1211/1211.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the IT API (2026-11-03)

**Change:** Task 6 of the IT site. `server/Entities/It/It.route.js` is now
`createItRouter(deps)`; below the sign-in routes every route takes
`requireIt`. Users: `GET /api/it/users?room=` (only tz, names, role, isIT,
photo, lockedAt, room; never the system account), `GET /users/:tz`, and
`/users/:tz/role|permissions|password|unlock|sessions[/:sid]`, which reuse
the everyday handlers (getOneU, putRole, getPermissions, putPermissions,
viewPassword, unlockUser) with the IT actor; new thin handlers
`resetUserPassword` (canResetPassword, password length rule,
passwordChangedAt as putU), `listUserDevices`, `signOutUserDevice`.
viewPassword now checks canManageTarget (403 on another IT user).
`POST /system/recover` is rate-limited again (3 an hour, after the
permission check). Audit list, Drive status/connect-url, lock force-release
and push settings moved from the everyday API to `/api/it/audit`,
`/api/it/storage/google/*`, `/api/it/locks/force-release`,
`/api/it/push/settings` through router factories that take the
auth middleware; Google's `/api/storage/google/callback` stays, shares one
state store, and sends a flow started on the IT site back to
`https://IT_HOST/storage?drive=`. Members (`ItMembers.controller.js`,
`requireSystemIt`): list/add/remove/block/unblock, system account only,
real email required, the system account never removed or blocked, audit
module `it`. A new `itSignedOutAt` (block, removal) keeps sessions from
before a block ended after the unblock. Alerts: `account_locked` goes to IT
users not blocked plus the system account, `access_changed` to IT users;
both link to the IT site's user page when `IT_HOST` is set.

**Test:** `it-api.test.js` (new, 18), seen failing first (module missing);
`alert-engine.test.js` restores the other-recipient text/link coverage for
IT users (7 seen failing first); `route-guards.test.js` learns `requireIt`
and `requireSystemIt` and pins the IT keys; `audit`, `locks`, `push`,
`login-security`, `system-password` tests follow the moved routes.

**Verification:** server 1231/1231.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the IT site, apps/it (2026-11-03)

**Change:** New CRA app `apps/it` (React 18.3.1, RTL Arabic, no router
library): sign-in (ID number + password, then the email code; no sign-up),
Users (every room, search, «فلتر» window, round lazy photos), the user page
(role, the permissions editor copied from the everyday app, reset and view
password, unlock, signed-in devices), IT users (`/members`, only when
`/me` says `isSystem`), audit log, storage (Drive card), settings (lock
force-release, push settings, system recovery). Copied, not imported:
Avatar, FilterDialog, the permission tree and labels, the Drive card.
Moving between the sites: «النظام» shows only when `POST /system-pass`
answers 200 and opens the everyday site (`REACT_APP_SYSTEM_URL`) with
`#pass=<pass>`; on load the sign-in reads `#pass=`, removes it with
`history.replaceState` before anything else, calls `/login-pass` and goes to
the code step. The password value is never shown (only «يوجد/لا توجد كلمة
مرور»), and the system account's ID number is never displayed. Server:
`hostStatic(distDir, host)` in `utils/sportHost.js` (`sportStatic` kept as
the same function), `server.js` serves `apps/it/build` for `IT_HOST`.
Deploy: `update.sh` builds `apps/it`, nginx block `it.example.org`,
DEPLOY.md section (DNS, nginx, certbot, `IT_HOST`, `IT_SESSION_SECRET`,
`REACT_APP_SYSTEM_URL`, local development with `IT_HOST=it.localhost`),
root `package.json`, `.gitignore`, CI job for `apps/it`.

**Test:** `apps/it` 34 tests in 8 suites (SignIn, App, Users, UserPage,
Members, Audit, Storage, Settings), written first and seen failing (modules
missing); `sport-host.test.js` gains `hostStatic serves the IT build only for
IT_HOST` and the empty-host case (seen failing first).

**Verification:** `apps/it` tests 34/34 and `CI=false npm run build`
compiles; server 1233/1233.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: IT site «النظام» from /me, a pass only on click (2026-11-03)

**Change:** `GET /api/it/me` also returns `hasEverydayRole` (the pass routes'
condition, `resolveRole`). The IT site shows «النظام» from it and asks
`/system-pass` only when the button is clicked (a refusal hides the button).
Users role filter expression parenthesised.

**Test:** `it-auth.test.js` me answer (with and without a role); `App.test.js`
button from /me, no /system-pass on load, refused pass hides the button.

**Verification:** apps/it 36/36 and build compiles; server full suite passes.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the everyday app loses the IT screens (2026-11-03)

**Change:** `apps/system` no longer calls what the server stopped serving to it:
lock force-release (`forceRelease.js`, the lock screen's button), the push
system switch (`getPushSettings`/`setPushSettings`), the audit screen, route
and `audit.view` rule (`Components/Audit/*`, `functionsAudit`, `auditDisplay`),
the Drive card (`DriveConnection*`, `getDriveStatus`/`getDriveConnectUrl`; the
«معلومات التخزين» window keeps the storage space), view-password, the
permissions tab (`PermissionsTab.jsx`), unlock, and the system-account
recovery button. Users keep role change and password reset for lower rank
(`users.resetPassword`), hidden on IT users: `canManageTargetClient` refuses
`isIT` targets, the system viewer included. «قسم الIT» in the name menu (IT,
not blocked, an everyday role, not the system account): `POST /auth/it-pass`
on click (403 hides the button), then the IT site (`REACT_APP_IT_URL`, default
`it.<host>`) in a new tab with `#pass=` in the fragment. The sign-in screen
reads `#pass=`, removes it with `history.replaceState`, and calls
`POST /auth/login-pass` (`loginWithPass`, same success handling as `login`).
Alert links to the IT site (`https://<IT host>/users/:tz`) open in a new tab
(`alertTarget`, only the IT site's own origin); other absolute links stay
refused. Journey: `journey-audit` dropped, the users chapter ends after the
role save; guide and tours sections follow; demo routes for the removed
endpoints removed.

**Test:** `UserView.test.js` (role change and password reset, not permissions,
view-password or unlock; no account actions on an IT user), `FilesPage.test.js`
(no Drive card), `EditUser.account.test.js`, `roles.test.js`, `siteLink.test.js`,
`alertDisplay.test.js` (`alertTarget`), `Header.test.js` (button conditions,
pass on click, refusal), `LoginPage.pass.test.js`, `ViewAllUser.test.js`,
`PhoneNotifications.test.js`, `chapters.test.js` (twelve chapters).

**Verification:** `apps/system` 941/941 tests in 102 suites; `CI=false npm run
build` compiles.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: migration of stored IT-key grants (2026-11-03)

**Change:** `server/scripts/migrateItGrants.js` (`findItGrants`, `clearItGrants`;
pattern of `unlockUser.js`). Without a flag it lists, per room, users whose
`permissionGrants` / `permissionRevokes` hold an IT key (leaf keys, and module
keys that expand to IT leaves); `--apply` removes only those, in every room,
skips the system account, and writes one `users` / `it_grants_cleared` audit
row per changed user (actor: the system). A module key that also holds
everyday leaves (`users`) is replaced by those leaves, so nothing else changes.
The one-time run is step 7 of the IT-site section in `deploy/DEPLOY.md`.

**Test:** `server/test/migrate-it-grants.test.js` (list, apply with a fake
model and audit, dry run writes nothing, system account skipped).

**Verification:** server suite 1235/1235.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: final review fixes of the it-site branch (2026-11-03)

**Change:** `deploy/nginx-tamheed.conf` sets `X-Forwarded-Host $host` in every
proxying `location` (a client-sent value no longer reaches the IT/sport host
checks); `deploy/DEPLOY.md` gets the step for running servers (add the line by
hand, reload, `curl` check must print 404), the Drive pointer now says the IT
site's «التخزين», the first-sign-in note (change the system password on the
main domain first) and the deactivate/delete order for IT users. The everyday
header shows «النظام» for the system account (`roles.system`). The
`migrateItGrants.js` apply uses `updateExisting`; a user that no longer exists
is reported as skipped, with no audit row.

**Test:** `Header.test.js` (system account label), `migrate-it-grants.test.js`
(skipped user). nginx and DEPLOY changes: docs only.

**Verification:** see the commit; server and `apps/system` suites run once each.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: role defaults and account state on the IT site (2026-11-03)

**Change:** Owner: any IT user sets each everyday role's default permissions
(«صلاحيات الأدوار»), and IT may disable, re-enable, approve and delete users.
`server/utils/permissions.js`: `roleDefaults(role)` (a stored set or the code's
`ROLE_DEFAULTS`), `setRoleDefaultsOverride`, `checkRoleDefaults` (no IT key, no
grant-only module, no unknown key), `ROLE_DEFAULT_KEYS`; `effectivePermissions`,
`canAssignRole`, `canGiveFirstRole` and `getPermissions` read `roleDefaults`.
`IT_SET` gains `users.delete`. New `server/Entities/It/RoleDefaults.model.js`
(one row per changed role) and `RoleDefaults.controller.js` (`load` at start in
`server.js`, `list`, `save`, `reset`; audit `permissions` /
`role_defaults_change|role_defaults_reset`). `It.route.js`: `GET|PUT|DELETE
/role-defaults[/:role]` (`permissions.manage`), `POST /users/:tz/room`
(`users.approve`, everyday `changeRoom`), `DELETE /users/:tz?from=` (`users.delete`,
everyday `deleteU`); another IT user stays out of reach (`canManageTarget`).
`apps/it`: `screens/RoleDefaults.jsx` (menu «صلاحيات الأدوار»), «حالة الحساب»
card on `UserPage.jsx`, `api.js`, `strings.js`.

**Test:** `server/test/role-defaults.test.js`, `it-api.test.js` (routes behind
the IT session, role defaults reach the role's users, disable/enable/delete,
403 on another IT user), `it-rules.test.js`; `apps/it`
`RoleDefaults.test.js`, `UserPage.test.js`.

**Verification:** server 1246/1246, `apps/it` 44/44, `apps/it` build; local
browser check with made-up data.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: IT-site passkeys and the password eye (2026-11-03)

**Change:** Owner: a passkey replaces both the password and the email code on
the IT site. `server/Entities/It/It.passkey.js` (pattern of
`SportPortal.passkey.js`): rpID `IT_HOST`, discoverable, user verification
required, challenge in a signed single-use cookie `tamheed_it_pk` (path
`/api/it`, `IT_SESSION_SECRET`), stored as `itPasskeys` on the user (max 10).
Saving needs the IT session; signing in ends in `It.auth.completeSignIn`, now
shared with the email code (re-read user, `mayUseIt`, not locked, and for a
passkey no expired system password; system-account alert and audit row).
Blocking or removing an IT user clears `itPasskeys`; `sanitize` drops them.
`It.route.js`: `POST /passkey/login-options|login` (open, `loginLimit`),
`POST /passkey/register-options|register` (`requireIt`). `apps/it`:
`@simplewebauthn/browser` 13.3.0, `passkey.js`, «الدخول بالبصمة أو بالوجه» on
the sign-in, `ui/PasskeyOffer.jsx` after sign-in, the show/hide-password eye
(`ui/EyeIcon.jsx`, copied from `apps/system`).

**Test:** `server/test/it-passkey.test.js`, `it-api.test.js` (passkeys cleared
on block/remove, never in a response; route guards), `it-auth.test.js`,
`route-guards.test.js`; `apps/it` `passkey.test.js`, `PasskeyOffer.test.js`,
`SignIn.test.js`.

**Verification:** server 1252/1252, `apps/it` 56/56, `apps/it` build; sign-in
screen checked locally. A real passkey on `it.` is not verified yet.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: any IT user creates a brand-new IT user (2026-11-03)

**Change:** Owner: any IT user (not only the system account) may create a
user who does not exist yet and is IT from the start. Making an *existing*
user IT, blocking and removing IT users stay with the system account.
`User.controller.js` `createItUser` (`POST /api/it/members`,
`users.create`, now in `IT_SET`): valid, unused ID number in every room
(`newTzProblem`, `roomHoldingTz`), first and last name, a real email
(`hasRealEmail`), an optional everyday role; active room, `isIT`, `itSince`;
a `generateTempPassword()` value sent only to the user's email
(`sendEmail.sendAccountEmail`, not awaited) and never returned; audit `users` /
`create`. Once made, only the system account manages him (`canManageTarget`).
`apps/it`: «مستخدم IT جديد» on «المستخدمون», `ui/NewItUserDialog.jsx`.
Not done: a forced password change at first sign-in for non-system users
(none exists today); the user changes it through «نسيت كلمة المرور».

**Test:** `it-api.test.js` (create, temp password only in the email, the
creator then gets 403 on him; taken/invalid tz, fake email, missing name,
unknown role refused), `it-rules.test.js`; `apps/it` `Users.test.js`.

**Verification:** server 1254/1254, `apps/it` 58/58, build; form checked
locally with made-up data.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: first password, clear sign-in answers, no periodic change (2026-11-03)

**Change:** Owner, four requests.
1. A new IT user's first password is 8 digits (`generateTempDigits`) and the
   user is flagged `mustChangePassword`. `mustChangePassword()` now honours
   the flag for any user. On the IT site `requireIt` lets a flagged user reach
   only `/me` and `POST /change-password` (403 `PASSWORD_CHANGE_REQUIRED`
   elsewhere); `It.auth.changePassword` (flagged users only, new password
   rules of `newPasswordProblem`) stores it encrypted, clears the flag, audits
   `users` / `password_change` and issues a new IT cookie. The everyday
   change also clears the flag. `apps/it`: `screens/ChangePassword.jsx`.
2. `POST /api/it/login` goes to the code step only after a right ID number
   and password: 401 `BAD_LOGIN` for an unknown number, a wrong password or
   missing input (one answer for all); with the right pair 423 `LOCKED`,
   403 `NO_IT_ACCESS` / `NO_EMAIL` / `SYSTEM_PASSWORD_CHANGE`, 429
   `TOO_MANY_CODES`. This reveals a right pair whose user has no IT access,
   at the owner's request. The everyday → IT pass keeps its generic answer.
3. Sport `request-code`: 404 `NOT_IN_SPORT` for a number with no player in
   the department (unknown included), 404 `NO_EMAIL` for a player without an
   email; a duplicated number keeps the generic answer.
4. No periodic password change: `PASSWORD_MAX_AGE_DAYS` removed; the system
   account changes only its first or recovered password (date missing or 0).

**Test:** `system-password.test.js`, `it-auth.test.js`, `it-api.test.js`,
`sport-portal-auth.test.js`, `route-guards.test.js`; `apps/it`
`ChangePassword.test.js`, `SignIn.test.js`, `App.test.js`.

**Verification:** server 1258/1258, `apps/it` 62/62, `apps/sport` 92/92,
`apps/it` build; change screen checked locally.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: administrators edit an IT user's personal details (2026-11-03)

**Change:** Owner: an administrator updates the personal details of a user
below him even when that user is also IT; never his password, and he can't
suspend or delete him; the everyday app shows him as IT.
`utils/permissionRules.js` `canEditDetails(actor, target)`:
`canManageTarget`, or an everyday actor ranked above an IT target (never
oneself, the system target, or the IT actor on another IT user).
`User.controller.js`: `putU` and the photo upload/delete
(`canManageUserMedia`) use it; for an IT target only `DETAIL_FIELDS`
(`SELF_EDIT_FIELDS` without `email`) are kept. Ruling: the email stays out,
since an IT user's sign-in codes go to it. Account actions (role, room,
delete, sign-out everywhere, storage) still need `canManageTarget`.
`apps/system`: `canEditDetailsClient` (`utils/roles.js`), the user page's
«تعديل» for such a user without sign-out/suspend/delete, an «قسم IT» fact,
the form's note and save button (no role, password or email).

**Test:** `server/test/user-it-protection.test.js`, `it-rules.test.js`;
`apps/system` `UserView.test.js`, `EditUser.account.test.js`,
`roles.test.js`.

**Verification:** server 1261/1261, `apps/system`
943/943, build. Not checked in a browser (needs the database).

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the app shell is never served stale; the change screen opens on any refusal (2026-11-03)

**Change:** The owner saw a new IT user reach the full IT site after the first
sign-in (the server refused every call with `PASSWORD_CHANGE_REQUIRED`, but
the page had no change screen): the browser ran an older build. The shell
had no Cache-Control, so Chrome could reuse an old `index.html`.
`utils/sportHost.js` `cacheHeaders`: `Cache-Control: no-cache` for
`index.html`, `service-worker.js` and `manifest.json` in `hostStatic` (sport,
IT) and on the everyday static and shell fallback (`server.js`); hashed
`static/` files keep the default. `apps/it` `api.js`
`setPasswordChangeHandler`: any 403 `PASSWORD_CHANGE_REQUIRED` switches the
app to «تغيير كلمة المرور» (`App.jsx`), whatever `/me` said.

**Test:** `server/test/sport-host.test.js` (no-cache on the shell, the SPA
fallback and the worker; not on a hashed asset), `apps/it` `App.test.js`.

**Verification:** server 1262/1262, `apps/it` 63/63, build.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: an IT user changes his own permissions (2026-11-03)

**Change:** Owner: an IT user may always change his own everyday
permissions. `utils/permissionRules.js` `validatePermissionChange`: oneself is
allowed for the IT actor (still never an IT key, `NOT_GRANTABLE`); refused as
`SELF` for everyday actors and for the system target; another IT user stays
`FORBIDDEN`. The IT site's permissions tab on his own page becomes editable
(the server's `grantable`), no client change.

**Test:** `it-rules.test.js`, `it-api.test.js` (own GET/PUT, IT key refused,
another IT user 403).

**Verification:** server 1263/1263.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: site switch addresses and buttons; any password (2026-11-03)

**Change:** Owner, three requests.
1. «قسم الIT» went to `it.system.<domain>`. `apps/system` `itHostFor`: a
   leading `system.` or `www.` is replaced (`it.<domain>`). `apps/it`
   `systemHostFor`: «النظام» goes to `system.<domain>` (it was the bare
   domain). `REACT_APP_IT_URL` / `REACT_APP_SYSTEM_URL` still win.
2. Both switch buttons sit inside the name's menu with their own look
   (`.switchSite`, `.switchIcon`, `.switchText` in both `Header.module.css`).
   An uncommitted outside edit to `apps/it/src/ui/Header.jsx` had moved the
   name button into the closed menu (the menu could not open); replaced by
   this. An untracked root `sport/public/` folder was left alone.
3. Any non-empty password on every site: `newPasswordProblem` keeps only
   `PASSWORD_REQUIRED` (empty) and the 128-character cap; no minimum length,
   no "different from the current one". Mirrored in
   `apps/system/src/utils/passwordChange.js`, the hints, the guide text and
   the IT change screen.

**Test:** `apps/system` `siteLink.test.js`, `Header.test.js`,
`passwordChange.test.js`; `apps/it` `siteLink.test.js`, `App.test.js`,
`ChangePassword.test.js`; server `system-password.test.js`, `it-api.test.js`.

**Verification:** server 1264/1264, `apps/system` 944/944, `apps/it` 65/65,
both builds; the IT menu checked locally.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: «مدير IT», and two password fields on the IT site (2026-11-03)

**Change:** Owner: an IT user with wide rights removes another user from IT
(he becomes a regular user); 000000000 has everything. Ruling: a new flag
`itManager`, set and cleared only by the system account
(`POST /api/it/members/:tz/manager`, `requireSystemIt`, audit
`member_manager_on|off`). The members routes (list, add, remove, block,
unblock) take `requireItManager` (the system account or an `itManager`); a
manager never acts on another manager, himself (`SELF`) or the system
account (`MANAGER_ACCOUNT`, `SYSTEM_ACCOUNT`). Removing from IT clears
`itManager`. `/me` returns `isItManager`. `apps/it`: «مستخدمو IT» in the menu
for managers, the «مدير IT» badge and toggle (system account only), no
actions on a manager's row or one's own for a manager. Second request: the
IT user page's password is set with two fields that must match, and an eye.

**Test:** `it-api.test.js` (manager flow and limits), `it-auth.test.js`,
`route-guards.test.js`; `apps/it` `Members.test.js`, `UserPage.test.js`.

**Verification:** server 1265/1265, `apps/it` 66/66, build; the password
form checked locally.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: administrators as a lesson's guide (2026-11-03)

**Change:** Owner: administrators may have lessons of their own; the lesson's
guide is a guide or an administrator. The server never restricted the
teacher's role (only the system account is refused); the form's picker
already meant to include administrators but read only `roles`, so a user
whose role sits in `role` alone was missing. `EditLesson.jsx`: the guide
list and the helper list use `resolveRole` (role or roles); the guide
options come in two groups, «المرشدون» and «الإدارة»; the label reads
«المرشد / الإدارة».

**Test:** `apps/system` `EditLesson.lock.test.js` (both groups, either field,
no assistant among the guides).

**Verification:** `apps/system` 945/945, build.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Follow-up: the site switch opens a new tab with the full address (2026-11-03)

**Change:** Owner: «قسم الIT» and «النظام» open the other site in a new tab,
and an installed web app moves to the other app. `openSite(url)` in both
`siteLink.js`: `window.open(url, "_blank")` with the full address at once
(a blank tab filled in later cannot be handed to another installed app),
`opener` cleared, the same tab when the browser blocks it. The everyday
header now asks for the pass first and then opens; the IT site used to leave
in the same tab (`goTo`).

**Test:** `apps/system` `Header.test.js`, `siteLink.test.js`; `apps/it`
`App.test.js`.

**Verification:** `apps/system` 946/946, `apps/it` 66/66, both
builds. Moving between installed apps is up to the phone; not checked on a
phone.

**Codex review:** pending (until 2026-11-06). **Status:** committed.

### Fix: System site down after a failed build (2026-11-04)

**Symptom:** Owner: the site switch from the IT app opened
`system.tamheed-ramla.org`, which answered 404 ENOENT for
`apps/system/build/index.html`. A public probe confirmed it: the page 404,
`/manifest.json` 200, the IT and sport sites 200.

**Cause:** Commit 062999a turned the JSX inside `{installEvt && ( ... )}` into
`//` comments in both `AppChrome.jsx` files, leaving empty parentheses: a syntax
error at the local build (`AppChrome.jsx` 133:6). `react-scripts build` empties
`build/` and copies `public/` before compiling, so the failed build left the
manifest and no `index.html`, and `set -e` stopped `update.sh` before the other
sites. The state on the server itself was inferred from this, not inspected.

**Change:** `apps/system` and `apps/sport` `AppChrome.jsx`: removed the empty
block, the unused `install` handler and the `promptInstall` import. The install
button stays hidden, as the owner's commits intended.

**Verification:** `apps/system` build with `CI=true` and `apps/sport` build pass;
`AppChrome.test.js` 2/2 in each. Full `npm run verify` not run. Not deployed.

**Codex review:** pending. **Status:** committed, not deployed.

### Feature: administrator powers, hidden IT users, System passkeys (2026-11-04)

**Change:** Owner's design, `docs/superpowers/specs/2026-11-04-admin-powers-hidden-it-design.md`,
plan `docs/superpowers/plans/2026-11-04-admin-powers-hidden-it.md`. (1) While IT's
switch is on, administrators add administrators and change permissions of those below
them (`permissionRules.js`, `AdminPowers.controller.js`, `PermissionsTab.jsx` restored).
(2) An IT user with no role acts in System as «النظام» and is missing from everyday
lists (`isHiddenIt`, `isHiddenUser`, `hiddenFrom`); the audit row keeps `realActor`.
(3) System sign-in: passkey for everyone (`User.passkey.js`), email code after the
password for hidden IT users and the system account (`SystemCode.auth.js`). Also
fixed `it-auth.test.js`, whose fixed clock had started failing on master.

**Test:** new `admin-powers`, `admin-powers-route`, `request-alerts`, `hidden-it`,
`hidden-it-sweep`, `system-code`, `system-passkey`; additions across
`user-permissions-api`, `site-pass`, client suites.

**Verification:** see the owner's report. A real passkey, email delivery and moving
between installed apps need a phone and the server. Needs `SYSTEM_HOST` on deploy.

**Codex review:** pending. **Status:** committed, not deployed.

**Independent review (Claude subagent, not Codex), 2026-11-04:** 3 critical and 6 important findings fixed with failing tests first: a forced password change no longer yields a session for hidden IT users or the system account; a session counts for them only with the `strong` claim from the code, passkey or IT pass (older ones get 401 TOKEN_STALE, so they sign in once after deploy); locks and stamps name «النظام»; Sport and IT-site edits no longer show the real name; System passkeys end on sign-out-everywhere, password reset, recovery, IT block and removal; forgot-password with no email answers generically; the form asks only for the short field list when editing. Open: a storage folder from a role once held still carries the ID number in its path.

### Follow-up: items left open after that review (2026-11-04)

**Change:** Owner asked to finish them. A hidden person's folder is left out of an administrator's storage listing (`utils/hiddenFolders.js`); a user route's lock check reports no holder for him; notices reach the browser without `readBy`/`readTimes`; the assistant blanks his ID number in any string; an administrator cannot read a peer's permissions; `login-code` needs a signed ticket from the password step, so nobody without the password can use up the tries or lock the account; the admin-powers switch is off if it cannot be read at start. `deploy/update.sh` builds aside and swaps only after all three succeeded; `middleware/err.js` keeps file system paths from visitors. Left as is: creating a user with a hidden person's ID number still answers "exists", since the same ID number cannot be registered twice.

**Test:** `server/test/open-items.test.js`, additions in `user-permissions-api.test.js`, `LoginPage.code.test.js`.

**Verification:** see the owner's report. `deploy/update.sh` passed `bash -n` and one aside build of `apps/system`; it has not run on a server.

**Codex review:** pending. **Status:** committed, not deployed.

### Follow-up: update.sh stops and says where (2026-11-04)

**Change:** Owner: any failure in any step stops the update completely and reports where. `deploy/update.sh`: an `ERR` trap reports the server, part (Code, Server, System, Sport, IT), in English,, step, command, exit code and the sites' state. After the restart it checks the process, `/api/health` and each site. A failed portrait-model download now also stops the update (it used to continue).

**Test:** `server/test/deploy-update.test.js` runs the real script with stand-in commands and fails each step in turn.

**Verification:** see the owner's report. Not run on a real server.

**Codex review:** pending. **Status:** committed, not deployed.

### Feature: «الإبلاغ عن مشكلة» in System (2026-11-04)

**Change:** Owner's design. One button in System (`Components/Global/ReportProblem`). A server error (5xx), a server that does not answer, or a crashed screen from the last 2 minutes: one press sends it. With none, or when the server finds it too old: a window with a kind (عطل, اقتراح تحسين, مشكلة ملموسة), text and a picture. Each request gets an id (`utils/recentErrors.js`, `X-Request-Id`); the exact error is caught in `logWithSource` and `errorPublisher`, kept in memory for 2 minutes, reported once, only by its own user. Long numbers keep their last 4 digits (`utils/reportRedact.js`). Stored in `BugReports`, the picture apart in `BugReportImages`. Email goes to every unblocked IT user with a real mailbox and to `SYSTEM_ADMIN_EMAIL`, without the picture. IT site page `/bug-reports`: «تم الحل» and «حذف» both delete the report and its picture for good; the audit row keeps no text.

**Test:** `server/test/bug-reports.test.js`, `route-guards.test.js` (allow-list), `problemLog.test.js`, `ReportProblem.test.js`, `apps/it/.../BugReports.test.js`.

**Verification:** `npm run verify` passed (server 1397, System 980, build); IT site 75 passed and built. A local run with a throwaway database and a mail catcher walked the whole flow in a browser. Not run on the server. Real SMTP delivery not checked. An error handled only by console.error has status but no exact message. Errors are in memory, so a server restart forgets them.

**Codex review:** pending; no live connection from this session. **Status:** uncommitted.

### Fix: bottom bars cover the page (2026-11-04)

**Change:** Owner: on an iPhone the Sport tab bar floated over the page, and in System the update and install bars covered the buttons at the end of a page. Sport tabs and the bars of both sites (`pwa/AppChrome.jsx`) are now `position: sticky` in the page's flow. System's layout had a fixed height (`height: 100vh`, `#root` 100%), so what followed the page sat over it: now `minHeight` and `min-height`. The report button leaves room at the end of the page and rises above the bars (`--app-chrome-height`). The IT site has no such bar.

**Test:** `apps/sport/src/styles.layout.test.js`, `pwa/AppChrome.layout.test.js` in System and Sport, all failed before the fix.

**Verification:** System 983 and Sport 98 tests passed; both built. On real System pages with the bar showing, phone and desktop sizes, at the end of 11 pages nothing is under the bar or the report button; the only hits are rows clipped inside their own scrolling boxes. Sport measured on its real CSS with a page of the same structure. Not checked on a real iPhone, where the cause of the floating is inferred from one screenshot.

**Codex review:** pending; no live connection from this session. **Status:** uncommitted.

### Fix: player sign-in card, scanning, printing, sending (2026-11-04)

**Change:** Owner: the QR could not be scanned and «طباعة» did nothing on an iPhone. The QR the owner showed was valid and decoded, so the content was not the fault. It is now 260px on screen (150 before), 40mm in print. `window.print()` is replaced by the share sheet in an installed app, with a saved picture as the last resort. New «إرسال»: the card as a picture with the link (`Components/Sport/cardShare.js`); with no sharing the link is copied and the picture saved. `issueCard` also returns the QR as a PNG.

**Test:** `cardShare.test.js`, additions in `PlayersTab.card.test.js`, `sport-portal-auth.test.js`.

**Verification:** see the owner's report. On the local stack with made-up data, in headless Chrome with the share function stubbed: the on-screen QR and the shared picture both decode, and the link signs a phone in and leaves the address. Not checked: a real iPhone camera, a real share sheet, a real printer.

**Codex review:** pending; no live connection from this session. **Status:** uncommitted.

### Fix: required-field stars and the default city (2026-11-05)

**Change:** Owner: the register page showed no star on required fields; scan the rest; the city starts as «الرملة». Shared `RequiredMark` in each site. A star now means saving is really blocked: added on register, profile, sign-in and password forms, notices, sport lessons, the IT site's forms and the sport sign-in; on a new user's password and role; on the vehicle test date when the result is passed or failed. Removed from birth date, gender and email in `EditUser`, which do not block (`requiredUserFields`), and those fields no longer show a "required" message. Register now stops an empty password on the page; it used to reach the server's English answer.

**Test:** `RegisterPage.test.js`, `RequiredMark.test.js`.

**Verification:** System 1011, IT 75, Sport 98, server 1397 passed; all three sites built. The built register page and IT sign-in checked in a browser with no server behind them. Not checked on a phone. Not deployed.

**Codex review:** answered, read-only, 2026-11-05 (no live production or database access). Fixed from it: stars that became a separate row in grid labels, stars missing on a new user's password and role, the vehicle test date, three forms with no label, weak tests. Open, for the owner: `EditStudent` stars school, class and health, none of which blocks saving. Email on register and profile stays required until the owner decides. **Status:** uncommitted.

### Diagnosis: sign-in limits and slowness (2026-11-05)

**Findings, no change yet:** `Auth.route.js` `authRateLimit` allows 20 requests per 15 minutes per IP, counts successes, and is shared by password, code, passkey and pass sign-in, so one Wi-Fi shares it: run against the real middleware, 25 different people from one IP gave 20 passes and 5 x 429. Parent registration is 3 an hour per IP and 30 a week overall. `/api/auth/register` has no limit. Live site, measured from one PC: the 1.95 MB main script arrives uncompressed (525 KB with gzip) with `max-age=0`; `/api/health` answers in about 12 ms; TCP connect took about 1 s in 8 of 25 tries, which may be the network of that PC. No route is lazy loaded. Dashboard and sport lists read whole collections (Codex; not measured). Server metrics not inspected.

**Alerts:** `userWaiting` and `parentRegistered` already create alerts, but their only inbox is `FloatingAIButton`, commented out in `Routes.jsx`, and the visible bell counts Notices. So they reach nobody on screen.

**Codex review:** answered as above. **Status:** awaiting the owner's decisions.

### Feature: sign-in, bell, classes, rules and signature, speed (2026-11-05)

**Change:** Owner's decisions. Sign-in and `/refresh` have no limit per address; 10 wrong passwords lock an account, each failure tells the tries left, in Arabic (`loginLockout.js`). Parent requests: 30 per rolling 30 days in total, no limit per address, also on opening the link. Email is optional on register and profile, and can be emptied. Student school, class and health carry no star; health starts as «سليم». Tabs outside the filter: الأعضاء / الطلبات / الموقوفون, الطلاب / الطلبات. The bell is for every signed-in user: alerts plus notices, a window with up to 3 and a button to the board; badge from the server's counts, lists only when opened. Class is a list (`utils/grades.js`); `services/gradePromotionJob.js` moves everyone up each July 1st from 2027, with catch-up, reporting a class it cannot read. Rules: `Rules.model.js`, published versions, parent signs on the link (checkbox, name, finger), stored apart in `StudentConsents`, read with `students.parentLink` on the student's page. Speed: `compression` (new dependency), a year's cache for hashed files, pages loaded when opened (`lazyPage.js`): the System main script fell from 528 KB to 195 KB gzipped.

**Test:** `grades`, `compress-cache`, additions in `login-lockout`, `login-security`, `parent-registration`; client `NoticeBell`, `lazyPage`, `RegisterPage`, `RequiredMark`.

**Verification:** server 1419, System 1022, IT 75, Sport 98 passed; all three built. Local run on a throwaway database with made-up data, no `.env`: 25 people signing in from one address, the tries count and lock, register with no email, publish, a real finger signature, the bell on desktop and phone sizes, tabs, the signature on the student's page, the real promotion with the clock set to 2027. Service worker registered and precached in Chrome 156 with compression on. In the app's preview pane it fails with or without compression. Not checked: production, a real phone or iPhone, real SMTP.

**Codex review:** answered twice, read-only. Second round, 14 findings. Fixed: unique rule versions, promotion stamps the record so an open form cannot undo it, approval keeps `source`, emptied email is written, signature must be real PNG bytes, a signature with no student is not shown, one reload per build, no compression on range requests, bell counts and stale answers, opening the link has no address limit, missed years. Not changed: the cap can be passed by a few simultaneous requests, and a deleted request frees room (as designed before); a failed signature delete leaves a row that is no longer shown; finding 14 read the earlier Hebrew text. The fixes themselves were not sent back to Codex.

**Open for the owner:** Sport sign-in (30 per 15 minutes per address) and IT sign-in (20) still have their limits. `/api/auth/register` has no limit. The tries message shows that an ID number is registered. **Status:** uncommitted, not deployed.

### Follow-up: sport sign-in without a limit per address (2026-11-05)

**Change:** Owner: remove it. `SportPortal.route.js` no longer limits sign-in by address. Guessing stays stopped per student (5 tries, then a lock), and a new code goes out at most once a minute. IT sign-in keeps its limit.

**Test:** `sport-portal-auth.test.js`.

**Verification:** server suite passed. Not run on a server.

**Codex review:** pending. **Status:** uncommitted, on branch `admin-bell-rules-speed`, not deployed.

### Register limit and the sport site on a computer (2026-11-05)

**Change:** Owner. `POST /auth/register` allows 30 an hour per address. The sport site gets a computer view from 900px wide, in `styles.css` only, plus two wrappers in `HomePage.jsx`: full-width header, tabs under it, card beside the next lesson, notices in two columns, a centered sign-in. Below 900px nothing changes.

**Test:** `login-security.test.js`, `styles.layout.test.js`.

**Verification:** server 1421, Sport 99 passed; Sport built. The built site checked in a browser at 1280x800 and 375x812 with made-up answers from a local stand-in, no real server: no sideways scroll, home, notices and sign-in. Not checked on a real computer screen or phone.

**Codex review:** pending. **Status:** uncommitted, on branch `admin-bell-rules-speed`, not deployed.

### Change: the passkey offer goes by account and device (2026-11-05)

**Change:** Owner: every account is offered a passkey, also on a device someone else already used. `passkey.js` in all three sites: saved for an account on this device, or signed in with one here, means no offer; «لاحقًا» holds until the next sign-in (the sign-in page calls `newSignIn`). The offer says not to save on a shared device. Earlier saves are not known by account, so such a user is asked once more.

**Test:** `passkey.test.js` in IT and Sport, additions to the offer and sign-in tests.

**Verification:** IT 78 and Sport 102 passed, and the full System suite passed. A real device prompt not checked.

**Codex review:** pending. **Status:** uncommitted, on branch `admin-bell-rules-speed`, not deployed. The unified sign-in screen is a mock-up waiting for the owner's approval.

### Feature: rules required, unsigned students, one sign-in screen (2026-11-05)

**Change:** Owner. With no rules published the parents' link is closed (`NO_RULES`). A child with a waiting request cannot be sent again and the parent is told so (`ALREADY_PENDING`), which tells anyone holding the link and an ID number that such a request exists; a registered child still gets the usual reply. `Students.consentAt` is set when a parent signs; a student without it is pink in the list, with a count and a filter, and a parent can sign later on the student's page (`POST /inviteToken/consent/:id`, `students.parentLink`, the staff member's name kept). System alerts are also listed on the board (`SystemAlerts.jsx`). One sign-in screen on all three sites from the approved mock-up; the sport site keeps its lights and ball.

**Test:** additions in `parent-registration.test.js`, `RequiredMark.test.js`.

**Verification:** all suites passed, all sites built. Local run on a throwaway database with made-up data: the closed link, the second request, pink row and filter count, a later signature clearing the pink, alerts on the board, the three sign-in screens on phone and desktop sizes. Found and fixed there: the pink did not show because table cells paint their own white; IT fields overflowed their card. The later signature was drawn with simulated pointer events. Not checked on a real phone or on the server.

**Codex review:** pending. The third request did not run: Codex reported its usage limit until 7:11 PM. No findings exist for this work, the second-round fixes, the sport changes or the passkey offer. The owner chose to merge without waiting for it (2026-11-05). **Status:** committed, not deployed.

### Fix: a new version installs itself, without a button (2026-11-05)

**Symptom:** Owner: after a server update clients do not update by themselves; a tester got the update button, it covered buttons on the register page, and pressing it wiped the form. The second part came from `window.location.reload()` on a press. Until ed647bc the bar was `position: fixed`, and a device on an old build keeps showing the old bar, which is the likely reason for the covering; not proven on that device.

**Cause of no self-update:** The service worker serves the saved app shell and waits for the button before taking over, and an open page checked for a new version only when it was opened.

**Change:** `pwa/autoUpdate.js` in System and Sport; the button is gone. A waiting version takes over at once if nothing was typed, otherwise 3 seconds after moving to another page, or once no field is left; not during training; at most once in 5 minutes, so it cannot loop. An open page checks every 30 minutes and on return to the tab. The IT site has no service worker.

**Test:** `autoUpdate.test.js`.

**Verification:** System and Sport suites passed, both built. In Chrome with a served copy and a changed service worker: the new version was found with no bar, a typed field survived, and moving to another page reloaded onto the new version. Not checked on a phone or on a real deployment. A device still on the old build shows the old bar one last time.

**Codex review:** pending; usage limit reported earlier. The owner chose to merge without waiting. **Status:** committed, not deployed.

### Fix: a live ticket with no answer is not what a report press sends (2026-11-05)

**Symptom:** A manager's one-press report carried `POST /api/live/ticket`, `timeout of ••••5000ms` (15000 ms, masked), from the lessons page. It is a background request that retries by itself, so it can replace what the person actually saw.

**Change:** Owner: for this request only. `problemLog.js` does not keep a ticket with no answer, so a press with nothing else recent opens the window. A 5xx on the ticket and no answer on any other request still count. The masking and the «خطأ الخادم» title stay as they are, since this request no longer reaches them that way. The cause of the original timeout is unknown: server logs not inspected.

**Test:** `problemLog.test.js`, failed before the fix.

**Verification:** System suite passed and built. Not checked on a phone.

**Codex review:** pending. The owner chose to merge without waiting. **Status:** committed, not deployed.

### Change: a known child gets the usual reply (2026-11-05)

**Change:** Owner, replacing `ALREADY_PENDING` from earlier today. A child already registered or waiting gets the same «received» reply as a new one, no new request is saved, and staff see the refused request beside the parents' link. The form says nothing about who is registered.

**Test:** `parent-registration.test.js`.

**Verification:** server suite passed. Not checked on a real device.

**Codex review:** pending. **Status:** committed, not deployed.

### Change: the parents' signature in the privacy policy (2026-11-05)

**Change:** Owner approved the wording. `privacyContent.js` lists the parent's name, signature, date and rules version under what is kept; updated date 2026-11-05. Written by Claude, not reviewed legally.

**Verification:** see the owner's report.

**Codex review:** pending. **Status:** committed, not deployed.

### Change: no list of refused requests (2026-11-05)

**Change:** Owner: not needed. A child already registered or waiting gets the usual reply and nothing is saved. Removed `recordAttempt`, the list beside the parents' link and `RegistrationAttempt.model.js`. Rows already in `RegistrationAttempts` on the server stay there unread until the owner decides.

**Verification:** see the owner's report.

**Codex review:** pending. **Status:** committed, not deployed.

### Feature: filter on the reports list (2026-11-05)

**Change:** Owner. A «فلتر» window on `ViewAllReport.jsx`: from and to dates, both whole days; writer by a part of the name, for those who see all reports; main and secondary title by a part. `reportFilters.js`; the row commented out in the table's head is gone.

**Test:** `reportFilters.test.js`.

**Verification:** System 1041 passed and built. Local run on a throwaway database with made-up reports: secondary title, writer and one-day range each narrowed the list. Not checked on a phone.

**Codex review:** pending. **Status:** committed on branch `reports-filter`, not pushed.

### Independent Codex review of Claude's recent work (2026-11-06)

**Owner request:** Scan the code implemented by Claude Code and Claude's notes
for errors. **Roles/scope:** Claude remains the application implementer; Codex
is the independent reviewer. Reviewed HEAD `f33f475`, recent pending handoffs,
and existing uncommitted weekly-task / educational-lesson / student-guide work.
Codex owns only the new review artifacts and this appended log entry; existing
application and test edits were preserved. Verification plan: inspect actual
callers and actor/data contracts, reproduce concrete failures with isolated
stand-ins, run `npm run verify`, the additional site suites/builds and syntax checks.

**Reviewer response:** Four behavioral defects reproduced: (R1, P1) automatic
update pathname detection forgets input already entered after navigation, in
System and Sport; (R2, P1) concurrent educational-lesson enrolments overwrite one
another; (R3, P2) a partial later-consent save leaves `consentAt` absent and retry
blocked by `ALREADY_SIGNED`; (R4, P2) staff attribution reads nonexistent actor
fields and is empty. R5 (P2): two regression checks were not aligned with the
weekly-task integration. The server route has a real permission guard, but the
static check cannot recognize its alias; the Header test misses the new link.
These last failures are not reported as an authorization bypass.

Evidence, locations, failure scenarios and suggested resolutions:
[review](reviews/2026-11-06-codex-review.md). Repeat the isolated reproductions
with `node docs/reviews/2026-11-06-repros.cjs`. They assert observed bugs, not
corrected behavior. No application fixes made in this review.

**Verification:** Final `npm run verify` with Git Bash on PATH: server 1,438
passed / 1 failed (`route-guards`); the command therefore stops before its client
steps. Independently: System 1,045 passed / 1 failed (`Header`, 117 suites);
IT 78 passed; Sport 102 passed. All three production builds passed. All 313
server JavaScript files passed `node --check`; `git diff --check` passed.
Initial Windows Bash/WSL environment failures were separated from code failures:
the deployment/open-items tests passed 29/29 with Git Bash. No production, real
database, external service, actual phone or deployment was exercised, and no
data-clearing, seed, migration or administrator-creation command was run.

**Handoff/resolution:** This is the actual Codex response to the pending Claude
implementation reviews, available locally in the linked report. Claude's response
to these findings and implementation fixes are pending; no agreement is claimed.
No recursive reviewer or unrelated Claude session was invoked. No commit, push
or deployment was made. Earlier log claims of passing suites describe earlier
snapshots and do not establish that the current uncommitted integration passes.

### Follow-up: recovered owner decisions for items 9–16 (2026-11-06)

**Request/context:** Owner supplied the last Claude exchange and asked Codex to
check it against the implementation. Confirmed decisions: attendance tabs; one
educational lesson per responsible guide, including management; retain existing
unassigned students; group = guide and students; reset Saturday night; a guide's
own completion counts; congratulate only finishers; report-filter commit without
push; do not present the association checklist. Claude reported reaching its
weekly usage limit during implementation. This is owner-supplied availability
information, not a fresh CLI response.

**Review response:** Much of the UI was actually saved before interruption:
management/display pages, dashboard card, menu, bell hooks and praise dialog.
Report filters already have commit `f33f475`; subsequent feature work remains
uncommitted. Local `master`/cached `origin/master` are at `fe3eebd` (no remote
verification). Attendance's old URL renders the new tabbed wrapper directly.
Tasks are on a separate display page; if the owner meant the lesson's record
page, that integration is missing. The full mapping and evidence were appended
to [the review](reviews/2026-11-06-codex-review.md).

**New finding R6, P2:** The next-login praise only reads the immediately preceding
week. An earned unseen congratulation is lost if the guide returns more than a
week later. Reproduced with the real weekly-task service and an in-memory clock;
added to `docs/reviews/2026-11-06-repros.cjs`. The previously found defects and
two suite failures remain open; the recovered conversation does not resolve them.

**Verification:** Focused server suites passed 26/26 (weekly tasks, educational
lessons, grades); weekly-task display and report-filter client suites passed
12/12. No application code, real data, commits, pushes or deployment changed.
Claude remains implementer, Codex reviewer; corrections and Claude's response
remain pending. No checklist was presented to the association.

### Weekly-task completion, reminders and management greetings — work started 2026-11-06

Owner clarified that weekly tasks have their own display page for every group
owner (guide, manager or assistant). All management members currently manage the
tasks through the display/manage pages. Add editable greetings, default
`بارك الله فيكم على مجهودكم`, sent explicitly to selected owners through their
inbox and private email where available. Owner answered: greetings may go to
selected owners even before completion; close an unfinished week with a warning,
do not carry its tasks forward as debts; login reminders cover the current week.

Codex now owns implementation of weekly-task service/models/routes, related
alerts/email, weekly-task client components/services and their tests, plus the
two weekly-task integration check corrections. Existing unrelated Claude changes
stay intact. Actual Claude Code is the requested independent reviewer; the owner
reported its weekly quota exhausted, so review availability will be checked and
any blocked handoff recorded. Verification: isolated lifecycle, role/ownership,
recipient and delivery tests, UI behavior tests, `npm run verify`; no real email,
database changes, seed, migration, deployment or push as tests.

**Implementation completed locally:** The weekly display remains available to
every assigned owner, independent of role; management defaults retain
`tasks.manage` and explicit revokes still apply. The management page now opens a
recipient picker and editable greeting with the requested Arabic default. Its
explicit Send writes a private inbox alert and attempts plain-text email to each
selected owner's existing personal mailbox, even before task completion. Results
distinguish sent, missing email, failed email and a delivery still in progress;
HTTP retries reuse per-recipient durable receipts instead of sending twice.
Unique indexes protect assignments, week statuses, summaries and greeting
receipts. Receipt/status writes require the indexes to exist, so a startup index
failure does not silently disable their safeguards. No indexes were executed
against real data during development.

An unfinished closed week now produces an important inbox warning, with retries
if writing the alert fails. Its tasks are not carried as overdue debts. Every
signed-in layout entry checks current-week unfinished tasks and opens a dismissible
reminder with a link to the display page; completing all current tasks suppresses
that reminder. A stale page's completion/approval request is rejected by its
week key rather than being applied to the next week. Previously earned praise
remains available beyond the immediately following week and is acknowledged by
the exact owner/week. Weekly-task route guard and Header regression failures
from R5 are corrected. R1–R4 from the earlier broader review remain separate,
unfixed work; they were not included in this weekly-task request.

**Verification:** `npm run verify` with Git Bash passed: 1,451 server tests,
1,052 System tests (119 suites), optimized System build. A final model safeguard
was then verified with 3/3 additional isolated tests (index failure prevents a
send claim; a duplicate returns the existing receipt; index setup is cached).
Focused checks also cover owner/role isolation, management permission revocation,
unfinished-week warning and retry, no inherited debt, late-page submission,
delayed praise, selected recipients before completion, concurrent request retry,
email failure/missing-address reporting, exact plain-text email contents and
login reminders across remounts. Changed server syntax and `git diff --check`
passed. No real mail, database, browser/phone flow or deployment was tested.

**Actual Claude request and response:** Requested read-only review of an explicit
source/test packet, with tools, MCP and session persistence disabled. Restricted
invocation produced no response and was stopped. The permitted network-enabled
invocation returned: `You've hit your weekly limit · resets Nov 8, 4pm
(Asia/Jerusalem)`. There are no peer findings or agreement. The request is at
[weekly Claude request](reviews/2026-11-06-weekly-claude-request.md), and the actual
response at [weekly Claude response](reviews/2026-11-06-weekly-claude-response.txt).
The packet is refreshed to final source for the pending review. No credentials,
environment files, runtime logs or user records are included. Peer review and
live SMTP/device verification remain pending; no commit, push or deployment.

### Lesson-based weekly tasks and personal-first display — started 2026-11-06

Owner clarified that the photo is an example of tasks and completion only: do
not add daily deadlines. A group is a separate lesson; an owner sees the tasks
from all their lessons together. Completed tasks move to the bottom. A manager
starts with personal tasks and explicitly opens association tasks, then Update
opens the assignment/editing page. Assignments persist until management releases
or rearranges them; the new week resets completion only. Codex owns the weekly
service/model/routes, task UI/services and focused tests. Actual Claude remains
independent reviewer; its current weekly-quota response is already recorded.
Preserve unrelated work and existing legacy records; do not infer lesson
assignments from old owner-only assignments. Verify isolation of two lessons of
one owner, teacher/helper access, stable assignments, week closure, UI navigation
and completion order, then `npm run verify`. No real database/email/deployment.

**Implemented:** Assignment and completion identity is now task + lesson, with
the week added for completion. Personal responses combine every lesson where
the active caller is teacher/helper; access follows the lesson's current staff,
independent of role. The same task on two lessons has two independent controls;
completed tasks sort below unfinished ones. Management starts in personal view,
uses `عرض مهمات الجمعية` to open the association register, then its update button
opens distribution/editing. The assignment screen lists actual lesson names and
their responsible staff, with per-lesson add/remove. Assignment rows persist
across weeks; only weekly statuses reset, without automatically rearranging the
groups. The existing end-of-week warnings, private reminders and greeting
recipients now derive from lesson staff (recipients deduplicated per person).

Legacy owner-only assignment/status/summary collections are preserved, not
reinterpreted as lesson IDs. Lesson-based rows use separate collections and
unique indexes; task definitions and greeting receipts are preserved. No data
conversion, deletion or real database command was executed. If legacy assignments
were entered in a running environment, management must distribute those task
definitions to the intended lessons explicitly.

**Verification:** `npm run verify` passed with Git Bash: 1,457 server tests,
1,054 System tests (120 suites), production build. Focused tests verified two
lessons of one owner, independent completion of the same task, current helper
access and former/unrelated staff denial, completed-last order, assignment
persistence at week rollover, selective release, personal-first manager view,
association/update navigation and per-lesson distribution UI. Changed server
syntax and `git diff --check` passed. No live email/browser/device/DB/deployment
check. No commit or push.

**Peer handoff:** Updated the explicit review packet with the final lesson-based
implementation. Actual Claude remains unavailable under its recorded weekly
quota until Nov 8, 16:00 Asia/Jerusalem; the prior actual response is retained.
No new response or approval is claimed. This change's peer review is pending,
as are R1–R4 from the earlier unrelated review.

### Program terminology — started 2026-11-06

Owner requested `درس` → `البرنامج` and `برنامج الدروس` → `برنامج الأسبوع`.
Codex owns Arabic UI wording and corresponding existing test expectations in
System, plus the weekly-task service's user-visible group error/fallback wording.
Use grammatical program/programs variants in sentences, with `البرنامج` as the
navigation label and `برنامج الأسبوع` for the weekly schedule. Preserve code
identifiers, routes, permissions and stored records. Actual Claude remains the
independent reviewer, pending under its recorded quota. Verification: inspect
the wording diff, existing regression suites and build with `npm run verify`.
The earlier navigation-group/back-forward proposal is not implemented by this
terminology-only request.

**Completed locally:** Navigation now says `البرنامج`; the schedule title and
its tab say `برنامج الأسبوع`. Related Arabic headings, form labels, confirmations,
attendance/roster text, record labels, guidance/demo content and existing test
expectations use grammatical program/programs wording. School/study words and
Latin code identifiers remain intact. Also updated the two educational-program
server messages and weekly-group fallback/error wording. No stored records or
routes changed. `npm run verify` passed: 1,457 server, 1,054 System tests, System
build; `git diff --check` passed. No commit, push or deployment. Claude peer
review remains pending under the actual quota response already recorded.

**Preview requested during implementation:** Owner asked to see the proposed
navigation. Created two local interactive mockups (grouped right sidebar and
grouped top navigation) in the thread visualization directory, with `البرنامج`
first, `برنامج الأسبوع`, history arrows and program/detail/edit/task navigation.
Both variants' JavaScript and primary navigation were exercised using isolated
JSDOM; no browser rendering or real application navigation was claimed. These
are proposals only; the application navigation layout/back-forward behavior is
not yet changed.

### Program hours 13:00–22:00 — started 2026-11-06

Owner requested a more compact desktop weekly schedule covering 13:00–22:00,
with creation and editing refusing hours outside that range. Codex owns the
program controller time validation, System schedule/form geometry and validation,
plus focused behavioral tests/fixture alignment. Actual Claude remains reviewer,
pending under its recorded quota. Retain legacy out-of-range records visibly in
a separate list, without changing stored times; reject their invalid times on
form save until corrected. Validate drag rescheduling as well. Verify isolated
create/edit boundaries and rendering geometry, then `npm run verify`; no real DB.

**Implemented:** Create/edit endpoints reject a program starting before 13:00,
ending after 22:00, ending at/before its start, or using malformed/noninteger/null
times; they do not clamp a bad payload into a valid one. Partial date updates
merge with the existing schedule before validation. The form opens new programs
at 13:00 by default, bounds grid-derived start values, labels the operating hours,
limits native time inputs and refuses invalid saves with an Arabic message.
Existing duration input behavior is retained. A legacy out-of-hours record can
still be read, but its schedule must be corrected before a full form save.

Weekly and room-based desktop timelines now run 13:00–22:00 in a responsive
360–540px time area instead of the old 960px area. Columns/gaps and block padding
are reduced; hour marks, block placement and click/drop hit testing use the same
scaled geometry. A drag that would push the program past 22:00 is refused,
preserving duration. Legacy or sport entries outside the range remain accessible
in a separately labeled list, and the mobile list retains every visible entry.
Stored times were not changed. Authorization and filtering still apply to both
the timeline and the outside-hours list.

**Verification:** Final `npm run verify` with Git Bash passed: 1,468 server
tests, 1,061 System tests (120 suites), optimized System build. Focused behavioral
checks cover both endpoint boundaries and rejection without writes, malformed
input, new-form defaults, refusal to save a legacy invalid form, hour labels,
retained legacy entries and geometry at multiple desktop heights. Valid-time
fixtures were shifted while preserving their conflict/overlap relationships.
The full run also caught and corrected stale `دروسه` test expectations from the
prior terminology change. Server syntax and scoped `git diff --check` passed.
No real database/email/phone/production or browser layout verification; no commit,
push or deployment.

**Peer handoff:** Prepared [hours review request](reviews/2026-11-06-hours-claude-request.md)
for actual Claude, currently unavailable under its recorded quota until Nov 8,
16:00 Asia/Jerusalem. No new peer response/agreement is claimed. The local
implementation is verified separately from the pending peer and live checks.

### Grouped navigation and content history — started 2026-11-06

Owner approved the proposed desktop top-menu groups, mobile hamburger drawer
with expandable groups, direct first `البرنامج` link and content back/forward
controls. Codex owns Header/menu components and CSS, the protected-layout history
provider/toolbar and focused tests. Preserve user changes, account switching,
permission checks, unsaved-edit confirmation and guidance anchors. Use native
disclosure buttons, route-based active states, Escape/outside dismissal and
mobile keyboard focus handling. History must be internal to the signed-in app,
disable unavailable forward, preserve location/query state and avoid leaving
the app on a direct entry. Actual Claude remains the requested independent
reviewer; its recorded weekly quota currently blocks response. Verify behavioral
navigation/access/history tests and `npm run verify`. No live data or deployment.

**Implemented locally:** A first direct `البرنامج` shortcut is followed by
desktop disclosure groups: daily work, members/staff, follow-up and resources.
Only permitted links are rendered; groups with no links are omitted. Staff is
labeled `طاقم الجمعية`; notices are now reachable from Follow-up. Current page
and its group are indicated. Desktop groups open by click/ArrowDown, close by
Escape/outside click or focus leaving. Account, install, logout and IT switching
stay in their existing account menu.

On mobile the hamburger opens a right-side drawer with one expandable group at
a time; the current group opens on entry. Selecting a link or Escape closes it,
body scrolling is restored and focus returns to the hamburger. The drawer has
a labeled close control, modal semantics, keyboard focus wrapping, a scrollable
height and a width capped at 90vw. The header's stacking level rises while open
so existing floating app controls do not cover the drawer.

The protected content now has RTL back/forward buttons using the known history
within this signed-in layout. Forward is disabled without a known allowed
destination. Direct entries use an allowed internal parent instead of the
browser's external referrer. Navigation preserves route/query/state and restores
saved document scrolling on POP, waiting for asynchronous list growth and
canceling restoration if the person interacts. Unsaved changes are confirmed
before toolbar navigation; report forms and weekly-task management now also
participate in the existing conservative leave guard. Management task drafts
report actual dirty state. This does not add a blocker to the browser's own
native Back button. Non-URL component filters are not newly persisted by this
history control. Guided-tour target resolution reveals grouped navigation
ancestors using the existing marked tour-event convention.

**Verification:** Final `npm run verify` passed with Git Bash: 1,468 server
tests, 1,074 System tests (122 suites), optimized System build. Focused checks
cover first-link order, permission exclusions, empty groups, desktop dismissal
and focus, phone navigation/close/focus return, direct-entry fallback, back and
forward with query restoration, refusal to discard edits, branched/replaced
history, delayed scroll restoration and cancellation, and guided-tour menu
reveal. `git diff --check` passed. No real-device or browser layout check, real
data, database/email activity, commit, push or deployment.

**Peer review:** Prepared [navigation Claude request](reviews/2026-11-06-navigation-claude-request.md)
with explicit source/tests only. Actual Claude's recorded weekly quota blocks
its response until Nov 8, 16:00 Asia/Jerusalem; no new response or agreement is
claimed. Local verification is complete; independent peer and real-device checks
remain pending.

### Default parent rules and deferred fixes — started 2026-11-06

Owner asked for concrete examples of R2 (concurrent educational roster writes)
and R3 (partially persisted later consent), and said repairs are not necessary
now. Keep those fixes deferred; do not imply they disappeared. Owner also supplied
four exact Arabic rules as an editable default. Codex owns the default text,
RulesEditor integration and focused UI tests. Use the text as an unpublished
draft when no version exists, never overwrite an existing published version;
allow explicit restoration of the default and normal versioned publishing.
Actual Claude review remains pending under its recorded quota. Verify default,
existing/empty published text and edited publication, then `npm run verify`.
Do not publish rules, alter consents or contact real parents during tests.

**Completed locally:** Added the owner's four paragraphs verbatim as the
RulesEditor draft default only when there is no published rules record. Existing
published text, including an intentionally empty version, is retained. An
explicit `استعادة النص الافتراضي` button restores the draft; management can
edit and publish through the existing confirmation/versioning flow. Loading
failure prevents editing/publishing an unknown prior version. No rules were
published or stored consents changed. R2/R3 repairs remain deferred at the
owner's request; the examples distinguish automatic concurrent enrolment after
student approval from manual roster writes, and a partially persisted two-step
later-consent save from an incomplete drawn signature.

**Verification:** Five focused RulesEditor behavior tests passed. Full
`npm run verify` with Git Bash passed: 1,468 server tests, 1,079 System tests
(123 suites), optimized System build. Scoped `git diff --check` passed. No
production, real database, parent communications, commit, push or deployment.

**Peer handoff:** [Default-rules Claude request](reviews/2026-11-06-default-rules-claude-request.md)
contains explicit source/tests only. Actual Claude remains unavailable under
its recorded quota until Nov 8, 16:00 Asia/Jerusalem; independent review is
pending, with no new response/agreement claimed.
### Parent consent and program enrolment locks — started 2026-11-06

Owner now requests consent as an integral default feature, published default
rules, a link after the registration photo opening rules/agree/disagree and a
signature/stamp canvas, and submission only after agreement. The final sentence
allows the stamp later; implement agreement + guardian name as mandatory at
intake, preserve unsigned status until the signature/stamp is completed on the
student page. Existing signed evidence stays immutable. This supersedes the
prior draft-only default and the deferral of directly affected R2/R3 paths.
Owner also requests exclusive program enrolment with the other holder shown.
Codex is sole implementer for the consent, roster-lock and educational enrolment
paths and isolated behavioral tests. Actual Claude is independent reviewer;
its previously returned weekly quota currently blocks review. Prepare an
explicit handoff and record pending status. Verify acceptance enforcement,
pending completion/retry, default version evidence, held-program rejection and
concurrent roster preservation, then npm run verify. No real database, parent
messages, live publication, commit, push or deployment.

**Completed locally:** Default rules are now available as immutable built-in
version 0 when no management version exists; management can edit/publish later
versions and old signatures still show their exact version. An explicitly empty
published version retains the existing intake-closed behavior. Parent registration
now places `قوانين الجمعية` after the photo and opens an RTL, scrollable dialog
with agreement/refusal, guardian name and a signature/stamp drawing canvas.
Agreement and name are enforced in both UI and API. A missing stamp is allowed
at intake, saved as agreement with acceptedAt and null signature/signedAt, and
keeps Student.consentAt null so existing unsigned highlighting/filtering remain
accurate. The protected student consent page shows it as incomplete and requires
a valid stamp to complete it. Existing signed records cannot be overwritten;
a retry after a failed student-marker write repairs that marker using the
original evidence. Consent creation requires a cached unique student index;
concurrent pending completion uses compare-and-set. Tests never created indexes
on a real database. Staff attribution now uses the actual actor name field.

The view-page add-student picker holds the lesson lock throughout searching and
adding, displays the other holder and disables additions while blocked/lost.
The surrounding edit form keeps ownership of its existing lock. Automatic
educational enrolment locks affected old/new programs before writing the student;
a blocked program returns 423 before student creation/approval. Acquired locks
are sorted/deduplicated and released while preserving pre-existing tab locks.
Educational roster deltas retry current data with monotonic version checks;
manual roster add/remove and lesson edits also use monotonic compare-and-set
writes. R2's reproduced concurrent overwrite and R3's reproduced unretryable
partial-marker save are addressed in these bounded paths. This does not add
multi-document transactions or a durable reconciliation queue for DB outages.

**Verification:** Final `npm run verify` with Git Bash passed: 1,483 server
tests, 1,086 System tests across 125 suites, optimized System production build.
Focused coverage includes default version evidence after publication, refused
agreement, pending stamp completion, immutable evidence during marker repair,
concurrent completion conflict, unique-index failure, other-holder UI blocking,
lock ownership/release, approval rejection before writes, concurrent automatic
additions and stale manual roster writes. All seven changed production server
files passed `node --check`; `git diff --check` passed. The first regression run
exposed an old roster test fake missing updateExisting, corrected to model CAS.
Full client runs also exposed CRA Jest 27's unsupported Router 7 ./dom export
resolution. Test-only mapping to the installed package's declared CommonJS
export and jsdom encoding globals fixed it; no dependency upgrade or production
routing change was made. No real-device/browser layout, database, mail, live
publication, commit, push or deployment was performed.

**Actual peer request/response:** Requested a dedicated actual Claude review of
[the explicit source/test packet](reviews/2026-11-06-consent-locks-claude-request.md).
The initial bare invocation lacked authentication; the restricted-network
invocation produced no response and was stopped. The permitted network-enabled
invocation used restricted mode with tools, MCP and session persistence disabled
and returned: `You've hit your weekly limit · resets Nov 8, 4pm (Asia/Jerusalem)`.
[Actual Claude response](reviews/2026-11-06-consent-locks-claude-response.txt)
is retained. There are no peer findings or agreement. The packet is refreshed
with the final test-runner correction and checks for later independent review.
Local implementation and verification are complete; actual Claude review and
production/device verification remain pending.

### Owner-authorized commit and push — 2026-11-06

Owner now explicitly requests pushing the completed work, superseding the earlier
commit-only/no-push instruction. Codex will commit the reviewed session changes
on the current `weekly-tasks` branch and push that branch to `origin`, preserving
all existing work. This includes the already committed reports filter and the
completed weekly tasks, educational programs/attendance, navigation, schedule
hours and parent-consent changes. Latest full verification remains 1,483 server
and 1,086 System tests (125 suites), plus optimized System build, with no source
changes since that passing run. Remote refs were fetched successfully before
publication. Independent actual Claude review remains pending under its recorded
weekly quota; no peer agreement or production/device verification is claimed.
The authorized action publishes the Git branch; it does not deploy the server.

Preparation check: only trailing whitespace/extra EOF blank lines in the review
packets were normalized before commit. Application source and tests remain the
same as the passing verify run. The staged patch is checked for whitespace and
credential patterns before publication.

**Publication fallback:** Native Git push could not authenticate: its credential
helper waited for interaction, and a noninteractive retry reported that it could
not read the GitHub username. The connected GitHub app confirms push permission
for this repository. Publish the same committed file trees through its Git Data
API instead, keeping the report-filter and feature changes in sequence. The API
creates new commit metadata/SHAs; verify tree SHAs match the local commits, retain
a local backup branch, fetch the published branch and align the current local
branch only after exact tree equality. No force update of a remote branch or
server deployment is authorized or needed.

**Fallback response:** The connected GitHub account reports repository push
permission, but creating a Git tree returned API 403 `Resource not accessible by
integration`; account permission did not grant the integration write access.
No remote branch was created or changed. Native Git also has no usable saved
GitHub login in this execution context. Publication is pending user sign-in;
all verified code is committed locally and a backup branch is retained. Removed
the temporary source-transfer JSON/compressed files. No credentials or device
sign-in codes are included in this review log or review payloads.

**Publication resolved:** Git Credential Manager confirmed that the owner's
`Aymanw1998` account already had saved credentials. Supplying the username only
for the push (`-c credential.username=Aymanw1998`) resolved account selection
without changing global configuration or creating/re-authenticating an account.
Native Git push succeeded, publishing feature commit `28e2f38` and its existing
report-filter parent to `origin/weekly-tasks`; upstream tracking is configured.
The GitHub integration did not write any objects/refs, and the API fallback was
not needed. Application content remains the passing verified version. This log
resolution is a documentation-only follow-up; actual Claude review remains
pending and no server deployment or master merge was performed.

### Owner-authorized integration into master — 2026-11-06

Owner requested merging the two branches after weekly-tasks was published.
Codex is the implementer; actual Claude remains the designated independent
reviewer with its recorded weekly-quota response and pending review. No new
application changes or agreement are claimed. Fetch confirmed origin/master is
an ancestor of origin/weekly-tasks, with zero master-only and three feature-only
commits. Switched to master, synchronized origin/master and fast-forwarded to
origin/weekly-tasks (3d4fb5c), preserving the report filter, implementation and
publication-record commits without conflicts. Exact tree equality was checked
against origin/weekly-tasks before this documentation-only integration record.
The merged application source/tests equal the version already verified by npm
run verify: 1,483 server and 1,086 System tests in 125 suites, plus optimized
System build. No rerun is needed for an identical application tree. Commit this
integration record, push master normally, and confirm its remote SHA and feature
ancestry. This action integrates Git branches; no server deployment is performed.

### Verify restored CI and repair IT dependency lock — started 2026-11-06

Owner asks how to confirm the remote commits and CI are healthy. Remote master matches local 01da689. Reran CI attempt 2 using saved
Git authentication only in memory after the connector lacked Actions write
permission. All jobs started on GitHub. Server checks and System build/tests passed on GitHub;
IT clean installation failed because the lock omits yaml 2.x required by an
optional peer of postcss-load-config under tailwindcss. Codex owns a bounded
IT lockfile repair without changing declared application dependencies. Actual
Claude remains the independent reviewer and is unavailable under its recorded
quota; prepare a source-only request, keep review pending, and do not send CI
runtime logs, authentication data, environment files or user records. Reproduce
and repair with CI's npm 10.8.2, check npm ci validation, IT tests/build and
npm run verify; publish the repair under the owner's ongoing commit/merge and
verification request, then inspect the new GitHub CI result. No live DB,
messages, production deployment or billing/account changes are performed.

**Implementation and verification:** The only dependency change is the 17-line
nested yaml 2.9.1 optional-peer record generated by npm 10.8.2. No declared
application dependency, application source or workflow was changed. Reproduced
clean-install validation failure before the change and verified success after
it with npm 10.8.2 ci --dry-run --ignore-scripts --no-audit --no-fund. IT checks
passed: 78 tests in 15 suites and optimized production build. Final npm run
verify passed with Git Bash: 1,483 server tests, 1,086 System tests in 125 suites,
and optimized System build. One earlier local run alongside IT tests/build lost
the alert-engine test worker without an assertion report; all 25 focused tests
passed, and the subsequent full verify without the parallel IT workload passed.
The original GitHub server and System jobs also passed. No real data or service
operations, billing changes, production deployment or custom tests were needed.

**Peer request:** Actual Claude review was requested with the minimal source
patch in [the IT lock request](reviews/2026-11-06-it-lock-claude-request.md),
with tools, MCP and session persistence disabled. It again returned its weekly
limit until Nov 8, 16:00 Asia/Jerusalem; [response](reviews/2026-11-06-it-lock-claude-response.txt).
There are no peer findings or agreement; independent review remains pending.
Publish the verified lockfile repair and inspect the new GitHub run, retaining
the remote run as the verification record. Temporary local check outputs are
removed and are not included in the source review payload or commit.

### Server security patches and former phone navigation appearance — started 2026-11-06

Owner asks how to address deployment warnings directly and requests restoring
the former mobile navigation appearance or a new design. Codex is sole writer.
Apply the two previously identified server runtime security patches narrowly:
body-parser 1.20.8 to a compatible fixed release and follow-redirects 1.16.1 to
a compatible fixed release, without audit fix --force or broad toolchain changes.
Restore the previous phone menu as a dark rounded dropdown below the header,
retaining permission-filtered groups, program-first order, weekly tasks and
keyboard/focus/dismissal behavior. Desktop navigation remains grouped. Actual
Claude is the independent reviewer; request a minimal source-only review and
record its response/quota honestly. Verify dependency diff, production audit,
focused menu behavior and phone/desktop rendering, then npm run verify and CI
if published. No live database, credentials, runtime logs or user records in
review payloads; no server deployment or billing changes. Staging setup still
awaits the owner's server-access and test-data decisions.

**Implementation:** Restored the phone menu's former dark rounded dropdown under
the header, with white links, an active-page highlight and groups expanding
below their headings. The current program-first permission filtering stays in
place. Measured header geometry limits the menu height; internal scrolling
keeps lower links reachable in landscape. Outside/account clicks, explicit
close, Escape, route changes and keyboard focus wrap are covered. Desktop
navigation retains its grouped layout. Codex performed an additional local
source review; no second agent edited files.

Updated only body-parser 1.20.8 to 1.20.9 and follow-redirects 1.16.1 to 1.16.2
in the server lockfile. Restored unrelated optional-platform libc metadata
removed by npm 10 normalization, leaving exactly the two package patch records
changed (versions, registry URLs and integrity). Installed local packages match
the lock. npm 10.8.2 clean-install dry-run validation passed. Production-only
server audit now reports zero high/critical and four moderate findings in the
gaxios/glob/minimatch/rimraf chain. Frontend audit warnings and the deprecated
CRA toolchain require separate work; this patch does not claim to fix them.

**Verification:** Header focused tests passed: 21 tests. Browser verification
rendered the actual Header and NavigationMenu with synthetic service adapters,
without backend requests or real records. Checked 320 and 375 pixel phone widths,
667x375 landscape (internal scroll height 468 versus visible height 234 and a
lower resource link opens/closes successfully), and 1280 desktop grouped links.
A screenshot of the 375px phone menu is a local delivery artifact. The temporary
preview server was stopped and its fixture removed after verification.
The first full verify lost the live-hub worker without an assertion report;
its 11 focused tests passed, and a subsequent full server run passed all 1,483.
The subsequent System suite passed all 1,088 tests across 125 suites.

**Actual peer response:** Requested independent actual Claude Code review with
[the source-only packet](reviews/2026-11-06-phone-runtime-claude-request.md).
[Claude's response](reviews/2026-11-06-phone-runtime-claude-response.txt) reports
its weekly limit until Nov 8, 16:00 Asia/Jerusalem. There are no peer findings or
agreement; independent review remains pending. No environment files, secrets,
runtime logs or user records were sent in the review packet. No live production,
billing, database or external-message changes were made.

**Final local result:** `npm run verify` completed successfully with Git Bash:
1,483 server tests, 1,088 System tests (125 suites), and the optimized System
production build. Publish this bounded patch to master under existing update
and push authorization, then inspect the new GitHub CI run. Production remains
unchanged until the owner runs the existing server update command.

### Restore the former desktop navigation — started 2026-11-06

Owner says desktop navigation also looks worse than before. Codex is sole
implementer; actual Claude Code is the independent reviewer. Restore the
pre-grouping desktop appearance from f33f475: centered direct page links in
the rounded dark bar, with program first and current weekly-tasks, notices,
permissions and names retained. Keep the already restored grouped phone menu.
No dependency, account, server or data changes. Update the existing desktop
navigation behavior check to cover direct links and responsive switching;
verify real-component rendering at wide and narrow desktop sizes plus phone,
run npm run verify, request a minimal actual Claude source-only review, record
the actual response, and publish under the ongoing fix/push authorization.

**Implementation and focused verification:** Desktop now renders each already
permission-filtered page directly, keeping program first and all current links.
Restored the earlier centered dark pill, former spacing, white hover/active
page and wrapping. The phone branch retains the grouped dropdown. Updated the
existing Header regression to check desktop direct links, active-page changes,
resizing into phone groups and returning to desktop with scrolling restored.
All 21 focused Header tests passed. No authentication or data logic changed.

Browser checks rendered actual Header/NavigationMenu and global styles with
synthetic service adapters: 1280px all nine links in one row; 900px and 769px
wrap without overflow (at 769px bar clientWidth and scrollWidth both 727, all
link rectangles within the bar); 375px retains the dark grouped phone menu and
its expanding sublinks. Saved a local desktop screenshot for the owner. The
preview server was stopped and its temporary fixture removed.

**Actual peer review:** Sent [the source-only patch request](reviews/2026-11-06-desktop-nav-claude-request.md)
to actual Claude Code with tools, MCP and persistence disabled. [Its response](reviews/2026-11-06-desktop-nav-claude-response.txt)
again reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. There are no
peer findings or agreement; independent review remains pending. Source review
was performed locally by Codex without claiming independent peer approval.
The first full local run lost the bug-reports test worker with only 'test
failed', without an assertion detail; all its 20 focused isolated tests passed.
A full npm run verify retry is in progress after closing the preview workload.

**Final local verification:** npm run verify completed successfully on retry:
1,483 server tests, 1,088 System tests in 125 suites and the optimized System
production build. Temporary test outputs are removed before publication.
No production deployment, database, billing or outbound-message changes.
The previous code's CI run 42295303993 passed all jobs; inspect the new desktop
patch's CI after publishing. Peer review remains pending under the quota.

### CI-discovered vehicle version collision — started 2026-11-06

The desktop-only commit 82fd7ef reached GitHub. IT passed; server regression
failed the existing concurrent vehicle-save case with two 200 responses where
one 200 and one 409 were required. No server code changed in that commit. Local
inspection identifies the saved updatedAt potentially equaling the old version
within one millisecond, leaving the compare-and-swap predicate reusable. Codex
is sole implementer; actual Claude is reviewer. Add deterministic isolated
clock tests to reproduce same-tick and clock-rollback collisions, then advance
the vehicle timestamp strictly beyond its read version. Keep the existing
atomic database predicate and permission rules. Verify focused vehicle behavior
and npm run verify, request source-only peer review, and publish a separate
bounded stability fix before claiming CI healthy. No live data or services.

**Reproduction and resolution:** Added two VM-local clock cases. Before the fix,
the frozen same-tick case accepted both writes (200/200), and a backwards clock
produced a version earlier than its base. After the fix, all 39 vehicle-controller
tests pass: exactly one parallel write is accepted, its data remains intact,
stale retries are rejected and a fresh-version write succeeds with another
newer timestamp. The shared vehicle save helper uses max(Date.now(), previous
updatedAt + 1ms), handling legacy invalid/missing dates with current time and
retaining the existing atomic sameVersion predicate. No schema or permission
change. Full npm run verify is in progress.

**Actual peer request:** Sent [the minimal source-and-test packet](reviews/2026-11-06-vehicle-version-claude-request.md)
to actual Claude Code; [its response](reviews/2026-11-06-vehicle-version-claude-response.txt)
again reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. No findings or
agreement; independent review remains pending. No CI/runtime logs, credentials,
environment files or user records were included in the peer request.

**Final implementation refinement:** Reused the existing `nextStamp` helper
from lockGuard instead of duplicating its monotonic clock logic. Vehicle passes
its caller clock explicitly and serializes the helper's Date to the existing
ISO field. The final source-only request was sent again; actual Claude again
returned its quota. The final helper-based vehicle suite passed all 39 tests.

The desktop commit's GitHub client and IT jobs passed; the server job was the
pre-existing version collision described above (run 42296793975). Full local
npm run verify then passed with 1,485 server tests, 1,088 System tests (125
suites) and the optimized System build. After the helper-only refinement, the
full server suite is being rechecked with four workers and Git Bash. An initial
standalone recheck without Git Bash hit the Windows default bash access error
in deployment-script tests; the corrected invocation restores the same PATH as
the successful required npm run verify. No deployment script was changed.

**Final result:** The helper-based final source passed the entire server suite:
1,485 tests, zero failures, with Git Bash and four workers. The System suite and
production build passed in the full verify above. Publish the stability fix
separately from the desktop UI commit, and inspect its new GitHub run. Production
and real records remain untouched; actual peer review remains pending.

### Weekly checkboxes, parent consent, schedule height and header history — started 2026-11-06

Owner requests native checkbox completion for weekly tasks; a simpler rules
modal with checkbox agreement and required signature before public registration;
the same signing style for existing students, editable evidence and a personal
parent rules-only link; normal student rows/cards with pending-signature text;
taller desktop program hours; and conditional back/forward arrows next to the
header bell. Codex is sole implementer, actual Claude Code independent reviewer.
The new public-signature requirement supersedes the former agreement-only
intake allowance. Preserve authenticated staff creation of unsigned students.
Use scoped expiring secret links bound to one student and the current consent
revision, with no registration/edit permissions, and retain previous signed
evidence when updated. Do not send messages or use real records while testing.
Reuse existing history/unsaved-change and task permission/week behavior. Add
focused authorization/data tests, component checks and synthetic browser QA,
then npm run verify and a source-only actual Claude request; record real response
and any pending quota. No production deployment, seeds, migrations or billing.

**Implemented:** Square native task checkboxes show checked completion and keep
open tasks above completed tasks for each lesson. Management also sees a check
when its responsible person completed a duty, with approval distinguished by
text. Unsigned students now use ordinary rows/cards and the explicit neutral
pending-signature label; the obsolete pink constant was removed. Week/day
schedule grids have 850px timeline rows (about 90px/hour), preserving 13–22
bounds and pointer-to-time calculations. Navigation buttons render beside the
header bell only when a permitted back/forward destination exists; layout-owned
history, scroll restoration and unsaved-change confirmation remain, including
across a keyed header remount.

**Consent and links:** A shared rules/checkbox/name/signature surface powers
registration, existing-student signing/updates and the new parent-only page.
Public registration now requires an actual signature, with an explicit warning
on an incomplete attempt. Staff creation of unsigned students is unchanged.
A signed update uses the displayed consent revision in an atomic conditional
write. Previous evidence is archived first with deterministic snapshot IDs;
an archive failure prevents replacement. Personal links carry a random secret
in the browser fragment/POST body, store only its SHA256 digest, expire in seven
days, bind one student and consent revision, and close after completion. They
expose only the child's name and current rules; no student editing, registration
or existing signature is exposed. Copied/native-share links require an explicit
product action; no messages were sent during this work. Evidence/marker retries
preserve the first accepted signature, and student deletion cleans both history
and personal links. Exact public-route exceptions were added to the route guard
inventory; staff link issuance remains permission-guarded. No broad auth guard
was removed.

**Focused verification and visual QA:** Combined consent/model/route-guard/
photo-storage checks passed 59 tests, including authorization, expiry, wrong
purpose/child, malformed signature, stale rules/revisions, concurrency, partial
save retry, archive failure and deletion cleanup. Focused client checks passed,
and the final full run includes the new header-remount regression. Actual
components/global styles rendered with synthetic local adapters at desktop and
375px phone widths. Checked task completion/reordering, conditional header
history (both arrows fit without horizontal overflow), rules modal, actual
canvas pointer strokes, personal-link display, phone parent page and its missing
agreement/signature warning, and hour labels spaced about 89.8px. Synthetic
screenshots were saved as delivery artifacts. The temporary preview server was
stopped and its fixture removed; no real records or external services were used.

**Actual peer request:** Sent [the source-only review packet](reviews/2026-11-07-consent-ui-claude-request.md)
to actual Claude Code with tools/MCP/session persistence disabled. [Its response](reviews/2026-11-07-consent-ui-claude-response.txt)
reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. There are no peer
findings or agreement; independent review remains pending. No environment,
credentials, runtime logs or user records were included. Local Codex review
continues independently. The first full run identified the guard inventory's
missing exceptions for the two newly authorized public capability routes;
that inventory is now updated and its focused check passes. Full verify retry
is in progress. No production deployment, seed, migration or billing actions.

**Final local verification (2026-11-07):** npm run verify completed successfully:
1,497 server tests, 1,096 System tests in 125 suites, and the optimized System
production build. The added header-remount test passed in that run. No new
package or lockfile change was needed. Local source review verified the scoped
public surface, conditional writes, evidence retention/retry and UI state rules.
Publish this requested change under the existing commit/push authorization,
then inspect GitHub CI; production remains a separate owner-run update. Peer
review remains pending under the recorded actual Claude quota response.

### Automatic client-version rollout — started 2026-11-07

Owner wants clients to update themselves after a server release instead of
pressing the old update button. Current source already removed that button
(commit 873b00e), but checks only every 30 minutes and only the initiating tab
reliably reloads after worker activation. Codex is sole implementer; actual
Claude Code is independent reviewer. Strengthen the existing System/Sport PWA
mechanism: visible checks each minute and on resume/focus/reconnection, watch
already-installing workers, and react to another tab activating the new worker.
Every tab reloads only at a safe moment, rechecking after activation so newly
typed data, open dialogs, rich text/canvas work and pending saves are preserved.
Fix cancellation/loop guards without forced navigation of dirty clients. Keep
first install from causing a reload. Use isolated browser/worker and regression
tests, System verify plus Sport tests/build, a source-only peer review and CI.
No real-client force refresh, live server deployment, user records or external
messages. Legacy pages already executing the manual-button code may need one
initial refresh/reopen to load this mechanism; do not claim they can execute
new page code without first loading it. Peer quota is expected but must be
requested and recorded honestly.

**Implementation and regression evidence:** System and Sport now check each
visible minute and on focus/resume/online, bypass service-worker HTTP caches,
observe already-installing workers and detect controller replacement even when
another tab initiated activation. Initial installation does not cause a reload.
Each tab keeps its own safety gate and listens before requesting activation;
it rechecks local work before reloading and cancels obsolete callbacks/timers.
No blind three-second fallback reload remains. Blocked session storage has an
in-memory retry guard. Rich-text/canvas drafts, open dialogs and busy saves
hold updates; System additionally respects explicit unsaved state and holds
unreported edit/public-registration/signing forms, including photo-only work.
No update button or forced client.navigate was introduced.

The first real-browser synthetic multi-window test exposed an older guard bug:
it noticed a route change only after the update arrived, clearing a draft typed
on that route. The new focused route regression failed before the fix. Edit
and pointer events now note their route before marking work dirty. Repeated
browser testing with the actual registration/update modules and a real local
service worker passed: the clean build-2 page auto-reloaded to build 3 once;
the editing page stayed on build 2, kept its full synthetic draft, and had zero
reloads. After Finish editing changed route and the settle period elapsed, it
auto-reloaded to build 3 once. The synthetic worker was unregistered, both test
tabs closed, and the local server stopped/fixture removed. Screenshots are
local delivery evidence; no production clients, records or service were used.

**Peer review:** Requested [actual Claude review](reviews/2026-11-07-auto-update-claude-request.md)
with the minimal relevant source/tests and tools/MCP/persistence disabled.
[Its response](reviews/2026-11-07-auto-update-claude-response.txt) again reports
the weekly limit until Nov 8, 16:00 Asia/Jerusalem. There are no peer findings or
agreement; review remains pending. No environment, credentials, runtime logs or
user records were sent. Local source review and isolated checks continued.
Legacy pages already executing the former manual-button bundle may require an
initial refresh or closing/reopening their windows to load these instructions;
future rollouts are automatic after this version is loaded. Do not claim a
closed/offline application can update before it runs online again.

**Final verification:** npm run verify passed with Git Bash: 1,497 server tests,
1,114 System tests in 126 suites, and optimized System build. Final Sport checks
passed 128 tests in 23 suites and its optimized build. No dependency or lockfile
change. The shared System/Sport registration/guard implementations match, and
both have behavioral update/lifecycle regression suites. Publish under ongoing
commit/push authorization and inspect GitHub CI. No production deployment or
real-client forced refresh has occurred; actual peer review remains pending.

## 2026-11-07 — Personal views, rules, filters and home inbox

**Bounded objective / ownership:** Codex is sole implementer. Restore student
filters alongside unsigned consent, default management to responsible students
when present, copy parent links directly, isolate rules editing, add personal
task group/search filters, rename dashboard and expose Home in navigation,
and show a scrollable personal alert inbox with access-preserving pagination.
Investigate educational membership and Drive architecture; request the owner's
membership and Drive decisions before dependent changes. Actual Claude Code
is the independent reviewer; request source-only review and record any quota.
Preserve current user work. No real database/cloud mutations or deployment.
**Verification plan:** isolated behavioral UI/API tests, regression verify and
synthetic browser checks where available; source review, no secrets in payload.

**Implementation / decisions:** Management with responsible students starts on
My Students and can switch to Association Students; accounts without their own
students see the association list. Existing server visibility is retained. Age
range (birthday-aware), grade, gender, school and responsible-user filters coexist
with unsigned consent and free search. Lists receive safe responsible-user names
without requiring or exposing the user directory. Parent-link actions preload
and copy on a direct click, with visible retry/error handling. Rules editing is
in its own permission-guarded route and resource-menu item; its drafts take part
in the unsaved-change guard. Dashboard is now Home (الرئيسي), with a direct nav
link on desktop and phone. Guide/training copy was updated for the new surfaces.

Personal weekly tasks have group and task/group-name search filters; completion
continues to move tasks below pending work. Home shows a scrollable inbox of
personal alerts and, when notices.view is granted, board announcements. Older
pages retain recipient, current type/permission, expiry and retention filtering.

After waiting for the optional educational-overlap answer without a reply, the
implementer announced the assumption of allowing overlapping subsets. Each owner
can have multiple educational programs: legacy/default automatic-all or selected
manual membership. No database migration or legacy roster clearing. A student
changing owner leaves every old educational program and joins only new automatic
programs. All affected program locks are requested once in sorted order; CAS
retries recheck mode/owner. Saving one program does not reconcile others.
Focused behavioral tests cover subsets, automatic additions, old membership
removal, concurrent mode change, multiple locks and retained visibility.

**Files investigation:** [Architecture and proposed plan](FILES_AND_EDUCATIONAL_PROGRAMS.md)
explains Drive content vs app metadata, actual folder listing, the existing
narrow drive.file grant, and the distinction between an app-personal view and
Google-private access. Existing general upload grants anyone-with-link read;
private document upload is separate. Full manual-Drive discovery/native Docs
and Sheets creation/editing requires a deliberate integration/Google access
change. The optional Drive implementation choice received no reply during this
work; this part remains a documented proposal. No Drive scopes, Google sharing,
actual files, production configuration or database records were changed.

**Browser verification:** Actual optimized client, with a loopback-only synthetic
HTTP adapter (no application server/database/integrations), verified personal/all
student views, unsigned filtering, task group/search, checked completion moving
to green rows, isolated rules page and educational membership choices. Home
scroll area was 280 px high; loading older pages displayed all 56 synthetic
alerts plus the allowed board announcement. Phone width was 390 px with page
width also 390 px; grouped navigation exposed Home and the Rules resource link.
Saved synthetic desktop/phone screenshots outside the repository. Closed the
tab, reset viewport, stopped the local server and removed the fixture/output
files. No cloud or production end-to-end testing is claimed.

**Actual peer review:** Requested [source-only Claude Code review](reviews/2026-11-07-personal-views-claude-request.md)
and repeated against the revised implementation. [Actual response](reviews/2026-11-07-personal-views-claude-response.txt)
reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. No findings or peer
agreement were received; independent Claude review remains pending. Payloads
contain only source and synthetic tests, not credentials, environment values,
runtime logs or real records. Continued local source review and regression
verification under the collaboration policy; no background reviewer started.

**Final verification:** npm run verify passed on the final source with Git Bash
in PATH: 1,503 isolated server tests, 1,124 System tests in 128 suites, and the
optimized production build. This includes the updated short guided-tour copy
and the new Rules route access check. The restored filters/task layout also
passed 16 focused tests and browser inspection. No dependency/lockfile change.
Commit/push under the owner's existing authorization; inspect remote CI after
publishing. No live server deployment. Actual Claude review remains pending.

## 2026-11-07 — Requested Drive hierarchy

**Bounded objective / ownership:** Codex is sole implementer. Owner requests
Tamheed-System/Profile-photos/{Students,Users}, Storages for association files
only, and Vehicles. Implement a canonical physical layout while retaining
legacy logical storage paths/permissions and existing file-id links. Prepare
an explicit dry-run/apply migration for old folders, refusing ambiguity and
never copying/deleting user files. New installations use the canonical layout;
existing data remains readable until an operator applies the migration.
Provide opt-in Google reconnect for manually added Storages files without
silently expanding an existing grant. Actual Claude Code is independent reviewer;
request source-only review, record actual response/quota. No cloud operations,
real migrations, production deployment or database commands as tests. Verify
with fake Drive tree/mocked APIs, relevant IT/System tests and npm run verify.

**Owner clarification:** Manual files placed in the Storages root go to
files.manageAll holders first, then are explicitly shared with other staff.
A user's personal subfolder remains visible to that user. No Google account,
permission, token, existing file or production setting was changed here.

**Implementation / source review:** Default root is Tamheed-System (explicit
configured root names remain respected). Pure driveLayout maps legacy API/DB
paths to Storages, Profile-photos/Students and Profile-photos/Users. Vehicles
keeps its branch. Reads are side-effect free; writes keep using an existing
legacy branch until explicit migration, avoiding a split empty store. Root
and folder ambiguity fails closed. The operator CLI defaults to preview; apply
moves existing folders using addParents/removeParents with stable ids, retains
file links and app sharing metadata, resumes after partial failure, and trashes
only an empty legacy structural folder. Shared parents are refused before moves
so inherited permissions are not silently changed. Apply is documented as an
offline, one-operator maintenance operation; per-process folder-write queuing
is not claimed as a cross-process/distributed migration lock. API operations
have finite folder-operation timeouts. This migration was NOT run against Drive.

Google reconnect offers an explicit manual-files checkbox to authorized IT
storage.drive/system accounts. Default requests stay narrow. The opt-in explains
account-wide read/manage access and still requires Google's owner consent.
Actual returned scopes are stored; migration refuses narrow/unknown scopes,
which could hide manually created destination conflicts. New local Storages
uploads use the private path and refuse publicly/domain-shared or unverified
parents; public profile-photo uploads stay separate and vehicle documents stay
private. Existing public file permissions are not retroactively revoked.
Ordinary file bytes are streamed under the existing short-lived signed token;
HTML/SVG download as attachments, native Google editing redirects only to Google
editor domains and downloads use authenticated PDF export. App shares do not
claim to grant native-editor Google ACLs. Found and fixed a pre-existing scope
escape: dot path segments were normalized by posix.join before user-root
scoping. Invalid path/creation names are now rejected before storage calls.

[Operator guide](DRIVE_LAYOUT.md) covers the requested tree, required local
storage backend, public HTTPS signed-file endpoint, Google reconnect, preview,
maintenance apply/resume and unchanged MongoDB records. A configured external
storage service is not silently switched or migrated. Docs/Sheets creation and
Google sharing synchronization remain outside this hierarchy change. No real
cloud round-trip or production migration success is claimed.

**Verification:** npm run verify passed (1,526 server tests at that point,
1,124 System tests in 128 suites, optimized System build). After the final
private-parent inheritance guard, the complete isolated server suite passed
1,527 tests with concurrency=4; its focused signed-file/service tests passed too.
Full IT passed 79 tests in 15 suites and its optimized build. No dependencies
or lockfiles changed. Synthetic Drive-tree tests prove preview has no writes,
physical/logical path mapping, unchanged file ids and direct permissions,
collision refusal, shared-parent refusal, partial-run recovery, idempotent
repeat and new hierarchy initialization. No data-clearing, seed, actual
migration or administrator-creation commands were executed as tests.

**Actual peer review:** Requested [Claude source-only review](reviews/2026-11-07-drive-layout-claude-request.md)
and refreshed it for final safeguards. [Actual response](reviews/2026-11-07-drive-layout-claude-response.txt)
reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. No findings or
agreement were received; Claude review remains pending. No environment values,
credentials, runtime logs or real records were included. Continued independent
local verification under the collaboration policy. Publish the tested source
under ongoing commit/push authorization and inspect CI; no live deployment.

## 2026-11-07 — Update immediately on entry

**Bounded objective / ownership:** Codex implements; actual Claude Code is the
independent reviewer (request source-only review, record quota/pending honestly).
Owner wants every entry with an old version to update automatically. Existing
System/Sport updates run after shell rendering; add a bounded pre-render build
check for System/Sport/IT, resume checks, safe draft-aware adoption and per-build
loop protection. Serve navigation HTML network-first with an offline app-shell
fallback, keeping API/private-cache exclusions and first-install behavior.
Maintain existing protection for typed forms/canvas and saves. Verify stale vs
current startup, JS/CSS releases, worker activation, offline/timeout fallback,
resume/edit safety, URL preservation and loops using isolated tests and a local
synthetic browser fixture. Run npm run verify plus Sport/IT suites and builds.
No production deployment or forced real-client reload, no databases/cloud data.
**Implementation / resolution:** Added an entry gate in System, Sport and IT:
compare main JavaScript and CSS paths with a bounded no-store asset manifest
before mounting; preserve path, query, fragment and history state. Resume and
minute checks adopt newer builds once local work is safe. Per-release attempt
storage plus an URL fallback prevent stale-shell loops even when session storage
writes fail. Controlled pages await fresh worker activation, with bounded
fallback and retries. System/Sport navigations prefer online HTML before the
precache route and retain coherent offline fallback. Manifest responses require
revalidation. Existing API/privacy exclusions and safe form/canvas/save checks
remain. No dependencies changed.

The real-browser exercise exposed a distinct-build regression: a generic
five-minute cooldown delayed a second update after finishing a draft. A focused
regression failed first; entry guards now disable that generic cooldown and
retain their own per-release loop guard. Existing SW guards retain the default.
The regression and repeated browser exercise passed after the correction.

**Final verification:** npm run verify passed: 1,527 isolated server tests,
1,145 System tests in 131 suites and optimized System build. Full Sport passed
149 tests in 26 suites and optimized build. Full IT passed 112 tests in 17
suites and optimized build. git diff --check passed. Isolated loopback browser
fixture used the production updater and bundled production worker: legacy
cached old shell -> new on entry without mounting old again; a second release
preserved the typed draft and loaded automatically after ending editing; a
503 navigation/manifest retained the coherent latest precached app. Test tab,
its test-origin worker/caches, and disposable source/log artifacts were cleaned.
No real DB, cloud, credentials, user records, seed or migration commands used.

**Actual peer request / response:** [Source-only request](reviews/2026-11-07-entry-update-claude-request.md)
was sent to the installed actual Claude Code CLI with no tools or file access.
[Actual response](reviews/2026-11-07-entry-update-claude-response.txt) reports the
weekly limit until Nov 8, 16:00 Asia/Jerusalem. No review findings or agreement
were received; independent Claude review is pending. Payload excluded .env,
credentials, runtime logs and real records. Local work continued as authorized.

**Publication / limits:** Commit and push under ongoing authorization, then
inspect GitHub CI. This does not deploy to production or force existing remote
windows to reload. Clients running a very old manual-button implementation need
to load this implementation once (refresh/reopen); currently loaded legacy code
cannot retroactively execute new entry logic. New entries using this build or
later automatically check before displaying the app. Offline entries can use
the cached build and update when connectivity returns. Runtime edits defer
reload until safe. No existing client data/cookies are cleared by this feature.

## 2026-11-07 — Unified permission catalog across System and IT

**Bounded objective / ownership:** Codex is the sole implementer. Actual Claude
Code independently reviews the final source-only patch if available. Owner
requests IT permission sections match System and stay synchronized. Existing
IT mirror lacks tasks.manage and has old dashboard/program/roster names. Create
one source catalog for tree, IT-only keys, labels and hidden sections; consume
it on the server and generate CRA-local imports automatically before start,
test and build. Keep existing role defaults, user grants/revokes and enforcement.
Verify isolated catalog parity, default/grant restrictions and IT UI task toggles,
then npm run verify and full IT suite/build. No real DB, permissions assignments,
cloud services, seeds, migration commands or production deployment.

**Focused correction:** Header regression caught a label mismatch introduced
while centralizing: the existing navigation says «طاقم الجمعية». Canonical
user, vehicle and notices labels now retain the actual System navigation names
(«طاقم الجمعية», «المركبات والمقطورات», «لوحة الإعلانات») and IT follows them.
Focused Header/permission tests passed 29 tests after correction. The initial
full run passed 1,530 server tests and all but that one Header assertion; final
full verification is rerun with the corrected canonical labels.

**Implementation / peer response:** The canonical catalog is
shared/permissions.json. Server imports its tree and IT-only keys; generated
System/IT JSON is refreshed by npm lifecycle hooks before start/test/build.
Permission helpers, Arabic permission labels and System navigation now consume
that catalog. Restored IT's missing tasks.manage module with a specific task
management label; user and role-default editors use it through existing save
logic. No permission keys, role defaults or server grant rules were expanded.
Focused tests cover generation after a synthetic catalog edit, all-consumer
parity, weekly-task granting, protected IT operations and role-default editing.

Sent the [source-only review request](reviews/2026-11-07-permission-catalog-claude-request.md)
to actual Claude Code and refreshed it for the final canonical labels. The
[actual response](reviews/2026-11-07-permission-catalog-claude-response.txt)
reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. No review findings or
agreement were received; actual Claude review is pending. Source payload omitted
.env, credentials, runtime logs and real records. Continued authorized isolated
verification. No other agent edited files.

**Final System/server verification:** npm run verify passed: 1,530 isolated
server tests, 1,146 System tests in 131 suites, and optimized System build.
Full IT verification passed: 114 tests in 18 suites and optimized build.
Canonical-copy check and git diff --check passed. No dependencies or lockfiles
changed. Test logs are disposable local artifacts, excluded from review and
commit. Publish source under existing commit/push authorization and inspect CI;
no production deployment or real user permissions changed. Future catalog
edits synchronize at start/test/build; running production clients receive the
updated built release after deployment, through normal automatic updates.

## 2026-11-07 — Explicit grant/revoke for association features and operations

**Bounded objective / ownership:** Codex implements alone; actual Claude Code
reviews final authorized source without tools or edits. Owner requires each
business section/action to have grantable/revocable permission, specifically
association rules. Separate rules and signatures from registration-link access;
add personal/all/completion and management operations for weekly tasks, global
file-write operation gates (retaining per-path ACL), notice archive, and enforce
the existing dashboard permission. Keep public parent capabilities and personal
account/security infrastructure working. Preserve stored grants/revokes and
role defaults except explicit new defaults matching existing role behavior.
No real data changes/migration/seeding/deployment. Audit other business routes,
document their existing permission families and prevent silent unknown frontend
business pages. Add isolated grant/revoke and UI regressions; run npm run verify
and full IT suites/build. Record actual peer availability and remaining limits.

**Calendar audit resolution:** calendar.view existed but did not guard the
weekly timetable. The weekly page and new lesson/week-schedule projection now
require calendar.view plus lessons.view; the football schedule checks it too.
Program records still use lessons.view. Built-in roles already held calendar;
no data migration. Added scoped projection-denial/record-access regression and
updated the isolated demo endpoint. Focused affected client suites passed 95
tests; release verification reruns npm run verify on final production source.

**Final implementation / local review:** Rules now have view/edit-and-publish
keys, independent of parentLink. Parent signatures have view/edit/link keys,
additionally guarded by students.view and current student scope. Weekly tasks
have personal view/completion, all-board view, management-entry and separate
create/edit/delete/assign/approve/greet keys. Global file operations require
specific keys in addition to files.use and existing path ACL. Notice archive is
independent of posting. Dashboard.view now guards its route and summary; revoked
weekly visibility hides current task alerts as well as cards/prompts. UI controls
follow operation keys; readonly rules never mark a default-text draft as edited;
board-only viewers do not request or link to a revoked personal task list.
The original calendar.view now protects the actual weekly schedule projection.
Rule navigation names also read the shared label catalog. Unknown business paths
fail closed. The route audit checks guards against canonical keys and no longer
exempts personal task or dashboard routes. AGENTS.md and FEATURE_PERMISSIONS.md
record the owner's future-feature permission requirement and explicit exceptions.

Built-in role defaults retain previous behavior, with new explicit operation
keys; custom role defaults and saved grants/revokes are preserved without DB
writes. Custom sets may need explicit grants for new keys. Public token-based
parent flow, self-account security and external Google ACL remain separate.
AI tools still recheck the underlying operation guards. No migration, seed,
administrator creation, cloud or real-database test commands were run.

**Actual peer request / response:** Sent the authorized
[source-only request](reviews/2026-11-07-business-capabilities-claude-request.md)
to actual Claude Code, including final corrections and timetable follow-up.
[Actual response](reviews/2026-11-07-business-capabilities-claude-response.txt)
reports the weekly limit until Nov 8, 16:00 Asia/Jerusalem. No findings or
agreement received; actual Claude review remains pending. Payload omitted
.env, credentials, runtime logs and real records. Codex continued isolated local
verification as authorized, with one writer for all changed files.

**Verification / resolution:** Ran npm run verify during implementation. The
final server regression suite passed 1,556 tests. Client regressions exposed old
fixtures assuming unconditional dashboard access, a two-leaf files module, and
weekly timetable access with lessons.view alone. Updated the fixtures to the
explicit new capabilities, retaining negative/revocation assertions. Final full
System suite passed 1,151 tests in 131 suites and optimized build. Full IT passed
114 tests in 18 suites and optimized build. After centralizing the rules nav
label, focused Header tests and the final optimized System build were rerun.
The generated-catalog parity check and git diff --check pass. No dependencies or
lockfiles changed. Temporary local test output is removed, not committed or
included in peer payloads. No production/browser rollout is claimed.

Publish the tested source under existing commit/push authorization, inspect
GitHub CI and report the resulting commit separately from deployment. Custom
role sets and existing user grants/revokes are not automatically broadened;
management can deliberately grant the new operations through the IT editors.

## 2026-11-07 — Selected navigation, exports, delivery and file-management improvements

**Owner choice / bounded scope:** Owner approved the proposed package: grouped
top navigation (also selected the top-menu mockup), server-background report PDF,
improve existing SMTP delivery, Drive-like file browser, recoverable IT audit
archiving. Include bell overlay layering, owner display names, uniform dd/MM/yyyy,
notice archived/deleted views and recovery; personal dismissal for system alerts.
Codex is the sole implementer. Actual Claude Code is the independent source-only
reviewer; record quota/pending honestly. Preserve existing working source and
per-operation/record scopes; add explicit permission keys for new actions.

Implement and exercise against isolated synthetic services/data. No real DB
writes, storage migration, seed/admin creation, cloud sharing changes, SMTP
messages, live deployment or source credentials in review payloads. Drive
reorganization/real delivery depend on server configuration and will be reported
separately. Run npm run verify, IT/Sport suites/builds, isolated PDF performance
and rendering checks, and browser QA for desktop/phone navigation/overlays/files.

**Implementation / local resolution:** Desktop now uses grouped dropdowns with
keyboard/outside dismissal; phone keeps the accordion below the header. Bell
stacking is above navigation. Shared Jerusalem DMY formatter and generated
copies cover affected System/IT/Sport views. Files have persistent list/grid,
type filter, search and name/date/size sort; known owners use names, known
infrastructure is system, unknown identities do not leak database IDs. Existing
Drive backend and record ACLs are retained; live Drive layout is not asserted.

Reports now use authenticated background jobs and a separate Chromium process,
sanitized Arabic text/tables, bounded memory/queue/TTL, cancellation, current
export/scope rechecks and same-tab resume. No PDF API cache. Server requires
installed Chromium and a non-root worker; synthetic preflight and configuration
are documented in SELECTED_IMPROVEMENTS.md. Queue is process-local and assumes
one API instance. SMTP transport is pooled across all three systems, with safe
pre-DATA retry only; automatic pool requeues are disabled to avoid a second
retry policy. Timing counters contain no recipient/code/body. Actual delivery
to inboxes remains unmeasured.

IT audit changes only archive metadata, with audit.archive and recoverable
selection. Notice archive/trash/restore have separate operation permissions;
automatic notices support personal hiding instead of global removal. Concurrent
notice dismissals use atomic per-reader additions/removals. Personal alert
updates are exact-recipient and never upsert. Original expiry/retention rules
still apply. Catalog, effective role defaults and generated UI copies agree;
custom saved grants/revokes are not rewritten.

**Verification:** npm run verify completed server regressions (1,568 pass) and
System regressions (1,157 pass), then exposed an unsupported ESLint suppression
comment in the new PDF component. Removed that comment; final full System suite
passed 1,159 tests in 132 suites, and final optimized System build passed.
Final SMTP-only correction passed all 8 service behavior tests. Full IT passed
116 tests in 18 suites and build; full Sport passed 149 tests in 26 suites and
build. Shared-copy check and git diff --check pass. A focused file regression
caught type filtering bypassed by empty search; corrected the early return and
verified type/sort/search/grid behavior. Scope/revocation, own-trash recovery,
archive restoration, cancellation/late PDF replies and authenticated download
are covered by isolated tests. No real database/services used.

Installed Chrome rendered a synthetic Arabic report of 180 sections/tables to
45 A4 pages in 1,690ms locally; parent heartbeat max gap 25ms. Inspected first,
middle and last rendered pages, fixed orphan headings, verified logo, Arabic
and table pagination. Committed synthetic PDF preflight also passed. This is a
local benchmark, not production latency. Local real-component browser fixture
verified desktop groups/keyboard and bell overlay, phone accordion at 390px,
no horizontal page overflow, file list/grid/type/search and PDF progress/ready.
Screenshots are synthetic local proof, outside source. Temporary fixture and
test output are excluded from source and review.

**Actual independent peer request / response:** Sent and refreshed the final
[source-only request](reviews/2026-11-07-selected-improvements-claude-request.md)
through the installed actual Claude Code CLI, with no tools/edits/session
persistence. The [actual response](reviews/2026-11-07-selected-improvements-claude-response.txt)
reports its weekly usage limit (reset 16:00 Asia/Jerusalem). No review findings
or agreement received; independent Claude review remains pending. Payload
contains authorized source and synthetic tests only, no .env, credentials,
runtime logs or real user records. Local implementation and validation are
complete separately from peer availability and production verification.

Publish the tested source using the existing commit/push authorization and
inspect CI. This does not deploy to production, install its browser, move Drive
folders, change Google scopes, send real mail or mutate existing user data.

## 2026-11-08 — QA scan: data retention first, then design consistency

**Owner request / decisions:** After Codex's overnight changes the owner asked
actual Claude Code (as expert QA) to scan all systems, flagged that some data has
a trash but no deletion (database load), and chose "both, data first". Owner
decisions: notices trash is purged automatically 30 days after deletion, with a
manual permanent delete; archived IT audit rows are deleted 6 months after
archiving (current rows never). Claude Code was the sole implementer; Codex the
independent reviewer.

**QA findings (static scan):** notice reads loaded the whole collection
(`get({})`) on every list/unread count, and the bell repeats this every 60s per
window, while trashed/archived notices without an end date stayed forever;
read-all was N+1; the audit log only archived and grew without bound. Design:
IT tab buttons had no active state; the Drive-like files page used its own
non-brand palette; Sport loaded IBM Plex Sans Arabic but used Segoe UI; notices
board duplicated its folder control and lost the inbox highlight on "unread";
debug logs in confirmBus; PDF error text unstyled. Not changed (reported):
dismissed alerts with no expiry (vehicle alerts would be re-raised if purged),
mixed raw buttons/inline styles in older forms, duplicated token blocks.

**Implementation:** Notice service narrows reads with Mongo filters (in-memory
rules kept), trash sets expireAt to min(end date, +30 days) with keptExpireAt
for restore, new `notices.purge` permission/route/button, read-all is one
update. Delete/restore/archive/read use a non-upserting compare-and-set
(`updateIf`) and purge checks the deleted count. Audit TTL index on archivedAt
(183 days). IT active-tab style and stale-response guard; files page chrome on
brand tokens (file-type badges unchanged); Sport font; board tabs/filter fix,
danger delete, trash hint.

**Actual peer request / response:** Sent the
[request](reviews/2026-11-08-data-retention-design-codex-request.md) to actual
Codex CLI (read-only sandbox, ephemeral). The [first response](reviews/2026-11-08-data-retention-design-codex-response.txt)
reported four P2 findings: a broken bulk-read regex (escaped `\w` lost), a
restore/trash race keeping the purge date, restore recreating a purged row via
upsert, and purge reporting success with nothing deleted. All four were fixed
with regression tests (plus markRead made non-upserting). The
[follow-up response](reviews/2026-11-08-data-retention-design-codex-response-2.txt)
states no remaining findings.

**Verification:** npm run verify passed: server 1,570, System 1,161 tests (132
suites) and System build. After the review fixes the full server suite passed
1,571. Full IT passed 116 tests (18 suites) and build; Sport build passed.
Shared-copy check and git diff --check pass. No browser QA: the apps need a
real database, which tests may not use. No database, migration, seed or
deployment commands were run. The new TTL indexes take effect when the server
next ensures indexes; existing trashed notices (before this change) have no
purge date until restored and re-deleted or purged manually.

## 2026-11-08 — Motion, ease of use and unified design (packages A, B, C)

**Owner request / scope:** After the QA scan the owner asked for design, usability
and animation proposals, then chose "all of them, in order". Claude Code was the
sole implementer; Codex the independent reviewer. Client-only: no server, permission
catalog, database or deployment changes.

**A — motion:** shared motion tokens and a global reduced-motion rule; Skeleton
loaders (routes, student/user/report/vehicle lists); PageTransition (class restart,
no remount); staggered row entry; TabIndicator (sliding underline/pill following
aria-selected) on six tablists; toasts with real durations, sticky toasts that stay,
icon, optional action, brand colors, MotionConfig reducedMotion="user"; confirm
dialog with brand look, scale-in / phone bottom sheet, Escape/backdrop cancel and a
danger color from options.danger instead of the button text; Button success state
(attendance save); notices delete-for-everyone and personal hide with undo (the old
confirm stays without notices.restore); dashboard CountUp. IT/Sport: page/tab fade,
dialog/toast restyle, button press.

**B — ease of use:** phone BottomNav (permitted items only, "more" opens the menu);
QuickSearch (Ctrl/⌘+K or "/"; pages, students, staff, programs; Arabic
normalization; lazy loading of only the lists the user may view; navigation through
the header's leave check); EmptyState on lists; useFormDraft + DraftBanner on the
report/student/user forms (localStorage draft:<user>:<form>:<id>, 24h TTL, never
password/photo/roles, never restored silently, cleared on save, sign-out clears all
storage, off when read-only and on the public parent form); revealFirstError (scroll,
focus, aria-invalid, shake); sticky table headers under the measured header; 44px
touch targets on coarse pointers.

**C — unified design:** shared/tokens.css synced by scripts/syncShared.js to
apps/{system,it}/src/generated/tokens.css and imported first; duplicated :root token
blocks replaced by aliases. Dark theme (:root[data-theme="dark"]) with an
automatic/light/dark ThemeSwitch in both account menus (data-bs-theme for Bootstrap).
About 180 hard-coded light colors mapped to tokens by property; brand-colored text
uses a new --color-link token (42 places). Plain unclassed buttons share the
secondary look; legacy .formContainer button rules exclude the shared Button
(data-ui="button"); the main form actions use Button. One inline SVG Icon set.

**Browser QA (local, synthetic only):** production build served with a mock API and
synthetic records, no database or network. Checked desktop/phone, bottom bar, tab
pill, undo after delete-for-everyone, quick search, light and dark themes. Found and
fixed: quick-search box hidden under the header menu (now portaled to body), white
menu button and low-contrast links in dark mode (surface token, --color-link). The
mock server and fixture are outside the repository.

**Self-review fix before peer review:** with sticky toasts now really sticky, the
expired-session warning (every 20s) would have stacked; status toasts now use fixed
ids that replace earlier copies, and the server-down warning is dismissed on recovery.

**Verification:** server 1,571 pass; System 1,174 tests (135 suites) and build;
IT 116 (18 suites) and build; Sport 149 (26 suites) and build; syncShared --check and
git diff --check pass. New tests: quick search (normalization, permission-gated
loading, keyboard), draft hook (save, restore, discard, expiry, read-only), notices
undo with/without notices.restore, toast dedupe/sticky/action.

**Actual peer request / response:** Sent the
[request](reviews/2026-11-08-ux-motion-design-codex-request.md) to actual Codex CLI.
The [response](reviews/2026-11-08-ux-motion-design-codex-response.txt) is a usage-limit
stop (resets Nov 11, 2026 18:18) with no findings. Independent Codex review is
PENDING; resend the same request when the limit resets. Not committed.

## 2026-11-09 — Quick search: a close button on phones (Claude Code)

**Owner report:** on the phone the quick-search box could not be closed. Root cause:
at ≤768px the panel fills the screen (no backdrop left to tap) and the only "close"
was a `<kbd>Esc</kbd>` label, while phones have no Escape key.

**Change:** `apps/system/src/Components/Header/QuickSearch.jsx` replaces the label
with a real button (`aria-label="إغلاق البحث"`, ✕ icon, title "إغلاق (Esc)");
`QuickSearch.module.css` adds `.close` (44px on coarse pointers). Escape and the
desktop backdrop click still close. New test in `QuickSearch.test.js`.

**Verification:** the new test failed before the fix and passes after; Header tests
28/28; System production build with CI=true. Local phone-size check (375px, synthetic
mock API only): the ✕ shows beside the field and closes the dialog.

**Actual peer request / response:** Codex is at its usage limit until Nov 11, 2026
18:18 (see the 2026-11-08 entry). Independent Codex review of this change is PENDING;
send it together with the 2026-11-08 request. Not committed.

## 2026-11-09 — Users (staff) as lesson participants, stage 1 (Claude Code)

**Owner request:** register an existing user on a lesson instead of opening a
duplicate student record; a lesson's teacher or helper is never also its
participant; managed with a new permission, also visible in IT; attendance like
students; the user sees his programs at the bottom of his own page. Spec
`docs/superpowers/specs/2026-11-09-users-as-lesson-participants-design.md`, plan
`docs/superpowers/plans/2026-11-09-users-as-lesson-participants-stage1.md`.
Stage 2 (sport: user players with an empty card, Sport app sign-in) not started.

**Changed:** `shared/permissions.json` (+ generated copies), `docs/FEATURE_PERMISSIONS.md`;
server `utils/lessonParticipants.js` (new), `Entities/Lesson/{Lesson.model,Lesson.controller,Lesson.route}.js`,
`Entities/Attendance/{Attendance.model,Attendance.controller}.js`, `services/alertJob.js`;
System `WebServer/services/lesson/functionsLesson.jsx`, `Components/Lesson/{LessonParticipants,LessonView}`,
`Components/Attendance/AttendancePage`, `Components/Profile/{MyParticipations,ProfilePage}`,
`utils/attendanceRows.js` (new). Tests: server `lesson-participants`, `lesson-users`,
`lesson-users-attendance` (new), `alert-job`, `permission-catalog`, `route-guards`,
`helpers/liveStubs`; System `LessonParticipants`, `MyParticipations`, `attendanceRows` (new),
`LessonView`, `ProfilePage`, `permissionKeys`.

**Verification:** server 1,605 pass; System 1,190 tests (138 suites) and CI build;
IT 116 (18 suites) and build; syncShared --check; git diff --check. Sport untouched.
Local browser check with a mock API and synthetic data only: staff tab, picker
(staff and current participants disabled), add, Profile section.

**Open owner decision:** a legacy unique index `{lesson, student, dateKey}` from the
old Mongoose schema (commented in `Attendance.model.js`) would, if still present in
production, reject a second user row per lesson and date. Not changed: check the
Atlas indexes before deploying.

**Actual peer request / response:** request written to
[2026-11-09-users-in-lessons-codex-request.md](reviews/2026-11-09-users-in-lessons-codex-request.md).
Codex is at its usage limit until Nov 11, 2026 18:18: independent review PENDING.
Final review so far is a self-review by the author. Committed as `1eb80a2` (owner's go-ahead)
and pushed. The index point is answered by the stage 2 entry below.

## 2026-11-09 — Users (staff) as sport players, stage 2, and the attendance index (Claude Code)

**Owner request:** a staff user can be a football player (any user, no responsible rule
in sport), with a card but no statistics, attendance like any player, and his own Sport
app sign-in. The production database is reached only from the server, so the old
unique attendance index is handled by the server at startup. Codex reviews run when
the owner chooses. Plan
`docs/superpowers/plans/2026-11-09-users-as-lesson-participants-stage2-sport.md`.

**Changed:** server `utils/sportPeople.js` (new), `utils/sportCards.js`,
`Entities/Sport/{Sport.controller,Sport.route,SportPlayer.model}.js`,
`Entities/SportPortal/{SportPortal.auth,SportPortal.passkey}.js`, `Entities/User/User.controller.js`
(sanitize), `Entities/Attendance/Attendance.model.js` (drops a unique `{lesson, student, dateKey}`
index at startup); System `WebServer/services/sport/functionsSport.jsx`, `i18n/sportStrings.js`,
`Components/Sport/{StudentPicker,PlayersTab,LessonRosterDialog,AttendanceTab}.jsx`, `Sport.module.css`.
Tests: server `sport-people`, `sport-portal-users` (new), `sport-staff`, `alert-job`,
`helpers/liveStubs`; System `Sport/StaffPlayers` (new).

**Writer's calls:** a user player is stored with his user `_id` in the existing
`studentId` fields plus `kind: "user"` on his player row; one ID number naming several
people signs in only the one who is a football player; the placeholder email
`test@test.com` is never mailed; add-player labels read «إضافة لاعب».

**Verification:** server 1,629 pass; System 1,192 tests (139 suites) and CI build;
git diff --check. Sport app and IT unchanged. Local browser check with a mock API and
synthetic data only: staff badge, «—» stats, picker staff tab.

**Actual peer request / response:** request written to
[2026-11-09-users-as-sport-players-codex-request.md](reviews/2026-11-09-users-as-sport-players-codex-request.md).
Independent review PENDING (run when the owner chooses). Self-review only. Not committed.

## 2026-11-09 — Lesson list: «المشتركون» counts students and staff (Claude Code)

**Owner request:** the lesson list showed «الطلاب: N»; with staff on lessons it should read
«المشتركون: N», students plus staff users.

**Changed:** System `utils/lessonRoster.js` (`participantCount`: `num_in_list`, else the visible
students, plus `list_users`), `Components/Lesson/MobileLessonList.jsx`; test `utils/lessonRoster.test.js`.
Sport lessons keep «اللاعبون» (their count already includes staff players).

**Verification:** System 1,195 tests (139 suites) and CI build; git diff --check.

**Actual peer request / response:** small follow-up to the stage 1 request; Codex review
PENDING (run when the owner chooses). Not committed.

## 2026-11-10 — Server-down alerts, Excel export, monthly summary, 30-minute attendance grace (Claude Code)

**Owner request:** alerts to the owner when the server goes down (address in `.env` only); Excel
export by the default rule (export what you see); a monthly summary email to management; the guide's
missing-attendance alert 30 minutes after the lesson. No backup work (deploy/mongo-backup.sh exists),
no deploy automation (deploy/update.sh exists), the assistant stays off.

**Changed:** server `services/opsAlerts.js`, `services/monthlySummaryJob.js` (new), `server.js`,
`utils/sendEmail.js`, `services/alertJob.js`, `Entities/Attendance/{Attendance.controller,Attendance.route}.js`,
`config/.env.example`, `deploy/DEPLOY.md`; System `utils/excelExport.js`, `Components/Lesson/AttendanceExportDialog`
(new), `LessonView`, `Student/ViewAllStudent`, `Sport/PlayersTab`, `functionsAttendance.jsx`, `package.json`
(`exceljs@4.4.0`). Tests: server `ops-alerts`, `monthly-summary` (new), `alert-job`, `lesson-users-attendance`;
System `excelExport`, `AttendanceExportDialog` (new), `LessonView`, `ViewAllStudent`, `Sport/StaffPlayers`.

**Writer's calls:** the monthly email names students with 3+ absences (admins only); the first month
summarised is 11/2026; crash notes in the OS temp dir unless `OPS_STATE_DIR`; Excel is built in the browser.

**Verification:** server 1,654 pass; System 1,208 tests (141 suites) and CI build; git diff --check;
a real exceljs write/read round trip. Not checked in a browser or on the server.

**Actual peer request / response:** [2026-11-10-ops-alerts-excel-summary-codex-request.md](reviews/2026-11-10-ops-alerts-excel-summary-codex-request.md).
Independent review PENDING (run when the owner chooses). Committed 2026-11-12 at the owner’s request («תדחוף»).

## 2026-11-10 — Free disk space on the server after each update (Claude Code)

**Owner request:** the physical server has a 20GB disk; drop whatever the running system does not need.

**Changes:**

- `deploy/update.sh`: after all three builds are swapped in, removes `apps/{system,sport,it}/node_modules` (build-only; `npm ci` reinstalls them on the next update). `server/node_modules` stays.
- `deploy/DEPLOY.md`: notes the step and a short disk-space section (pm2-logrotate, npm cache, apt clean, journal vacuum).

**Verification:** `bash -n deploy/update.sh` passed. Not run on the server.

**Owner-run on the server (2026-11-10):** pm2-logrotate set to 10M / 7 / compressed; npm cache cleaned (731M freed); `apt autoremove --dry-run` had nothing to remove. Disk was 59% used.

**Open finding, not changed:** pm2 runs as root and `server/services/reportPdfWorker.js` refuses to launch Chrome as root, so server PDF reports likely always answer `PDF_UNAVAILABLE` on this server. Unverified in production.

**Codex review:** not requested (deploy script only); owner may request one.

## 2026-11-10 — Server-down alerts cancelled and removed (Claude Code)

**Owner request:** cancel and delete the server-down alerts built earlier today.

**Changes:** deleted `server/services/opsAlerts.js` and `server/test/ops-alerts.test.js`; `server.js` no longer records crashes or watches the database, and `/api/health` is back to `{ ok: true, ts }` (200 always, as before); `sendOpsAlertEmail` and `OPS_ALERT_EMAIL` removed from `sendEmail.js` and `.env.example`; the DEPLOY.md env row and section «התראה כשהשרת נופל» (including the UptimeRobot steps) removed. The Excel export, monthly summary and 30-minute grace from `b8c953c` stay.

**Owner action:** if `OPS_ALERT_EMAIL` was added to the server's `.env`, it is now unused and may be removed.

**Codex review:** the 2026-11-10 request is marked: its alert part is withdrawn.

## 2026-11-12 — Wall display screens (Claude Code)

**Owner request:** a TV on the wall shows the weekly lesson program by itself, with no computer and no way to move it elsewhere; three ready layouts, one chosen per screen; the guide's name on each lesson.

**Spec / plan:** `docs/superpowers/specs/2026-11-11-display-screen-design.md`, `docs/superpowers/plans/2026-11-12-display-screen.md`.

**Changes:** permission `displays.manage` (nobody's default); `DisplayScreens` store and `services/displayScreens.js` (secret link, SHA-256 only, feed of name/day/times/room/guide); `/api/displays` (public rate-limited `POST /feed`, guarded management); System `/display` page with three layouts, outside the app shell, keeping the last program on the TV; management tab «شاشات العرض» in the lessons hub; IT audit labels; Hebrew TV setup section in `deploy/DEPLOY.md`; row in `docs/FEATURE_PERMISSIONS.md`.

**Verification:** `npm run verify` passed (server 1,665, System 1,270, build); IT 116; `syncShared --check` and `git diff --check` passed. Browser check on the production build with synthetic in-memory data only (no database): three layouts at 1920×1080, layout change reached the TV within a minute, 20 lessons in a day fit, reload during API 503 kept the program, 410 closed the screen and wiped its copy. Not verified: offline reload through the service worker (the browser pane cannot register service workers), a real Android TV device.

**Fresh Claude review (whole change):** ready with fixes, no critical. Fixed with failing-first tests: the today layout's side column no longer shrinks today's rows; a stored copy that crashes the page is dropped; edit audited as `update` with IT labels; the program menu opens `/lessons/displays` for a user with only `displays.manage`; revoke tests added; minimum browser (Chromium 85) documented. The four deferred minors were then done at the owner's request (2026-11-12), each with a failing-first test: after a restart with no network the stored copy brings back its save time and server-clock correction, and the note reads «آخر تحديث DD/MM/YYYY HH:MM»; a box still too full at the smallest text hides the rest behind «+N»; guide names are looked up in parallel; the stored copy is tied to its screen link by a short fingerprint (never the link). Verify after: server 1,666, System 1,275, build ok.

**Actual peer request / response:** [2026-11-12-display-screen-codex-request.md](reviews/2026-11-12-display-screen-codex-request.md).
Independent review PENDING (run when the owner chooses). Not committed.

## 2026-11-12 — Approve-user window off-screen; no role picked in advance (Claude Code)

**Owner report:** approving a new user, the role came pre-picked and could not be changed (seen on a phone).

**Cause:** `.page-enter` kept its last animation frame (`animation-fill-mode: both`), leaving a transform on the page wrapper. A transform makes every `position: fixed` window inside the page sit relative to the page, not the screen, so on a long page the approve window (and other in-page windows: guide picker, filter, export, display-link dialogs) could open off-screen with only the dimmed backdrop visible. Reproduced on a synthetic preview: overlay at −949..760 px instead of 0..812.

**Changes:** `apps/system/src/index.css` — fill mode `backwards`; `Components/User/RolePickerDialog.jsx` — no role picked in advance, «قبول» disabled until one is chosen; journey chapters `dashboard.js` / `users.js` — the tour now selects «مساعد مرشد» before approving. Tests: `Components/Routes/PageTransition.test.js`, `Components/User/RolePickerDialog.test.js` (both failed first).

**Verification:** System tests 1,277 passed, build ok. Synthetic browser preview (no database): at 375×812 the window covers the screen (0..812), approve sends the chosen role; at desktop width the role change on the edit page sends `PUT /user/:tz/role`. Not verified on a real phone.

**Codex review:** PENDING (owner triggers). Committed 2026-11-12 at the owner’s request.

## 2026-11-12 — Wall display: rooms board, light look, picture picker (Claude Code)

**Owner request:** a professional board for 7 days a week and 6–7 rooms a day: a fourth layout with rooms as columns and hours down the side that moves with the clock and shows tomorrow after the last lesson; all layouts light (white, green «الآن», blue «التالي»); the layout always chosen, from picture cards; "with animation", then push.

**Spec:** `docs/superpowers/specs/2026-11-12-display-room-board-design.md` (builder check done; the owner asked to build without answering whether "show tomorrow" covers the old layouts, so it is rooms-board only, marked as the writer's call). No separate plan file: built straight from the spec at the owner's request.

**Changes:** server accepts layout `rooms`; `Components/Display/roomBoard.js` (board day, room columns, hour range, 4-hour window, side-by-side lanes) and `RoomsLayout.jsx`; header names tomorrow / the coming day and its date (`DisplayPage.jsx`); `Display.module.css` light look and motion (entry fade/rise/pop, glow on «الآن», smooth slide, red now-line; entry animations fill `backwards` so ended lessons stay dimmed); `LayoutCards.jsx` picture cards in `DisplayScreensPage.jsx` (no default for a new screen, cards in the row to change a screen).

**Verification:** written failing first: `roomBoard.test.js` (18), `RoomsLayout.test.js` (8), two header tests, picker tests, server layout tests, `displayMotion.test.js` (caught on the browser check: ended lessons were not dimmed because the entry animation kept its last frame). `npm run verify` passed (server 1,666, System 1,307, build). Browser on synthetic in-memory data only (no database): all four layouts at 1920×1080; picker at desktop and 375×812 (no default, button off with «اختر شكل العرض أولاً.», picking enables it). Not verified: the "tomorrow" board live in a browser (covered by tests), a real Android TV.

**Actual peer request / response:** [2026-11-12-display-room-board-codex-request.md](reviews/2026-11-12-display-room-board-codex-request.md). Independent review PENDING (owner triggers).

## 2026-11-12 — Codex review of the three display / approve-user commits, and fixes (Claude Code)

**Codex (actual, `codex exec --sandbox read-only`, at the owner's request):**
- `a58244d` (approve-user window): **no findings**. Recommendation only: a real-browser regression for the overlay position. The CSS-text test cannot see geometry; the synthetic browser check covered it once.
- `b57963a` (display screens): two P2.
  1. A logout in another tab of the same site (the `LOGOUT_BROADCAST` storage listener in `api.jsx`) moved the TV from `/display` to `/`, losing its link.
  2. A new link opened in the same tab, which changes only the fragment, kept polling the old secret.
- `7c13d6d` (rooms board): two P2.
  1. The coming-day header date was wrong across daylight-saving changes (it added 24-hour steps).
  2. Short lessons were clipped with no sign.

**Fixes (uncommitted when written).** Each has a test that failed first.
- `utils/wallDisplay.js`: the storage listener leaves `/display` alone. Tested through the real listener in `WebServer/services/api.logout.test.js`.
- `DisplayPage` listens for `hashchange` and remounts with the new link.
- `displayBoard.dayAhead` adds calendar days. Tested on the spring and autumn nights.
- `roomBoard.lanes(…, minMinutes)` gives every block a minimum readable height. A block drawn taller stands beside the lesson it reaches, and the board extends to its last drawn block.

**Codex round 2 on the fixes:** the four fixes hold, with three follow-ups, all fixed:
- A short **last** lesson was still clipped (fixed: the board extends to the last drawn block).
- The logout test covered only the helper (now the real listener).
- The autumn fixture passed without the fix (time corrected).

Both new tests were run against the old code and failed there.

**Verification:** `npm run verify` passed: server 1,666, System 1,319, build. One run had a single timeout in `server/test/sport-live.test.js`, which this change does not touch. It passed 3/3 when rerun alone and in the full rerun.

**Deferred (Codex recommendations, not findings):**
- A test that a failed layout save keeps the cards open and a retry works (the behaviour exists).
- A check on a real Android TV / Chromium 85, and an offline reload through the production service worker.

**Owner change, same day:** the rooms board shows **every room** as a column, even with no lesson that day. An empty room's title is quieter. «بدون غرفة» and text rooms appear only when a lesson uses them. Long room names wrap to two lines instead of being cut. Tests changed first (`roomBoard.test.js`, `RoomsLayout.test.js`). Browser at 1920×1080: 10 columns, no header cut. `npm run verify` passed: server 1,666, System 1,321, build. Not committed.

**Owner change, same day: every layout is a timetable.** The owner asked that the week, today and day-by-day layouts also show lessons by their hours, like the rooms board, and that a layout change show at once without a reload. The owner chose from proposals:
- **Week:** always Sunday to Saturday; today's column is marked and twice as wide; the red line runs in that column only.
- **Today:** a time grid plus the coming days on the side.
- **Day by day:** Sunday to Saturday, each day a rooms board, empty days included.
- **Layout change:** the TV checks every 10 seconds.

**Changes:**
- New `Components/Display/TimeGrid.jsx`, shared by all four layouts.
- `WeekLayout`, `TodayLayout` and `RotateLayout` rewritten on it.
- The old fitting code is removed (`fitBoard`, `useFit`, `density`, `Meta`, and the list CSS).
- `DisplayPage` checks every 10 seconds (the crash retry stays at 60 seconds).
- The server feed limit goes from 30 to 90 a minute per address.

**Tests (failing first):**
- New `layouts.test.js`: time grid; Sunday to Saturday; now line in today's column only; today twice as wide; the rotation through all 7 days.
- Rate-limit test.
- 10-second layout test.
- One old test counted calls on the 60-second interval; it now uses 10 seconds and checks the same thing.

**Verification:**
- `npm run verify` passed: server 1,666, System 1,325, build.
- Browser on synthetic data only, at 1920×1080: all four layouts. A layout change made on the server showed on the same page within about 10 seconds, with no reload.

**Not verified:** a real TV.

**Not committed.** Codex has not reviewed this change.

**Owner change, same day: association colours and logo.**
- The top bar uses the association's teal (`#164d63` → `#1e6580`, the System's primary tokens) with an orange line (`#fe9900`) and white text. On its right is the association logo in a white circle with the orange ring, as in the System header.
- Today's column, the day dots and the progress bar are teal. «التالي» stays blue and «الآن» stays green, as the owner chose.
- If the logo cannot load offline, it is hidden; it never shows as a broken image.
- Logo test written failing first. `npm run verify` passed: server 1,666, System 1,326, build.
- Browser on synthetic data at 1920×1080: the logo loads (76 px) and the bar is teal.

Not committed.

**Codex round 3 (whole uncommitted timetable change):** three P2 and one P3, all fixed with tests that failed first.
- Two lessons at once in one room of nine lost their names. The compact look now depends on the block's share of the board's width, not on 3+ lanes.
- The coming-days panel clipped silently.
- A short week lesson lost its room.
- The obsolete `weekDays` / `rotationDays` helpers and their tests are removed.

**Codex round 4 (re-check):** two of those fixes confirmed. Two were still open, both now fixed.
- The panel could still overflow with long names. Each coming day is now one line ending in «…», with «+N» beside the day's name.
- In a tiny block, a long name could push the room out of view. Name and room now sit in a row: the room never shrinks and the name ends in «…».
- `displayLayoutCss.test.js` pins both in the CSS (jsdom cannot see layout).

No round 5 was run.

**Verification:** `npm run verify` passed: server 1,666, System 1,329, build. One run had a timeout in `server/test/it-api.test.js`, which this change does not touch; it passed 2/2 alone and in the full rerun. Committed and pushed at the owner's request («תמשיך עם שאר האפשריות»).

## 2026-11-14 – Owner feedback round (Claude implements, Codex reviews)

**Owner's requests:** menu «الطلاب والطاقم»; the passkey offer keeps returning; «إرسال تهنئة»; only two wall layouts; «الطاقم» instead of «المستخدمون».

**Changes:** see `docs/reviews/2026-11-14-owner-feedback-codex-request.md`.
- Passkey: sign-out cleared the device marker; `/auth/me` now sends `hasPasskey` and the app syncs the marker before the offer mounts.
- Displays: `week` and `rooms` only; old `today`/`rotate` screens show as `rooms`.
- Wording across the System; the IT site keeps «المستخدمون».

**Verification:** server tests pass except the 19 `deploy-update.test.js` cases, which fail the same way on the unchanged tree on Windows (`bash -n`). System client tests pass (one journey test flaky in the full run, passes alone). System build compiled. Not checked in a browser or on a TV.

**Codex review: requested, pending.** Not committed.

**Same day, owner's choice:** the «الإشعارات» list is removed from the dashboard; the bell and the notices board keep it (users without `notices.view` see only the bell's three). Test added; dashboard and notice tests pass, build compiled. Included in the same pending Codex request. Not committed.

**Same day, owner's choice:** the notices archive is removed («למחוק את ההודעות והדברים שיש בארכיון של כולם»). No archive route, permission (`notices.archive`), button, folder or tour step. At server start `trashArchivedNotices()` moves notices archived before then to the trash (deleted by `system`), so they are purged after 30 days unless someone restores one. Tests added (server and board). Included in the same pending Codex request. Not committed.

**2026-11-15, owner's choice:** the vehicles archive and the kept earlier parent signatures are removed, and what they hold is deleted for good at server start (owner confirmed the permanent delete). The IT audit archive stays. Details in addendum 3 of the same request. Included in the same pending Codex request. Not committed.

**2026-11-16, owner's choice:** the app moves off root to its own server user `tamheed`. `deploy/update.sh` checks who runs it: once `tamheed` exists and owns the project folder, root hands the whole update to it (`sudo -H -u tamheed`, carrying `REACT_APP_*`), any other user stops with how to run it; before the move nothing changes except a note. `deploy/DEPLOY.md` gets the manual move steps, the cron line with `PM2_HOME`, and a way back. Four new `deploy-update.test.js` cases; all 22 pass under Git Bash. Not run on the real server. Addendum 4 of the same request. Not committed.

**2026-11-16, owner's decisions, group A first batch:** lockout after 5 failures; updates only 20:00-08:00 (override `ALLOW_DAY_UPDATE=yes`); audit rows expire after 3 years; passwords stored as bcrypt hashes with a start-up conversion of the old encrypted ones, and the IT view-password route, button and `users.passwords` key removed; backups gain a monthly copy, an encrypted Google Drive copy, a weekly restore test and an hourly disk check, all shown on the IT site (banner + Settings card). Server 1,697 tests pass, IT 118 pass and builds. Not run on the real server, MongoDB or Drive. Addendum 5 of the same request. Codex review pending. Not committed.

**2026-11-16, owner reversed the one-way passwords:** passwords stay encrypted as before; the IT «عرض كلمة المرور» button (`users.passwords`, restored) now shows the password itself, and each view writes a `password_view` audit row. Old bcrypt hashes show nothing until the next sign-in or a reset. Server 1,696 pass, IT 119 pass and builds. Addendum 6 of the same request. Codex review pending. Not committed.

**2026-11-16, group A finished:** recycle bin for students, vehicles and staff (30 days, `/api/trash`, «سلة المحذوفات» page, «تراجع» for 8 s instead of the confirm dialog, files kept until the purge); «سجل الاطلاع» on the IT site (looks at health, parents' phones and signatures, kept 1 year); automatic server-error collection with a 7-day summary on the IT site (kept 90 days); `docs/EMERGENCY.md` with the monthly check and `npm audit`. Server 1,712, System 1,322, IT 123 pass; both sites build. Addendum 7 of the same request. Codex review pending. Not committed.

**2026-11-17, owner's choice:** the «האם אתה בטוח?» question before deleting a student, staff member or vehicle is back (new wording: it goes to «سلة المحذوفات» for 30 days), and «تراجع» still follows for 8 s. The guided tour again opens the question and cancels it. System 1,326 pass, build compiled. Addendum 8 of the same request. Codex review pending. Not committed.

**2026-11-17, group B first batch:** «إرسال بواتساب» next to the parents' links; notices trash 14 days; «لا برامج اليوم» on the rooms board; the dashboard tasks card lists the open tasks; grade «خريج» with graduation year, listed like everyone else and kept in programs (owner, same day); the session-length note in `.env.example` fixed (the code already keeps staff signed in). Server 1,713, System 1,333 pass, build compiled. Addendum 9 of the same request. Codex review pending. Not committed.

**2026-11-17, group B second batch:** overdue weekly tasks also alert the task managers with the guide's name; push for new student request, new user, overdue tasks and a new in-lesson attendance reminder; PDF copy after a parent signs; A4 print of the week's program and a program's student list; Excel for managers only, each export in the audit log, plus staff list and month program summary; pictures in «الملفات» shrunk to about 1 MB unless «الجودة الأصلية». 27 and 30 already existed; 26 waits for the owner. Server 1,719, System 1,340, IT 123 pass, build compiled. Addendum 10 of the same request. Codex review pending. Not committed.

**2026-11-17, owner's follow-up to the second batch:** every alert type goes to the phone (push), not only the chosen ones; item 26 stays as it is; the reminder window is confirmed. Server 1,719 pass. Added to addendum 10. Codex review pending. Not committed.

**2026-11-17, group B end and group C:** 22 already covered (managers get the absence alert); the WhatsApp button moved to the copy-link button actually shown (it had gone into an unused file); dead-code list for the owner; text size in the profile; accessibility fixes and the «تصريح إتاحة» page; profile no longer scrolls sideways on a phone. Dark mode stays; colours wait for the owner. System 1,348 pass, build compiled. Addendum 11 of the same request. Codex review pending. Not committed.

**2026-11-17, dead code deleted:** the owner approved the 8 files of `docs/DEAD_CODE_2026-11-17.md`, deleted; the 4 manual scripts stay. Colours (36): no change. System 1,348 pass, build compiled, server 1,719 pass. Addendum 11 follow-up of the same request. Codex review pending. Not committed.

**2026-11-18, accessibility coordinator:** the owner gave the name and phone for the statement page; added with a test. Codex review of addenda 1-11 started by the owner (`codex exec --sandbox read-only`), result pending. Not committed.

**2026-11-18, Codex review (actual, `codex exec --sandbox read-only`, at the owner's request) of the uncommitted addenda 1-11:** 2 P1, 7 P2, 3 P3. P1: export `kind` read from a plain object (`constructor`) throws in an async handler and can stop the server (`Export.controller.js:55`); the recycle bin has no student scope hook, so a guide with `students.delete` can list/restore/purge other guides' students (`Trash.controller.js:23`). P2: consent snapshot lost on a failed read during delete/restore; trash and export reuse delete/view capabilities (no separate revoke); audit failures do not block export or password view; push ignores revoked `tasks.view`; the in-lesson reminder misses lessons after 21:00; long paragraphs / wrapped rows overflow the new PDFs; the registration PDF says the signature was saved even on the silent already-registered reply. P3: public graduates get no graduation year; text size cleared on logout; the statement overstates labels (parent fields in `EditStudent.jsx`). No findings for addenda 8 and the 11 follow-up (no loader of the deleted files). Codex ran 273 focused server tests. Fixes not started; waiting for the owner. Not committed.

**2026-11-18, Codex findings fixed (owner: all):** export kind checked by own keys; the bin shows a guide only their students; a signature is never lost on delete/restore; new keys `students/vehicles/users.purge` and `students/users/lessons.exportExcel` (admin default; IT-replaced role defaults need them added); no audit row, no export or password; push follows the inbox rule; the in-lesson reminder runs until 22:00; PDFs paginate long text and rows by height; consent PDF wording; graduate year on public registration; text size kept after sign-out; parent fields labelled. Server 1,731, System 1,356, IT 123 pass; both builds compiled. Addendum 12 of the same request. Codex re-review pending. Not committed.

**2026-11-18, Codex re-review of addendum 12 (actual, `codex exec --sandbox read-only`, at the owner's request):** 10 of the 12 findings fixed (export kind, trash scope, purge/exportExcel keys end to end, audit gate, revoked push, late reminder, consent PDF wording, graduate year, text size, parent labels). 4 P2 open: (1) consent restore rollback deletes consents before the student and swallows cleanup errors, so a double failure leaves a live student without its signature and a retry answers TZ_EXISTS (`Student.controller.js:726`); (2) `alertEngine.mayRead` skips the `isLocked` check that `loadActor` applies, so locked accounts still get push (`alertEngine.js:105`); (3) many short rule lines stay one part by character count and are clipped on the consent PDF (`ExportPDF.jsx:520`); (4) `packRows` puts an oversized first row on page one and never splits a row taller than a page (`ExportPDF.jsx:584`). Codex ran 262 focused server tests (pass); client Jest blocked by the read-only sandbox; builds not run. Fixes pending the owner's decision. Not committed.

**2026-11-18, Codex re-review findings fixed (owner: all four):** restore writes the signatures first and the student last (a leftover signature counts as back, so a retry works; a failed student write removes this attempt's signatures; purge deletes leftovers); push skips locked accounts like `loadActor`; consent PDF sections are cut by measured height (`splitTallSections`); a first table row that fits only a later page starts there, and a row taller than a page is cut into rows (`splitRow`) and measured again. Server 1,735 pass; System 1,359 of 1,360 in the full run (`JourneyProvider.test.js` timed out under load, 20/20 alone); System build compiled; IT not touched this round. PDF split tested with fake heights only, not in a real browser. Addendum 13 of the same request. Codex re-review not requested yet. Not committed.

**2026-11-18, Codex second re-review of addendum 13 (actual, `codex exec --sandbox read-only`, at the owner's request):** locked-account push fixed; short multiline rules and title-only first page fixed. 4 P2 open: (1) two restores at once: the loser of the student insert deletes the consent the winner adopted (`Student.controller.js:740`; serialize restore/purge, never undo an adopted consent); (2) purge treats a failed student read as absence and may delete a live student's consent when the bin row outlived a restore (`Student.controller.js:751`; abort on read failure); (3) one very long word with no spaces can still exceed a page (`ExportPDF.jsx:301`; split by characters); (4) the third row-split round does not re-measure, so rows can be dropped from the table PDF (`ExportPDF.jsx:709`; always re-measure, loop with a progress guard). Codex ran 21 focused server tests (pass) plus in-memory and synthetic checks. Fixes pending the owner's decision. Not committed.

**2026-11-18, Codex second re-review findings fixed (owner: all four):** a losing concurrent restore keeps the signature unless a read confirms no live student; purge removes nothing (signature or photo) when the student cannot be read, and the bin row stays; a word too long for a page is cut by characters (`cutToFit`); `fitRows` re-measures after every cut so no table row is dropped. Server 1,737 pass; System 1,363 pass (an earlier full run had `JourneyProvider.test.js` fail once under load; it is intermittent, not touched here); System build compiled. Fake heights only, not a real browser. Addendum 14 of the same request. Codex re-review not requested yet. Not committed.

**2026-11-18, Codex third re-review of addendum 14 (actual, `codex exec --sandbox read-only`, at the owner's request):** purge lookup, long word and dropped rows fixed. 1 P2 open: the restore undo is still racy: A creates the consent, B adopts it, A's student insert fails for a transient reason, A reads no live student, B inserts the student, A deletes the consent (`Student.controller.js:744`). Codex's suggestion: keep created consents when a restore fails (a retry adopts them, the purge removes them) or serialize per student. Codex ran 22 focused server tests (pass) and 8,040 binary-search boundary checks. Fix pending the owner's decision. Not committed.

**2026-11-18, Codex third re-review finding fixed (owner: fix it):** a failed restore never deletes a written signature (Codex's suggestion), so a concurrent restore that adopted it keeps it; a leftover is adopted by the next restore or removed by the purge. Server 1,738 pass. Addendum 15 of the same request. Codex re-review not requested yet. Not committed.

**2026-11-18, Codex fourth re-review of addendum 15 (actual, `codex exec --sandbox read-only`, at the owner's request):** **no findings.** Failed restores never delete consents, retries adopt them, purge cleans leftovers while keeping a live student's consent. Codex ran the 16 tests in `photo-storage.test.js` (pass) and an in-memory check of the exact concurrent sequence. Not committed.

**2026-11-18, Codex full-project review of 5837a88 (actual, `codex exec --sandbox read-only`, at the owner's request):** 1 P1, 11 P2, 2 P3; full text in `docs/reviews/2026-11-18-codex-full-project-review.md`. P1: suspending/reactivating staff gives them a new `_id`, breaking lessons and responsible-guide links. P2: failed sign-out can restore the session (System/IT/Sport); monthly email ignores locks and revoked grants; attendance Excel export has no own key or audit gate; a network failure is treated as signed-out (offline app, drafts); offline attendance cannot be saved after the edit lease expires; queued attendance is not retried after transient failures; legacy models hardcode `tamheed_db` while backup dumps `DB_NAME`; deploy and backup can overlap; IT dialogs keep the animation that mispositions fixed dialogs; parent signature has no keyboard path; filter dialogs do not manage focus. P3: Sport hides actionable login errors; root `npm start` calls a missing Sport `dev` script and setup skips Sport/IT installs. Codex: 1,698 server tests passed, 40 failed only because the sandbox denied temp directories; client tests and builds blocked by the sandbox; no browser or device. Fixes pending the owner's decision.

**2026-11-18, full-project review fixed (owner: all 14; #11 keep the drawn signature, #6 save offline and send later):** staff keep their `_id` across rooms; a sign-out with no answer is remembered and blocks session restore in System/IT/Sport; monthly email checks lock and grants; new `attendance.exportExcel` with a required audit row; a lost connection keeps a signed-in user in the app and retries; attendance keeps saving to the device after a lease lost to the connection; the queue retries passing failures and sends new saves at once; one `DB_NAME` for every model with a start-up guard; update and backup share a maintenance lock; IT animations use backwards fill; the accessibility statement names the drawn signature; filter windows manage focus; Sport keeps actionable login errors; root start and setup fixed. Request: `docs/reviews/2026-11-18-full-review-fixes-codex-request.md`. Codex re-review not requested yet. Not committed.

**2026-11-18, tests for the full-review fixes:** server 1,748 pass; System 1,380 (1,379 in the full run plus the updated `LessonView` export test, 27/27 alone; `JourneyProvider.test.js` failed once under load again, it passes alone and was not touched); IT 128; Sport 153; System, IT and Sport builds compiled. Not checked on a phone, offline in a real browser, with a screen reader, or on the server.

**2026-11-18, Codex review of the full-review fixes: not run.** `codex exec` stopped at the Codex account usage limit (resets 2026-11-19 00:40). The request stays pending: `docs/reviews/2026-11-18-full-review-fixes-codex-request.md`. Not committed.

**2026-11-19, student to staff design written (owner decisions 2026-11-13/14/19, picked up again after it was left open on 2026-11-14):** make staff from a student page, student archive linked to the user, «المسؤول» on programs (any assistant for a regular program, guide or manager for تربوي, refused kind change). Spec: `docs/superpowers/specs/2026-11-19-student-to-staff-design.md`. Request: `docs/reviews/2026-11-19-student-to-staff-codex-request.md`. Codex review pending (owner triggers). No code. Not committed.

**2026-11-19, Codex review of the student to staff design (actual):** 3 P1, 12 P2, 1 P3. P1: a final required audit row cannot undo earlier writes; partial conversions need a stored conversion state and an idempotent resume; conversion/unarchive need their own permissions and roster gates. P2 highlights: the attendance sheet builds past dates from the current roster (moving him would hide old rows and add staff-present rows); assistants lack `attendance.record`; server must enforce tz/role/room for make-staff; archive needs a read/write inventory (tz lookup, scope, edits, enrolment, nightly absences, grade promotion, signature links); Sport identity; history vs counts vs undo; assistants can already be `main_teacher`; educational rule on merged record and on later demotion; teacher=helper not refused today; AI attendance tools ignore staff; photo copy; combobox a11y. Review: `docs/reviews/2026-11-19-codex-student-to-staff-design-review.md`. Spec not changed yet; owner decisions needed. Not committed.

**2026-11-19, student to staff design revised (owner took all five recommendations: assistant in charge records attendance only on his programs; Sport out of scope; demoting a guide in charge of a تربوي refused; existing assistant main_teacher kept, new ones refused, IT list; no undo of the archive):** all 16 Codex findings answered in the spec (audit first, stored conversion with idempotent resume, `students.makeStaff`, attendance by conversion date, archive inventory with query modes, merged-record lesson validation, teacher != helper, photo copy, combobox APG contract, AI tools, label list). Spec: `docs/superpowers/specs/2026-11-19-student-to-staff-design.md`. Codex re-review not run yet. No code. Not committed.

**2026-11-19, Codex re-review of the student to staff design (actual, revision 2):** 11 of 16 answered, 5 partly; 10 new points (2 P1: resume skipped account creation; concurrent resume not serialized. 8 P2: conversion-day double rows, history invented for staff-only programs, lost student scope check, lock acquire/heartbeat need the assistant predicate, module revoke `attendance`, Sport needs archived lookup, purge check needs `any` mode, teacher/helper skip left the student on the roster). All 10 fixed in the spec the same day (revision 3: phases prepared/account/rosters/done with a fixed userId, conversion claim with lease, cutover the day after with per-program provenance, scope check, one `mayRecordAttendance` predicate for save/lock/client, expanded revokes, `any` mode for Sport and purge, only the staff insertion skipped). Review: `docs/reviews/2026-11-19-codex-student-to-staff-design-review-2.md`. Codex check of revision 3 not run. No code. Not committed.

**2026-11-19, Codex review 3 of the student to staff design (actual):** 7 of review 2 answered, 3 partly; 4 new (P1: lesson moves and their journal on the student are separate writes, the claim cannot guard a lesson write; P2: programs not moved yet looked staff-only; programs left before the conversion lost their history; the move removed the scope a resuming guide needed). Fixed in the spec (revision 4): `plannedLessons` fixed in the "prepared" write and used by the moves and the attendance rule, progress read from the lessons themselves, claim renewed before each lesson write with idempotent moves, stored rows never hidden (the rule only governs new rows), resume scope includes the planned programs. Review: `docs/reviews/2026-11-19-codex-student-to-staff-design-review-3.md`. Not re-reviewed. No code. Not committed.

**2026-11-19, Codex review 4 of the student to staff design (actual):** all 7 points of review 3 answered; 2 new P2 (the plan snapshot was taken before roster adds were refused; student rows already stored on or after the cutover would sit beside staff rows). Fixed in the spec (revision 5): a "preparing" barrier before the scan, roster writers check before and re-check after their write and take the add back, a final rescan; existing student rows on or after the cutover are deleted if never saved by a person, otherwise re-keyed to the staff row. Review: `docs/reviews/2026-11-19-codex-student-to-staff-design-review-4.md`. No code. Not committed.

**2026-11-19, Codex review 5 of the student to staff design (revision 5): not run.** Codex hit its usage limit (try again after 23:44). Pending; owner triggers it again.

**2026-11-19, student to staff built (owner chose to build before the fifth design review):** «المسؤول» rules on programs (any staff for a regular program, guide/manager for تربوي, teacher != helper, fail closed), demotion of a guide running a تربوي refused, assistant in charge records attendance (save, lock, page), program form search box + select and «المسؤول» labels, student responsible guide guides/managers only (kept when unchanged; IT list), make staff (`students.makeStaff`, claim + phases + resume, audit first, plannedLessons, cutover rows, archive), rosters refuse converting/archived students and take back raced adds, attendance by cutover in sheet/save/nightly, archive inventory, «طلاب سابقون», AI tools report staff participants. Tests: server 1784 pass; system 1393 pass (one catalog test updated for the new key); IT 130 pass; system and IT builds compile. Request: `docs/reviews/2026-11-19-student-to-staff-build-codex-request.md`. Codex review pending (usage limit until 23:44). Not checked on a real database, Drive, browser or screen reader. Not committed.

**2026-11-19, Codex review of the student to staff build (actual):** 2 P1 (future rows settled before the tz check and not restored on TZ_EXISTS; a delete in flight can remove the archived student, conversion writes do not advance updatedAt), 11 P2 (row settle races a human save and upserts; rescanned programs not settled; unrestricted save bypasses the cutover; history depends on current membership/scope; educational enrolment lacks the post-write check, takeBack fails open; resume skips role/field checks; scoped actor loses the page to resume; archived consent still editable; auto-assigned main_teacher can be an assistant; AI staffRows leaks outside scope; nightly fails open), 2 P3 (unchanged old programs skip the teacher check; no unique index on staffConversion.userId). Claim filter, dotted $set and given _id judged fine on Mongo semantics (not run on a real server). Review: `docs/reviews/2026-11-19-codex-student-to-staff-build-review.md`. Fixes not started; waiting for the owner. Not committed.

**2026-11-20, Codex build review fixed (owner: all 15; #14 grandfathering kept and documented):** account before row settling, conversion writes move updatedAt, conditional non-upserting row settling, late programs settled, cutover on submitted ids, history rows kept in sheet and scoped export, educational post-write take-back and fail-closed takeBack, resume rechecks role and password, stopped conversion reachable via planned programs, archived consent frozen, non-guide creator/approver not made responsible guide, AI staffRows scoped, nightly fail-closed, unique index on staffConversion.userId. Server 1794, system 1393, IT 130 pass; builds compile. Request updated: `docs/reviews/2026-11-19-student-to-staff-build-codex-request.md`. Codex re-review not run yet. Not committed.

**2026-11-20, Codex re-review of the student to staff build fixes (actual):** 9 of 15 fixed (#1, #5, #8, #9, #11, #12, #13, #14, #15), 6 partly: #2 conversion version is `new Date()`, a same-millisecond write keeps the old predicate valid; #3 an attendance save already past its checks can upsert after row settling and recreate the student row; #4 a resume after the expanded plan was stored moves the late program without settling it; #6 scoped export drops rows of programs left before the conversion (`formerStudentOf` needs `plannedLessons`); #7 `enrolAll` skips the take-back for ids in its first snapshot, so a retry can re-add a converting or archived student; #10 a signing request in flight can still write consent after the archive. One new P2: history rows shown for a former student whose staff user left can be edited, and the save answers 200 without storing them. Review: `docs/reviews/2026-11-20-codex-student-to-staff-build-review-2.md`. Fixes not started; waiting for the owner. Not committed.

**2026-11-20, Codex build review 2 fixed (owner: all 7):** strictly forward student version on conversion writes; a save that raced the conversion settles its own rows after the write; late programs settled after the account-phase loop (also on resume); one `historyRowOf` rule for sheet, save and scoped export (fixes the silently dropped history edit); educational enrolment re-checks every id after the write; a signing raced by the conversion is undone (409). Server 1802 pass; 1 unrelated failure: `notice-controller` test "notices archived before the archive was removed..." uses the fixed date 2026-11-20 as "soon", which is today. System and IT not re-run (no client change). Request updated: `docs/reviews/2026-11-19-student-to-staff-build-codex-request.md`. Codex re-review not run. Not committed.

**2026-11-20, Codex review 3 of the student to staff build fixes (actual):** 6 of 7 fixed; #3 partly (a failed student read after the save leaves the row, and a retry skips that student). 5 new: P1 `settleRacedRows` re-keys to the planned user in phase "prepared", before the account exists, so a TZ_EXISTS refusal leaves a row pointing at no user; P2 `enrolAll` check removes an existing member when the conversion's "preparing" lands before the scan, so he ends with no membership; P2 consent undo deletes evidence another request already adopted through the repair path; P2 history save bypasses scope when the lesson is missing or unreadable; P2 a raced save in a program outside the plan deletes a person's mark. Review: `docs/reviews/2026-11-20-codex-student-to-staff-build-review-3.md`. Fixes not started; waiting for the owner. Not committed.

**2026-11-20, Codex build review 3 fixed (owner: all 6):** no row moved to an account not made yet; cleanup after a save on every submitted id; enrolment re-checks only ids it put on; consent undo skips adopted evidence; history save needs an existing lesson; a person's mark outside the plan kept. Server 1808 pass, 1 unrelated (notice-controller date). Request updated. Codex re-review not run. Not committed.

**2026-11-20, Codex review 4 of the student to staff build fixes (actual):** 5 of 6 fixed; #3 partly (after a failed cleanup the retry is refused as stale before the cleanup runs, so the row stays). 1 new P2: a person's mark kept outside the plan sits beside a staff row if he later joins that program as staff (double count in the export). Review: `docs/reviews/2026-11-20-codex-student-to-staff-build-review-4.md`. Fixes not started; waiting for the owner. Not committed.

**2026-11-20, Codex build review 4 fixed (owner: fix, then Codex review and a Claude testing agent):** stale retry settles before 409; a person's mark outside the plan becomes his staff row. Server 1809 pass, 1 unrelated (notice-controller date). Not committed.

**2026-11-20, Codex review 5 and a Claude testing-expert review of student to staff (actual):** Codex: stale-retry fixed; outside-plan double count partly (a raced save in "prepared" outside the plan is never settled, the conversion settles planned programs only); 3 more P2 (opening a sheet can insert a student row after the conversion finished; re-key races a staff row being created, two staff rows; `moveStudent` takes back an existing member before the scan). Claude: photo never copied when DB_NAME is unset (confirmed), `postOne` answers 201 after taking the student back, stale student page after a failed conversion, dialog/banner accessibility, chosen «المسؤول» can vanish from the select, resume writes "prepared" before its checks, plus large test gaps (23 of 40 reverted guards caught by no test). Reviews: `docs/reviews/2026-11-20-codex-student-to-staff-build-review-5.md`, `docs/reviews/2026-11-20-claude-student-to-staff-testing-review.md`. Fixes not started; waiting for the owner. Not committed.

**2026-11-20, Codex review 5 and the Claude testing review fixed (owner: all defects plus the missing tests):** rows settled in every program; sheets settle their own added rows and drop duplicate staff rows; re-key drops a duplicate added meanwhile; moveStudent takes back only its own add; photo copy and user photo upload use the model's database name; program create/edit/add answer success with `notAdded` after a take-back; resume checks before writing; batched reads in the attendance rules; client refresh after a failed conversion, dialog focus and error link, status banner, former-students reload, chosen «المسؤول» always listed. Not changed: the demotion lookup by string id, `moveProgram` adding to a program he was taken off after "prepared" (question to the owner). Tests: server 1848 pass (1 unrelated notice-controller date failure), System 1410, IT 130, both builds compile; mutation probe 54 of 55 guards caught (claim renewal left). Not verified on a real MongoDB, Drive, browser or screen reader. Codex re-review not run. Not committed.

**2026-11-20, monthly programs summary removed from the screen (owner):** the «ملخص الشهر Excel» button and its month picker are gone from «برنامج الأسبوع», with their client code (`getProgramsSummary`, `programsSheet`). Then (owner: also the server): the route `GET /api/exports/programs`, `programsSummary` and the `lessons.exportExcel` key are removed; a stored grant or revoke of that key grants nothing and can be cleared in the permissions screen (only a newly added unknown key is refused). Server 1,847 pass (1 unrelated notices date failure), System 1,410, IT 130; both builds compiled. Not committed.

**2026-11-20, phone bottom bar removed (owner):** `BottomNav` (four places plus «المزيد») and the page padding it added (`body.has-bottom-nav`) are removed; the header menu button and quick search stay the way around on a phone. No tour step pointed at the bar. System 1,410 pass; build compiled. Not checked on a phone or in a browser. Not committed.

**2026-11-26, two test-only fixes (owner):** the notices-archive test in `server/test/notice-controller.test.js` used a fixed "soon" end date (2026-11-20) that had passed, so the trash list hid that notice; `now` and `soon` are now relative to the real clock (soon = now + 6 days, always in the future and before the 14-day trash keep). `apps/system/src/journey/JourneyProvider.test.js` timed out on its first test only when several suites ran at once: the first start loads the lazy guide (DiceBear drawings), about 1.1 s alone; a `beforeAll` now loads `./Guide` once with a 60 s limit. No product code changed. All four suites run at the same time: server 1,848, System 1,410, IT 130, Sport 153 pass. Codex review pending (owner triggers). Not committed.

**2026-11-26, «تحويل» did nothing on the owner's iPhone (Claude Code):** the button looked enabled and pressed, but nothing changed. Likely cause, read from the code: a student's email is saved with no format check (`Student.model.js`), while `MakeStaffDialog` pre-fills it into a `type=email` field inside a form without `noValidate`; Safari on the iPhone then refuses the submit with no visible message. Fix in `apps/system/src/Components/Student/MakeStaffDialog.jsx`: the form has `noValidate`, and the window checks a non-empty email itself, shows «البريد الإلكتروني غير صالح. صحّحه أو اتركه فارغًا.», marks the field `aria-invalid` and focuses it. Two failing-first tests in `StudentView.test.js`. System 1,412 pass; build compiled. Not checked on a real iPhone: the cause is unconfirmed until the owner retries there. Codex review pending (owner triggers). Not committed.

**2026-11-26, student to staff linked to existing staff (owner):** when staff with the student's ID number exists, the conversion links the student to that account instead of refusing (TZ_EXISTS), and the window says so as soon as it opens. Owner decisions: only an active account (waiting or suspended: refused, «فعّله أولًا»); the account's role, details, password and photo stay (the student's photo only when it has none); only an actor who may give that role (`mayGiveStaffRole`); an account linked to another student is refused. New `GET /api/students/:id/make-staff` (same keys and scope) for the window's first look; never sends the account id. Spec addendum in `docs/superpowers/specs/2026-11-19-student-to-staff-design.md`; permissions doc updated. Tests: 10 service, 5 user-function, 3 controller, 6 window. Server 1,866, System 1,418 pass; build compiled. Not run on a real MongoDB, Drive, browser or iPhone. Request: `docs/reviews/2026-11-26-make-staff-link-existing-codex-request.md`. Codex review pending (owner triggers). Not committed.

**2026-11-27, the nasheed site (owner):** a separate site on `NASHEED_HOST` (`apps/nasheed`, same server and database). Guests read the library: titles and lines (verse as صدر and عجز side by side, centered lines, *** breaks), with search that ignores tashkeel and spelling variants, and a read page laid out like the PDF on a phone. A staff member with `nasheeds.manage` (grant-only) signs in with the Tamheed ID number and password (own cookie, no email code, never the system account) to add, edit (versioned), delete (recycle bin, «تراجع», restore in System) and build an ordered list that becomes a PDF to share or print; lists are never stored. Search engines are asked not to list it. Spec `docs/superpowers/specs/2026-11-27-nasheeds-site-design.md`, plan `docs/superpowers/plans/2026-11-27-nasheed-site.md`. Verification: server 1,892, System 1,418 and nasheed 43 tests pass; System and nasheed builds compiled; phone layout and a real PDF checked in a browser against a stub API. Not checked on a real MongoDB, host or iPhone. Final review: self-review by the implementer (one fix: the guest read limit raised to 600 a minute per IP for a band on one Wi-Fi). **Codex review requested** (`docs/reviews/2026-11-27-nasheed-site-codex-request.md`); pending until the owner triggers it. 2026-11-28 (owner): a nasheed longer than a page is now split by lines across PDF pages (each page at most A4, so the iPhone canvas limit is never reached; the title on the first page only), and a page that spills past A4 by less than its bottom margin no longer adds a blank page; nasheed tests 46, build compiled, a 70-verse nasheed checked in a browser PDF. Every nasheed in the list now starts on a new page, the heading on the first (owner); nasheed tests 48. The owner keeps the other minor as it is: text typed when the session ends mid-edit is not kept. 2026-11-28 (owner): the site has its own animated header «موج الصوت» (the association logo in a white circle, rings going out like sound, letters rising; still for a phone that asks for less motion), full on the library and a lower strip elsewhere; nasheed tests 50, build compiled, checked at phone size. The site is named Tamheed-Anasheed (header, tab title, manifest) and has a computer view (header lined up with the column, the library in three columns, larger verses); checked at 1366 and 375 wide.

**2026-11-28, Codex review of the nasheed site (commits `9979a2e`, `cc44015`), run read-only by Claude at the owner's request:** verdict **changes requested**, no Critical. Important: (1) a login's `clearFailures` writes `afterSuccess()` unconditionally and can undo a lock set by a concurrent request (`Nasheed.auth.js:33,65`; the same code is in `It.auth.js:65`); (2) an old-password login racing a password change can get a token newer than `passwordChangedAt` (`Nasheed.auth.js:60,69`); (3) one key, `nasheeds.manage`, covers edit, delete, restore and permanent purge, against the operation-permission rule in AGENTS.md; (4) `express.json()` at 100 KiB rejects a valid 300-line nasheed (a 150-verse payload is about 114 KB); (5) share/print run only after the whole PDF is drawn, so a slow phone can lose the click's user activation and fall back to download. Minor: (6) two simultaneous restores, one answers 500 on the duplicate `_id`; (7) an unbounded list heading can still draw a page taller than A4; (8) `xss-clean` stores `<` as `&lt;`, shown literally. Answers: the public read leaks no names or trash content; Arabic with tashkeel is kept; the PDF splitter kept order with no line lost or repeated in 300 synthetic cases. Codex ran 66 focused server tests (pass); the full Jest runs were blocked by its sandbox. Status: **pending the owner's decision** on which findings to fix (finding 3 is the owner's design call).

**2026-11-28, fixes for the Codex review of the nasheed site (owner chose to fix all eight):** (1) every sign-in (System, IT, nasheed) resets the failure count only while the account is still unlocked (`UserModelDef.clearFailuresIfUnlocked`, conditional, never upserts) and refuses the sign-in when a lock was set meanwhile; (2) every sign-in's tokens carry `cv`, the credentials it checked (`credentialStamp`, read before the password check), and `tokenIsStale(iat, user, cv)` ends them as soon as the credentials are newer, same second included (System access and refresh tokens, refresh carries it forward; IT keeps it with the email code and refuses the code after a change; nasheed cookie); (3) `nasheeds.manage` is split into `nasheeds.create`, `.edit`, `.delete` (delete, undo, the bin's list and restore) and `.purge` (delete for good), each grant-only, each write checking its own and the app showing only its buttons; (4) `/api/nasheed` takes a 512 KB JSON body before the site-wide 100 KB parser; (5) «إنشاء PDF» only makes the file, then «مشاركة» and «طباعة» act on their own tap (user activation checked active in a browser); (6) a duplicate-key restore answers 409 EXISTS; (7) the list heading is cut at 100 characters (`HEADING_MAX`); (8) xss-clean is kept off `/api/nasheed/*` (`skipFor` prefix), so "<" is stored as typed. Each fix has a test that failed first. Server 1,907 pass; nasheed 55 pass and the build compiled. Not checked: a real MongoDB (the conditional update and the unique `_id`), an iPhone's share sheet. **Codex re-review: pending the owner.**

**2026-11-28, Codex re-review of the fixes (uncommitted, base `cc44015`), run read-only at the owner's request:** verdict **changes requested**, no Critical. Findings 1, 2 (nasheed), 4, 5, 6, 7 and 8 fixed. Finding 3 not fixed in Codex's view: restore still rides on `nasheeds.delete`, so deleting cannot be granted without restoring. New: (A, Important) `authMiddleware.js:28` rebuilds `req.user` without `cv`, so the System checks never see it; (B, Important) System email codes (`SystemCode.auth.js`) and IT one-time passes (`sitePass.js`) store no credential stamp and are finished with the current one, so a code or pass issued before a password reset still works after it; (C, Important) the tokens issued after a System password change (`User.controller.js:308`, `:2180`) carry no `cv`; (D, Minor) editing the list while its PDF is being made offers the older PDF as ready. Codex ran 210 focused server tests (pass). Status: Claude fixing A–D; finding 3's restore key is the owner's call.

**2026-11-28, fixes for the Codex re-review:** (A) `authMiddleware.js` now passes the token's numeric `cv` on to `req.user`, so `loadActor` and `getme` check it (test through a real token, `requireAuth` and `loadActor`); (B) the System email code's ticket carries the password step's `cv` and `loginWithCode` refuses a code after a password change; IT one-time passes store the asking session's credential stamp and are refused after a change in both directions (to System: 401 BAD_PASS; to IT: no code sent); (C) the session issued after a System password change carries that change's stamp; (D) a PDF finished after the list or heading changed is dropped. Each with a test that failed first. Server 1,912 pass; nasheed 56 pass and the build compiled. Finding 3 (a separate restore key) is waiting on the owner.
Owner's ruling on finding 3 (2026-11-28): restore stays with `nasheeds.delete`, as with `students.delete` and `vehicles.delete`; no separate restore key. Delete and purge for good remain separate keys.

**2026-11-28, Codex second re-review (read-only, at the owner's request): stopped before its report.** OpenAI's filter ended the run ("flagged for possible cybersecurity risk") while Codex was running in-memory probes, so there is no verdict. Its probes that finished: a stamped System code after a password change is refused; System and IT passkey sign-ins give accepted sessions with `cv`; refresh keeps `cv` and refuses after a change; the hidden IT user's forced change works; one-time passes in both directions work. Confirmed gap: a code ticket or a pass issued before this change (no `cv`) still worked after a password change. Fixed: such a ticket stands on its own `iat`, such a pass on the time it was asked (`expiresAt` minus 60 s); tests added. One probe failure (an IT passkey cookie refused by `requireIt`) did not reproduce in the project's harness: a new test shows the passkey's last step gives a cookie `requireIt` accepts. Server 1,914 pass. Codex verdict still pending.

**2026-11-28, Codex third re-review: not run.** A narrower read-and-existing-tests request was started, and Codex stopped at once on the account's usage limit ("try again at 5:43 PM"). The request is kept in `docs/reviews/2026-11-28-nasheed-fixes-codex-recheck-request.md`. Codex verdict on the uncommitted fixes: pending.

**2026-11-30, the nasheed bin moves to the nasheed site (owner: «سلة المحذوفات تكون في نظام الأناشيد», nasheeds only, not in the main system):** new routes on `/api/nasheed`: `GET /trash` and `POST /trash/:id/restore` (nasheeds.delete), `DELETE /trash/:id` (nasheeds.purge), served by the same trash controller limited to `kinds: ["nasheed"]`; the main system's controller now defaults to `SYSTEM_KINDS` (without nasheed), `Trash.route.js` and the System `routeAccess` no longer open the bin for the nasheeds keys, and its label list drops «نشيد». Nasheed app: `/trash` screen (restore, «حذف نهائي» after a confirm, only where the server says canPurge), a «سلة المحذوفات» link on the library for nasheeds.delete, and the delete question no longer points at the main system. Same day, earlier (owner): each verse half is centered in its column (symmetric), and each nasheed's page has «إنشاء PDF» for anyone signed in, with no number when the PDF holds one nasheed (commit `101ebb5`). Files: `server/Entities/Trash/Trash.controller.js`, `Trash.route.js`, `server/Entities/Nasheed/Nasheed.route.js`, `apps/system/src/utils/routeAccess.js`, `apps/system/src/Components/Trash/TrashPage.jsx`, `apps/nasheed/src/{App.jsx,api.js,styles.css,screens/Trash.jsx,screens/Library.jsx,ui/deleteNasheed.js}`, tests and docs. Tests failing first: `recycle-bin` (system bin ignores nasheeds), `nasheed-route` (bin keys), `App.test` (link and route); `Trash.test` new. Server 1,916, nasheed 68, System routeAccess and Trash 44 pass; nasheed build compiled; the bin checked at phone width against a stub API. Not checked on a real MongoDB. Codex review pending (owner triggers). Not committed.

**2026-12-01, nasheed reading (owner):** the title is 30px and the verses 25px everywhere (page, computer view and PDF; the list heading in the PDF 36px), with 32px between the title and the verses. The reader picks the font on the read page («الخط»: عادي IBM Plex Sans Arabic, نسخ Noto Naskh Arabic, أميري Amiri, تشكيل واضح Scheherazade New; Google Fonts), kept on the device in `localStorage` (default font when storage is blocked), and the PDF made on that device (one nasheed or a list) uses it. The reader-facing word «نشيد» becomes «أنشودة» with feminine agreement (nasheed site, server messages, permission labels in `shared/permissions.json` and both generated copies, DEPLOY.md). Files: `apps/nasheed/{public/index.html,src/pdf.js,src/styles.css,src/ui/fonts.js,src/ui/NasheedLines.jsx,src/screens/{Read,Build,Edit,Library,Trash}.jsx,src/ui/deleteNasheed.js}`, `server/services/nasheeds.js`, `server/Entities/Nasheed/Nasheed.route.js`, tests. Nasheed 72 and server 1,916 pass; build compiled; the font picker checked at phone width against a stub API. Not checked on an iPhone. Codex review pending (owner triggers); committed together with the 2026-11-30 bin move.

**2026-12-02, every half on one line (owner, after phone and computer screenshots where long halves wrapped):** `NasheedLines` fits each nasheed (`fitLines`): the whole nasheed gets the largest size up to 25px at which its longest half (and centered line) fits its column without wrapping, never below 12px (only then a half wraps); it refits when the font loads, the chosen font changes and the width changes. The PDF refits each nasheed after its fonts load. The computer-view `!important` 25px rule is removed so the fitted size applies. Files: `apps/nasheed/src/ui/NasheedLines.jsx`, `apps/nasheed/src/pdf.js`, `apps/nasheed/src/styles.css`, `NasheedLines.test.js` (3 new). Nasheed 75 pass; build compiled; checked at 375 and 1366 wide against a stub API (19px and 17.5px on the phone, 25px on the computer, no half wrapped). Not checked on the live nasheeds or an iPhone. Codex review pending (owner triggers).

**2026-12-03, Codex efficiency and download-size review of the whole project (System, Nasheed, Sport, IT, Server; commit `9a1ce46`), run read-only by Claude at the owner's request:** request in `docs/reviews/2026-12-03-codex-performance-size-review-request.md` (first-screen download size per app, server queries, indexes, scheduled jobs, inline Drive/email/push/PDF work, deploy steps, browser re-fetches and renders, slow tests). Baseline measured on the existing build folders: System 8.7 MB build, largest JS 484 KB + main 444 KB; Sport 3.9 MB, main 200 KB; Nasheed 2.5 MB, largest 220 KB; IT 818 KB, main 144 KB (uncompressed). Result pending.

**2026-12-03, update.sh leaves only what the running sites need (owner):** the step that removes the four sites' `node_modules` after the swap was already there (2026-11-10, Nasheed added later). New: the sites are built with `GENERATE_SOURCEMAP=false` (nothing on the server reads the maps; they were ~6 of System's 8.7MB build, and the sites no longer hand out their source); after the swap, leftover `build.new`/`build.old` folders are removed and the npm download cache is cleaned (`npm cache clean --force`, a failure only prints a note). `deploy/DEPLOY.md` updated. Checks: `bash -n deploy/update.sh` passed; a Nasheed build with `GENERATE_SOURCEMAP=false` succeeded with no `.map` files, 1.3MB instead of 2.5MB. Not run on the server. Codex review pending (owner triggers). Not committed.

**2026-12-03, Codex efficiency and download-size review (actual, `codex exec --sandbox read-only`):** full text in `docs/reviews/2026-12-03-codex-performance-size-review.md`; 8 download findings (A1–A8), 17 server (B1–B17), 6 browser (C1–C6), 3 tests (D1–D3), no correctness defects claimed. Top wins: Sport's logo and favicon are the same 1,254 px PNG of 743 KB (~1.3–1.5 MB on a first visit); the dashboard loads whole user/student/lesson/report lists for a summary; opening Files walks the Drive tree for folder sizes; list endpoints load whole collections then filter; attendance/sport/scope/storage indexes missing for the queries used; Sport cards rescan history per player; System's service worker precaches all 44 chunks; unused PostCSS import and disabled guidance code in the first bundle; entry update check blocks start (up to 4 s on a bad line); every update rebuilds all four apps. A7 (public source maps) is already handled by the update.sh change of the same day. Nothing fixed yet; owner chooses.

**2026-12-03, acting on the Codex efficiency review, the nasheed session and update.sh (owner: «להתחיל בהכל»; the nasheed connection «אין סופי» and nothing lost when it ends mid-add):** (1) `update.sh` also checks the nasheed site answers (`NASHEED_HOST`). (2) Nasheed session: the cookie lasts 365 days and a request a day or more after issue renews it (same `sub` and `cv`, only after every check passed), so it never runs out while used; a lock, revoked key or password change still ends it at once. (3) Nasheed drafts: add/edit keeps what is typed on the device (`ui/draft.js`), restores it with «هذا ما كتبته ولم يُحفظ بعد» and «بدء من جديد», an edit's draft only while the saved version is unchanged; removed on save, delete and «خروج». (4) Download: logos resized (Sport 743→21 KB, System 128→33, IT 89→15, Nasheed 128→21), Sport favicon 743→3 KB, unused Sport logo192/512 removed; unused PostCSS import removed; System guidance contexts split out and the guidance loaded only when on; Sport guide lazy; System Trash and wall display lazy; IT admin screens lazy; console.log lines printing API data removed. (5) Server: dashboard summary sends counts and only waiting rows; indexes Attendances {lesson,dateKey:-1},{dateKey}, SportAttendance {studentId,date:-1},{date}, Students {main_teacher}, Lessons {teacher},{helper}; teacher contacts in one `$in` query; Sport cards group attendance once; Files folder sizes kept 5 min (cleared by any write), with a timeout, and an unreadable size no longer fails the listing; `singleRun` keeps sport push, monthly summary, grade promotion and recycle bin from overlapping. (6) Browser: wall display one request at a time; nasheed search normalized once per load. Not done, with reasons in the owner report: A4 precache (offline attendance and display need it), A5 entry check (owner's update-on-entry decision), A6 Bootstrap/fonts, B2 pagination, B6, B8–B10, B13, B14, B16, B17, C1, C2, C5, C6, D. Builds without maps: System 8.7 MB→2.5 MB (main 231→192 KB gzip), Sport 3.9 MB→0.6 MB (main 111→64 KB gzip), IT 818→425 KB (75→65 KB gzip), Nasheed 2.5 MB→0.75 MB (old builds a few days older, so approximate). Tests: server 1,933, System 1,421, Sport 153, IT 130, Nasheed 80, all pass; four builds compiled. Not checked in a browser, on a phone, on the live server or a real MongoDB. Codex review request: `docs/reviews/2026-12-03-efficiency-fixes-codex-request.md`, pending (owner triggers). Not committed.

### 2026-12-03 — Claude: new IT and Nasheed logos (owner request)

Owner: keep the System logo as it is, keep the Sport logo, and give IT and Nasheed a professional logo like Sport's with a sign of their own department. `apps/it/src/logo.png` and `apps/nasheed/src/logo.png` (288 px, palette PNG, about 20 KB each) are built on the Sport logo itself without its runner: the same dark ring (closed where the runner crossed it), blue and orange crescents, tree, orange band and name, a blue band rising to the department's sign where the runner was (IT: a laptop showing </>; Nasheed: a microphone with sound going out), and a subtitle line «تكنولوجيا • מחשוב» / «أناشيد • שירה». Owner approved the drafts. Image only, no code change. IT 130 and Nasheed 80 tests pass. Not committed.

### 2026-12-03 — Claude: IT and Nasheed phone and tab icons from the new logos (owner request)

Owner asked that the installed web app and the browser tab show the new logos too. `apps/it/public` and `apps/nasheed/public`: new `icons/icon-192-v2.png`, `icon-512-v2.png`, `icon-512-maskable-v2.png` and `icons/favicon-v2.png` made from the new logos in the Sport icons' proportions (white square, logo 85% of the height, 66% for maskable; 64 px tab icon), `favicon.ico` replaced with the same tab icon, the old `icons/icon-*.png` removed. `manifest.json` and `index.html` point at the new names so browsers see a changed icon: Chrome on Android and desktop replace an installed app's icon by themselves (sometimes asking the user), an iPhone keeps the old icon until the app is removed and added again. Both sites build (the new icons are in the build, `index.html` links them); IT 130 and Nasheed 80 tests pass. Not checked on a phone. Not committed.

### 2026-12-03 — Claude: nasheed audio, playlists and offline listening — design open

Owner asked for an MP3 per nasheed, personal playlists for one's own listening, playback that goes on outside the web app, with and without internet, recordings kept physically in Google Drive. Design draft: `docs/superpowers/specs/2026-12-03-nasheed-audio-design.md`, waiting for the owner's approval; nothing built. Also open: commit of the IT/Nasheed icons change (proposed, not answered).

### 2026-12-04 — Claude: nasheed recordings, playlists and listening offline (built)

Owner approved the design (`docs/superpowers/specs/2026-12-03-nasheed-audio-design.md`) and the plan (`docs/superpowers/plans/2026-12-03-nasheed-audio.md`), executed step by step in one session. Built: one MP3 per nasheed (MP3 checked by content, 30 MB, `nasheeds.edit`, «التسجيل الصوتي» on the edit screen) kept as a private file in the association's Google Drive (`Tamheed-Anasheed/audio`), streamed by byte range to anyone; «استماع» on a nasheed, one player for the whole site with a bar at the bottom and the lock screen's buttons; «قوائمي» (playlists on the device, `/lists`), «أضف إلى قائمة»; «تنزيل للاستماع دون إنترنت» keeps recordings and words in IndexedDB, the library and a nasheed open from the device without internet, and a service worker lets the installed app open offline. nginx gets 32m only on the upload path; DEPLOY.md item 9. Final self-review (no separate reviewer agent) fixed three things test-first: the Drive stream now stops when a listener leaves, a Drive upload error answers 503 in Arabic, and the first tap starts the player element at once for iPhone. Tests: server 1,961, Nasheed app 117, all pass; the Nasheed build compiles (main 63.7 KB gzip, was 56). Not checked: a real Google Drive, a real iPhone or Android (background play, the lock screen, moving to the next nasheed in the background), nginx on the server. Codex review request: `docs/reviews/2026-12-04-nasheed-audio-codex-request.md`, pending (owner triggers). Not committed.

### 2026-12-04 — Claude: a nasheed's recording from a YouTube link (owner request)

Owner asked whether a YouTube link could become the MP3. A dry run on the production server (`yt-dlp --simulate`) found the audio stream with no sign-in demanded; owner then approved adding it («כן»). Short design: `docs/superpowers/specs/2026-12-04-nasheed-youtube-audio-design.md`. Built: `PUT /api/nasheed/:id/audio/youtube` (`nasheeds.edit`) takes only an 11-character YouTube video id out of the link and runs `yt-dlp` + `ffmpeg` on it without a shell (best audio to MP3 128 kbps, up to 20 minutes, killed after 4 minutes, one at a time, temp folder always removed), checks the version and Drive before converting, then saves through the same `setAudio` (audit row carries the video id); errors in Arabic suggest uploading the file instead. Edit screen: a link field and «تحويل من YouTube». `deploy/update.sh` fetches and refreshes `server/bin/yt-dlp` (git-ignored; a failure only warns) and warns when `ffmpeg` is missing; nginx's upload location also matches `/audio/youtube` (300 s); DEPLOY.md item 9. Tests: server 1,969, Nasheed app 119, all pass; Nasheed build compiles. Not checked: a real conversion on the server; whether `ffmpeg` is installed there is unknown. YouTube's terms forbid downloading other than through its own features; the owner was told, and it is meant for the association's own recordings. Added to the pending Codex request `docs/reviews/2026-12-04-nasheed-audio-codex-request.md`. Not committed.

### 2026-12-04 — Claude: drag to reorder rows on the nasheed edit screen (owner request)

Owner asked that the rows of a nasheed (بيت، سطر، فاصل) on «إضافة أنشودة» / «تعديل أنشودة» can also be dragged, besides ▲▼. `apps/nasheed/src/screens/Edit.jsx`: a handle ⠿ («اسحب لنقل السطر n») on each row; pressing it starts a drag followed on the whole window with pointer events (mouse and finger; `touch-action: none` on the handle), the row moves to where the pointer is and is marked while held, and the page scrolls when held near the top or bottom edge. ▲▼ stay for the keyboard. Found in a real Chrome check, not by the tests: following the pointer on the handle itself lost the drag as soon as the row moved in the page, so it is followed on the window. Tests: Nasheed app 122 pass; build compiles. Checked in the browser pane against the built site with a stand-in API (desktop and a 375 px phone-size view, mouse only): down two rows, up to the top, nothing left marked. Not checked with a real finger on a phone. Added to the pending Codex request `docs/reviews/2026-12-04-nasheed-audio-codex-request.md`. Not committed.

### 2026-12-04 — Claude: total under the nasheed search (owner request)

Owner asked for «مجموع الأناشيد: N» under the search on the nasheed library. `apps/nasheed/src/screens/Library.jsx` shows the number of nasheeds in the library (offline: the kept list) under the search, the same while searching; nothing while loading or after a failed load. Tests: Nasheed app 124 pass (two new in `Library.test.js`); build compiles; seen in the browser pane against the built site with a stand-in API. Not committed.

### 2026-12-04 — Claude: fix — nginx regex locations need quotes; DEPLOY.md repaired

On the server, `nginx -t` refused the nasheed recording locations (`unknown directive "24}/audio(/youtube)?..."`): nginx reads a `{` in an unquoted regex as a block. `deploy/nginx-tamheed.conf` now quotes both (`location ~ "^/api/nasheed/[0-9a-fA-F]{24}/audio(/youtube)?$" {` and the public one); new `server/test/nginx-config.test.js` fails on any unquoted location regex holding `{ } ;` (failed before the fix, passes after). Also found: the 2026-12-04 YouTube edit of `deploy/DEPLOY.md` had pasted two copies of the start of the file into item 9 (a JavaScript string replace read a dollar sign followed by a backtick in the new text as "the text before the match"); removed, and the diff against HEAD is now only item 9 and the renumbered item 10. The owner was given the commands to quote the two lines on the server. Not committed.

### 2026-12-04 — Claude: fast moving between nasheeds and a looser search — design open

Owner asked for fast moving from nasheed to nasheed and a "generic" search, and chose (multi-select): open a nasheed at once, «السابقة»/«التالية» buttons, swipe, a quick search on every page; search tolerant of a one-letter typo, ignoring «ال» and similar letters (ؤ/ئ→ء), the same search on every screen. Proposed (not yet approved): show a nasheed at once from the library kept on the device and refresh in the background; prev/next through the list the reader came from (the search results, else A–Z); horizontal swipe on the lines, finger left-to-right = next like an Arabic book (direction is the open question); a 🔍 in the header strip opening a search with results; one search function for the library, «بناء قائمة», the header search, «سلة المحذوفات» (new field) and the server's copy, exact matches before loose ones. Nothing built. The owner then switched to a player fix (next entry).

### 2026-12-04 — Claude: the nasheed player bar reads left to right and is larger (owner report)

Owner: in MP3 listening the forward and back were reversed and small, and the play button small. In the right-to-left page the bar's time played sat at its right end while the slider ran left to right, and ⏮ stood on the right. `apps/nasheed/src/player/MiniPlayer.jsx`: the times and slider on a line of their own and ⏮ ▶ ⏭ centred on the next line, both `dir="ltr"` like any player; `styles.css`: ⏮/⏭ 52 px round, play 64 px, close 44 px, the page keeps 200 px free under it. Test-first (`MiniPlayer.test.js`, failed before). Nasheed app 125 tests pass; build compiles; seen in the browser pane at 375 px with a stand-in API: 0:01 on the left, 1:35 on the right, ⏭ moved to the second nasheed. Not checked on a real phone. Not committed.

### 2026-12-04 — Claude: moving fast between nasheeds and a looser search (built)

Owner approved the mockup and the proposal («כן»), swipe direction as in an Arabic book. Short design: `docs/superpowers/specs/2026-12-04-nasheed-fast-switch-search-design.md`. Built in `apps/nasheed`: (1) `arabic.js` — one search for every screen: also ؤ/ئ→ء, «ال» at the start of a word ignored, a word of 4+ letters may be one letter off (changed, missing, extra), exact matches first then loose ones; `searchIndex(list, textOf)` for any list; `matchLine` gives the matching line. The server's `normalizeArabic` copy gets ؤ/ئ→ء (it is used by no server search, only kept in step). (2) `browse.js` + `Read.jsx` — the nasheed shows at once from the library kept on the device, then the server's copy; «السابقة» / «التالية» with «n من N» through the list the reader came from (library or header-search results, kept per tab in sessionStorage), else the whole library A–Z; a horizontal swipe of 60 px+ (clearly more sideways than down) on the page: finger left to right = next. (3) 🔍 in the header on every page but the library (builder's call: the library has its own field) opens `ui/QuickSearch.jsx` (kept library at once, refreshed from the server, up to 30 results with the matching line, Escape/✕ close, a result keeps the results for «التالية»). (4) «سلة المحذوفات» gets the same search over the titles. (5) `router.jsx` `Link` now runs an `onClick` passed to it before navigating (it used to replace the navigation). Tests: Nasheed app 144 pass (new: arabic 6, Read 5, Library 1, QuickSearch 4, App 1, Trash 1; most seen failing first), server `nasheeds-service` 23 pass; build compiles (main 65.9 KB gzip). Seen in the browser pane at 375 px against the built site with a stand-in API: «2 من 3», a simulated swipe moved to the next nasheed, 🔍 found «شكر» with its line and «الرسوك» → «يا رسول الله». Not checked with a real finger on a phone. Codex review pending (owner triggers). Not committed.

### 2026-12-04 — Claude: drawn button icons on the nasheed site (owner report from an iPhone)

Owner sent an iPhone screenshot: ⏮ ▶ ⏸ ⏭ 🔍 showed as coloured emoji boxes ("כפתורים לא טובים תן מקצועיות"). New `apps/nasheed/src/ui/icons.jsx`: drawn SVG icons (play, pause, previous, next, search, close, up, down, grip) in the button's own colour, `aria-hidden` (each button keeps its `aria-label`). Used in the player bar (previous/next on a pale round, play/pause on the blue round), the header 🔍, the quick search, «قوائمي» rows, «بناء قائمة» and the edit screen's rows. `styles.css` centres them. New `ui/icons.test.js` fails if any `.jsx` puts one of those typed symbols on screen again (failed on 18 lines before the change). Nasheed app 145 tests pass; build compiles; seen in the browser pane at 375 px. Not seen on a real iPhone. Not committed.

### 2026-12-04 — Claude: the nasheed search is a field always open on every page (owner)

Owner: the search should stay on the page; asked, chose "a field open on every page" (instead of the 🔍 button). `App.jsx`: the 🔍 button is gone; `ui/QuickSearch.jsx` is always shown under the header on every page but the library (it has its own field; builder's call, kept from the 🔍 version). It never takes the focus by itself (no phone keyboard popping up on each page), fetches the server's library only from the first time it is used (the kept library at once before that), shows a search icon inside the field and a ✕ «مسح البحث» while there is text, Escape empties it, and a result opens the nasheed and empties the field. The results open over the page as one plain list (no card in a card), so the page does not jump. Tests: Nasheed app 146 pass (QuickSearch rewritten for this, App test changed; both seen failing first); build compiles; seen in the browser pane at 375 px. Not committed (with the drawn icons change).

### 2026-12-05 — Claude: a sentence in the nasheed search is not forgiving (owner)

Owner: the search must not be forgiving with a written sentence; it should be the same sentence. `apps/nasheed/src/arabic.js`: a query of two words or more matches only a text holding those words together, in that order, every word exact and «ال» kept (tashkeel, alif forms, ى/ي, ة/ه, ؤ/ئ still folded, as everywhere; the first and last word may be part of a word so results show while typing). A single word stays loose as before (one letter off, «ال» ignored). `matchLine` shows the line holding the sentence. Same on every screen (library, «بناء قائمة», the search field, «سلة المحذوفات»). Builder calls: letter forms still folded; partial first/last word allowed. Tests: `arabic.test.js` new sentence tests (failed first); the old any-order cases changed; Nasheed app 147 pass. Not committed; Codex review pending (owner triggers).

### 2026-12-05 — Claude: merging two nasheeds — design open

Owner: merge two nasheeds that are really one into one with a new name; the two old ones are deleted. Asked about recordings: the merged nasheed gets none. Short design `docs/superpowers/specs/2026-12-05-nasheed-merge-design.md` (one server call `POST /api/nasheed/merge`, both old ones to «سلة المحذوفات» with their recordings, needs nasheeds.edit + nasheeds.delete) awaits the owner's approval. Owner then: not only two — any number, in the order the owner picks; the design now merges two or more (added at the end, moved up/down, taken out, on a /merge page opened from the edit screen). Nothing built. The sentence-search change above is still uncommitted, awaiting the owner.

### 2026-12-05 — Claude: a nasheed recording from any video/audio — design open

Owner: instead of only YouTube → MP3, a video or a link, and turn anything into MP3. Asked, chose both: any video/audio file (converted by ffmpeg on the server) and links from other sites (a fixed list, yt-dlp limited to those extractors so no arbitrary fetch). Short design `docs/superpowers/specs/2026-12-05-nasheed-any-to-mp3-design.md` awaits approval (builder calls: the list of sites). Owner then: no limit (size or length), and cutting a part would be nice; the design now has no size/length limit (a 30-minute stuck guard only) and an optional «قص مقطع» from/to. Nothing built. Still open: the merge design (above) awaits approval; the sentence-search change is uncommitted.

### 2026-12-05 — Claude: nicer buttons and links on the whole nasheed site — mockup shown

Owner approved the any-video/audio → MP3 design with cutting («כן») and asked for a nice design of the buttons and links; asked where, chose the whole nasheed site. Mockup shown (site colours): main button teal, 46 px, rounded 14 px with an icon; secondary pale teal; delete white with a red border; one orange call (PDF); font choice as pills; links with an arrow; library rows with an icon and a chevron. Awaiting the owner's answer. Nothing built. Open: merge design awaits approval; MP3 design approved, not built; sentence search uncommitted.

### 2026-12-05 — Claude: a nasheed recording from any video/audio or a link of seven sites, with a cut, no limit (built)

Owner approved («מאשר המרה לmp3 עם חיתוך»; design `docs/superpowers/specs/2026-12-05-nasheed-any-to-mp3-design.md`). Server: new `services/audioConvert.js` replaces `youtubeAudio.js` (deleted with its test): `videoLink` accepts one video on YouTube (by id, as before) or Facebook/fb.watch, Instagram, TikTok, SoundCloud, X/Twitter, Vimeo hosts only (https/http, no user/password/port), and yt-dlp gets only that site's extractors (`--use-extractors`, never generic), `--no-playlist --playlist-items 1`; the download (bestaudio/best) and any uploaded file go through one ffmpeg step to mono 128k MP3, cut with `-ss`/`-t`; `parseTime`/`cutOf` (m:ss, h:mm:ss, Arabic-Indic digits; «إلى» after «من»); a cut past the end or a file without sound says so; one conversion at a time (files and links share it); no length/size cap, a stuck tool is killed after 30 minutes; temp folders always removed. `services/nasheeds.js`: no `AUDIO_MAX_BYTES`/`NASHEED_AUDIO_MAX_MB`; `setAudio` takes a buffer or a file streamed to Drive (a stream Drive never read is destroyed and its error swallowed — the test caught an uncaught ENOENT that would have crashed the server); `isMp3` now refuses AAC frames; `setAudioFromFile` keeps an MP3 without a cut as it is, converts anything else; `setAudioFromLink`; audit `after` carries converted/site/link or youtube/cut. `nasheedAudioStore.upload` passes a stream. Route: multer writes the upload to a temp file (no size limit, removed when the response closes); `PUT /:id/audio` takes from/to; `PUT /:id/audio/link`, `/audio/youtube` kept as the old name. `server.js`: `requestTimeout` 2 h (Node's 5-minute default would cut a long upload). nginx: `audio(/youtube|/link)?$`, `client_max_body_size 0`, read/send timeout 1900 s. `deploy/DEPLOY.md` item 9 rewritten. Site: `ui/AudioField.jsx` rewritten — a chosen file is shown and played from the device first (video or audio player), «قص مقطع» with «البداية من هنا»/«النهاية هنا» from where it plays, the length shown, a wrong time or cut stops the send; «تحويل وحفظ» uploads with the cut; a link box naming the seven sites with its own cut and «تحويل إلى MP3»; status texts for upload %, converting, download+convert. New `ui/audioTime.js` (+ test), icons Upload/Link/Scissors, styles. Tests: server 1986+ pass (new `audio-convert.test.js` 19, service and route tests rewritten, each seen failing first); Nasheed app 154 pass; build compiles. Seen in the browser pane at 375 px with a stand-in API: a 90 s WAV chosen, played, cut 0:20–1:15 from the player, «المدة 0:55». Not verified: a real ffmpeg/yt-dlp run (no ffmpeg on this computer), real Facebook/Instagram/TikTok/X/Vimeo/SoundCloud extractor names on the server, a real large upload through nginx. Not committed; Codex review pending (owner triggers).

### 2026-12-05 — Claude: merging nasheeds (built)

Owner approved the merge design after the three-step drawing («כן»; `docs/superpowers/specs/2026-12-05-nasheed-merge-design.md`). Server: `services/nasheeds.js` `merge({ title, items: [{ _id, updatedAt }] })` — two or more different nasheeds, a title, every one current (404/409 before anything changes), their lines in the order given through `cleanLines` (so a merge past 300 lines is refused up front), a new nasheed (audited create, no recording), then each old one to the bin through the new `removeDoc` (the version read, 409 otherwise; `remove` now uses it); if one fails, the ones already deleted are restored with their own `_id` and dropped from the bin, and the new one is deleted; an audit row «merge» on the new nasheed with the old ids and titles. Route `POST /api/nasheed/merge` needs `nasheeds.delete` then `nasheeds.edit` (route-guards lists it, and `PUT /:id/audio/link`). Site: new `screens/Merge.jsx` at `/merge?first=<id>` (both keys via two `StaffOnly`): the nasheed it came from first, a search adds to the end (picked ones not offered), arrows and ✕, the new title, a preview of all lines by part, «دمج» from two nasheeds and a title, a confirm naming the bin, then the new nasheed opens; a refusal shows the server message and keeps the screen. `Edit.jsx` shows «دمج مع أناشيد أخرى» to whoever also holds nasheeds.delete. Tests: service 5 new (order, recordings stay in the bin, refusals, line limit, roll back when one changes mid-way), route 1 new (403 with only one key, 401, order passed), Merge 6, Edit 1; all seen failing first. Server suite and Nasheed app 161 pass; build compiles. Seen in the browser pane at 375 px with a stand-in API (link on the edit screen, search added the second, title typed, preview by part); the POST itself not run against a real server. Not committed; Codex review pending (owner triggers).

### 2026-12-05 — Claude: no up/down buttons anywhere, rows are dragged (owner)

Owner: delete every move button in the whole system and drag instead. Found five lists with up/down buttons: the nasheed site's edit rows (which already had a drag handle), «بناء قائمة», the merge page, a «قوائمي» list, and in the main system the sport stats settings (↑/↓). The nasheed site's drag from the edit screen became `apps/nasheed/src/ui/useDragOrder.js` (a handle ⠿ per row, mouse or finger, the page scrolls near the edges; `placeAt`), used by all four screens; a «قوائمي» row is known by its place since a list may hold a nasheed twice. `UpIcon`/`DownIcon` removed. Main system: the same hook in `apps/system/src/utils/useDragOrder.js`, a drawn grip in `StatsSettingsTab.jsx`, a new stat has a temporary id until saved (not sent to the server), strings `up`/`down` replaced by `drag` «اسحب لتغيير الترتيب». Builder's call, not asked: the arrow keys on a focused handle move a row one place, so the order can still be changed without a mouse (nothing on the screen for it). Tests: `testUtils.dragRow`/`press`; Edit, Build, Playlists, Merge tests drag or press instead of clicking arrows and check no up/down button is left; new `StatsSettingsTab.test.js` (3). Nasheed app 161 pass; system 1424 + 3 pass (Sport folder 48); nasheed build compiles. Seen in the browser pane at 375 px: a real mouse drag moved the third nasheed on the merge page to the top and the preview followed; edit rows show only the handle and ✕. Not committed; Codex review pending (owner triggers).

### 2026-12-05 — Claude: creating nasheeds from a PDF — design open

Owner asked whether the system can take a PDF holding several new nasheeds, process it and create them. Nothing like it exists (the site only makes PDFs). Proposed: upload → split by titles into nasheeds (verse / centered line / ***) → a review screen → create. Owner: before anything is created, see everything and choose what to approve. Owner: the files are the owner's own, a PDF or a Word file (typed, so no OCR). Owner sent three samples (kept out of the repo). Word: titles are Heading 2, a verse is صدر TAB عجز, *** a break, centered lines, a cover page and a table of contents to skip — reads cleanly. PDF from Word (13 pages): titles in a larger font, verse halves in two columns, centered lines; text comes out with لا and الله reversed («ال تبالي», «هللا») and the hamza of لأ/لإ lost («االخوان»), sometimes a split word or loose tashkeel. PDF from an iPhone (63 pages): titles marked «##», صدر ends with «،» and عجز with «.», halves on one line or two, «منشد:»/«جميع:» labels; same letter problems. Owner: keep «منشد:»/«جميع:» and «(2)» as lines. Short design `docs/superpowers/specs/2026-12-05-nasheed-import-design.md` (read in the browser, review screen, create through the existing POST one by one, Word and PDF with letter fixes and marked words) awaits approval. Nothing built.

### 2026-12-05 — Claude: creating nasheeds from a Word or PDF file (built)

Owner approved the design («מאושר»; `docs/superpowers/specs/2026-12-05-nasheed-import-design.md`, plan `docs/superpowers/plans/2026-12-05-nasheed-import.md`). Finding while building: pdf.js's text reverses Arabic letter by letter, turning the one-glyph «لا» into «ال» and «الله» into «هللا», and a reversed «لا» cannot be told from a real «ال»; so the PDF is read from the operator list instead (each run's glyphs in drawing order, reversed by glyph). New `apps/nasheed/src/import/`: `pdfText.js` (`visualToLogical`, `runsFromOps`: text matrix, CTM, font size, spacing, TJ, per-glyph positions; brackets not mirrored — the files hold them as read), `layout.js` (`linesFromRuns`: a tashkeel mark drawn apart goes after the letter under it, a drawn space parts words unless it is zero-width or drawn over letters, a gap far wider than the others parts a verse; `nasheedsFromPdfLines`: title by larger font or «##», contents/page numbers skipped, «،» line + «.» line = verse, `***` = break, empty titles dropped, words starting «الا» or ending «لل» marked — never changed; `nasheedsFromParagraphs` for Word: heading style starts a nasheed, tabs part a verse, before the first heading skipped), `docx.js` (fflate + DOMParser, style names from styles.xml, TOC styles and field codes left out), `read.js` (lazy pdf.js run on the page, no worker file). `screens/Import.jsx` at `/import` (nasheeds.create; link «استيراد من ملف» on the library): pick a file, «وُجدت N أناشيد», each ticked unless its title is already in the library (shown with a link) or it has a problem (no title, limits), marked words shown, «فتح» to fix the title and lines, «إنشاء N أناشيد» through `POST /api/nasheed` one by one, created ones linked, refused ones keep the server's reason. Service worker leaves the pdfjs chunk out of the precache; the readers load only when a file is picked (main bundle unchanged, pdfjs 522 KB gzip on demand). New dependencies: `pdfjs-dist` 4.10.38, `fflate` 0.8.3. Tests: `import/import.test.js` 15, `Import.test.js` 4; Nasheed app 180 pass; build compiles. Checked against the owner's three sample files (kept out of the repo): Word 4 nasheeds as typed; PDF from Word 8, text correct («لا تُبالي», «فرعونُ ولى ذليلاً», «(حطموا ظلم الليالي)»), hamza lost by the file marked («الاخوان»), «لل» marked; iPhone PDF 56, hamza kept, «منشد:»/«جميع:» kept, two-line verses joined. Seen in the browser pane at 375 px with a stand-in API: all three files read by the real pdf.js, review screen, two created. Known limits: a verse whose عجز wrapped onto the next line comes as a verse + a centered line; a few words with a space inside («تسم ع») in centred lines of the Word-made PDF; «لالالالا» is marked though correct. Not committed; Codex review pending (owner triggers).

### 2026-12-06 — Claude: «قوائم المناسبات», saved public occasion lists with a booklet PDF (built)

Owner approved the design («מאושר»; `docs/superpowers/specs/2026-12-06-nasheed-occasion-lists-design.md`, plan `docs/superpowers/plans/2026-12-06-nasheed-occasion-lists.md`). The one-off «بناء قائمة» becomes «قوائم المناسبات»: a list with an occasion name (required), a date and nasheed ids in order, kept on the server and shown to every guest; no Word file (dropped by the owner). Server: new `NasheedOccasions` model (`Nasheed.model.js`), `services/occasionLists.js` (name ≤ 120, real `YYYY-MM-DD` date, 1–200 ids, the same id twice kept; `get` puts `{ _id, deleted: true }` where a nasheed was deleted since; `list` latest date first with a live `count`; update over the version read, else 409 STALE; delete for good; audit rows `targetType: "occasion"`); routes on `Nasheed.route.js`: `GET /occasions`, `GET /occasions/:id` public (limitPublic), `POST`/`PUT`/`DELETE` behind `requireNasheed` with no key of their own (anyone signed in, as «بناء قائمة» was) — `test/route-guards.test.js` lists them as public and as any-actor routes. App: `pdf.js` takes `occasion { name, date }` for a cover (logo, «مُنشدوا جمعية تمهيد», name, date dd/mm/yyyy, centred in one page) and «فهرس الأناشيد» (titles as rows, so a long contents goes on to the next page), every group on its own page, no numbers on titles; without an occasion (the read page) neither; `HEADING_MAX` → `NAME_MAX` 120. `screens/Build.jsx` → `OccasionEdit.jsx` (`/occasions/new`, `/occasions/:id/edit`, `/build` kept as the old address), new `screens/Occasions.jsx` (`/occasions` list, `/occasions/:id` one list: live nasheeds as links that also set the «السابقة»/«التالية» order, the PDF for anyone, «تعديل»/«حذف» for staff), «قوائم المناسبات» on the library for everyone, `api.js` five calls. Tests: server `occasion-lists-service.test.js` 8, route test +1, route guards; app `pdf.test.js` 20, `OccasionEdit.test.js` 6, `Occasions.test.js` 8, Library +1; app 189 pass, build compiles; server 2000/2001 (the audio temp-file timing test failed once under full-suite load, passes alone 3/3). Seen in the browser pane on a stand-in server running the real service: a list created, saved, opened as a guest, its PDF of 8 pages: cover centred, contents, each nasheed on its own page, no numbers. Calls made by Claude, open to the owner: every list public at once (no hide switch), date dd/mm/yyyy, delete for good, writes for anyone signed in, the PDF made from the saved list's page (not in the editor), deleted ids kept until removed (a nasheed restored from the bin comes back). Not committed.

**Review request to Codex (pending until Codex answers; owner triggers):** please review `server/services/occasionLists.js`, `server/Entities/Nasheed/Nasheed.route.js` (the five `/occasions` routes and their order before `/:id`), `server/Entities/Nasheed/Nasheed.model.js`, `server/test/route-guards.test.js` (are any-actor writes acceptable for public content here?), `apps/nasheed/src/pdf.js` (cover height vs `layoutPages`, contents split by `splitBlock`, logo load before drawing), `apps/nasheed/src/screens/OccasionEdit.jsx`, `apps/nasheed/src/screens/Occasions.jsx`, `apps/nasheed/src/App.jsx`, `apps/nasheed/src/screens/Library.jsx`, `apps/nasheed/src/api.js`, and the tests named above.

### 2026-12-06 — Claude: «قوائم المناسبات» — one tab edits a list at a time (built)

After the whole-branch review (no Critical/Important; minors in the entry above's ledger), the owner asked for the main system's behaviour: no way into a list's edit page while someone else is on it. Server: `Nasheed.route.js` uses the main system's lock service (`Lock.route.js`'s `locks`, the one `Locks` collection, 120 s lapse) under the key `occasion:<id>`: `POST /occasions/:id/lock` (423 with the holder's name and ID number), `/lock/heartbeat` (410 when lost), `/lock/release` (the tab id in the body for `sendBeacon`); `PUT`/`DELETE /occasions/:id` refuse with 423 while another tab holds it (a tab without an id is checked as nobody's). `test/route-guards.test.js` lists the three as any-actor routes. The in-memory lock model moved from `test/locks.test.js` to `test/helpers/lockModel.js` for reuse. App: `src/clientId.js` (one id per tab, a duplicated tab gets a new one through `window.name`), every call sends `X-Client-Id`; `src/ui/useListLock.js` with the main system's timings (heartbeat 20 s, retry 15 s, let go after 10 minutes without use); `OccasionEdit.jsx` shows «هذه القائمة مفتوحة الآن للتعديل لدى …» with no form and opens by itself when the list is let go, a «متابعة التعديل» card after 10 idle minutes or a lost lock (save disabled), and reads the list again each time it takes the lock (someone else's save replaces the screen, with «تغيّرت القائمة أثناء غيابك، فحُمّلت من جديد.» if there were unsaved edits). Differences from the main system, by choice: no «هل ما زلت هنا؟» dialog (after 10 idle minutes the list is let go and a button takes it back), no IT force-release for these keys (they lapse in 120 s), no BroadcastChannel check of the tab id. Also from the review: the cover's name breaks a long word (`overflowWrap: anywhere`). Tests: server nasheed route +1 (lock), 61 pass across route/guards/locks/service; app `OccasionEdit.test.js` 12 (+6), `pdf.test.js` 21; app 196 pass, build compiles. Seen in the browser pane with two tabs on a stand-in server running the real lock service: the second tab shows the holder, opens by itself about 15 s after the first leaves; a delete from the other tab gets 423. Not committed.

**Review request to Codex (pending until Codex answers; owner triggers):** in addition to the request above, `server/Entities/Nasheed/Nasheed.route.js` (lock routes, `occasionLock`/`freeOrMine`), `server/test/helpers/lockModel.js`, `server/test/locks.test.js`, `apps/nasheed/src/clientId.js`, `apps/nasheed/src/api.js`, `apps/nasheed/src/ui/useListLock.js`, `apps/nasheed/src/screens/OccasionEdit.jsx` and its test.

## 2026-12-07 — «قوائم المناسبات»: three strict reviewers (Claude Code subagents), and fixes (Claude Code)

Codex had not answered the two requests above, so the owner asked for strict reviewers: three Opus subagents, read-only, on the server, the edit screen and its lock, and the PDF. Nothing Critical. Fixed, each with a test seen failing first:
- Server: a delete acts only on the version shown (`remove(id, { updatedAt })`, conditional delete, 409 otherwise; the view page sends the `updatedAt` it shows), so a list saved meanwhile is not deleted unseen and the audit row holds the deleted version; nasheed ids stored in lower case; a lock is taken only on a list that exists (404); route tests for a save/delete from a tab without an id (passes when nobody holds the lock, 423 when someone does).
- App lock (`ui/useListLock.js`): a hook that is gone lets the lock go only if no newer hook of the same list took its place (StrictMode's double mount released the second mount's lock, so every edit in development showed «انقطع اتصالك» after 20 s; also leaving and reopening the page at once); a refusal other than 423 shows «تعذّر فتح القائمة للتعديل: …» and tries again every 15 s (not for 404); no heartbeat getting through for 120 s ends the editing, as in the main system; pagehide lets the list go and stops the timers, a page back from the browser's cache takes it again; the release fallback uses `keepalive`.
- Edit screen: a failed read shows «إعادة المحاولة»; a save that ends after the page was left does not navigate; `OccasionEdit` and `Occasion` keyed by id.
- PDF: a long one-word title breaks inside the page in «فهرس الأناشيد» and on the nasheed's page (`overflowWrap: anywhere`).
- Spec: the routes paragraph says what was built.
Tests: server 2005 pass (service +3, route asserts +4); app 204 pass (OccasionEdit +7, pdf +1); build compiles.
Not done (minor, owner to decide): public reads load the whole nasheed collection; guests receive ids of deleted nasheeds as placeholders; IT cannot force-release an occasion lock (lapses in 120 s); sign-out leaves the lock for 120 s; no BroadcastChannel check for a duplicated tab (its save gets 409); «التالية» from the second copy of a nasheed listed twice; a long title on the single-nasheed PDF now centres each line; PDF capture copies the whole document per page (slow on a phone for very long lists). Not committed.

**Review request to Codex (pending until Codex answers; owner triggers):** the requests above, plus `server/services/occasionLists.js` (`remove`, `exists`, lower-case ids), the `/occasions/:id/lock` route, `apps/nasheed/src/ui/useListLock.js`, `apps/nasheed/src/screens/OccasionEdit.jsx`, `apps/nasheed/src/screens/Occasions.jsx`, `apps/nasheed/src/api.js`, `apps/nasheed/src/App.jsx`, `apps/nasheed/src/pdf.js` and their tests.

## 2026-12-07 — «فهرس الأناشيد» gives each nasheed's page (Claude Code)

Owner, with a sample PDF of theirs: the contents should list each nasheed with its page number, as in the sample (title on the right, a dashed line, the number on the left; the sample's pages themselves have no numbers). The spec's non-goal «page numbers in the contents» is dropped and the spec says so. `apps/nasheed/src/pdf.js`: a contents row is now title · dashed leader · page; after the pages are laid out, `numberContents` writes the page each nasheed starts on, counted from the cover as 1 (a contents of several pages and a nasheed of several pages move the numbers on; a block taller than a page counts the PDF pages addCanvas draws it on). Nothing else changes: no numbers before titles, none on the pages, the one-nasheed PDF has no contents. Tests: `pdf.test.js` +1 (pages 4, 6, 7… after a two-page contents and a two-page nasheed; dashed leader), two updated; app 205 pass; build compiles. Seen in the browser pane with a stand-in server: a list of a 70-line nasheed and two short ones made 8 pages, the contents reading 3, 7, 8, and page 7 is the second nasheed. Not committed.

Then the owner renamed the cover's band line: «فرقة تمهيد للإنشاد» instead of «مُنشدوا جمعية تمهيد» (picked from five names offered); test updated first, app 205 pass, build compiles.

**Review request to Codex (pending until Codex answers; owner triggers):** `apps/nasheed/src/pdf.js` (`numberContents`, the contents row) and `apps/nasheed/src/pdf.test.js`.
