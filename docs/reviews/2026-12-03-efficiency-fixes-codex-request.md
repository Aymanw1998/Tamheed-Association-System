You are Codex, the code reviewer for the Tamheed repository (a non-profit's own staff system). The owner asked Claude to act on your efficiency review of 2026-12-03 (docs/reviews/2026-12-03-codex-performance-size-review.md) and to change the nasheed site's session. Please review the uncommitted change. Follow AGENTS.md and docs/AI_COLLABORATION.md.

Read-only. Do not edit files, commit, push, install packages or run builds. Do not read server/config/.env, credentials, runtime logs or user records. Review by reading `git diff` against commit 9a1ce46 (and the new untracked files listed below); you may run the existing test files named here.

What changed (the 2026-12-03 entries at the end of docs/AI_REVIEW_LOG.md describe it):

1. deploy/update.sh: builds without source maps (GENERATE_SOURCEMAP=false); after the swap removes leftover build.new/build.old and runs `npm cache clean --force` (a failure only prints a note); checks that the nasheed site answers (NASHEED_HOST). Test: server/test/deploy-update.test.js.
2. Nasheed session (owner: a session that does not run out while used, and no lost work when it ends): server/middleware/requireNasheed.js and server/Entities/Nasheed/Nasheed.auth.js. The cookie lasts 365 days; a request a day or more after the token's iat renews it with the same sub and cv, only after every existing check passed (active, unlocked, a nasheeds key, no password change pending, tokenIsStale). Tests: server/test/nasheed-auth.test.js.
3. Nasheed drafts: apps/nasheed/src/ui/draft.js (new), screens/Edit.jsx, session.jsx. What is typed on add/edit is kept in localStorage while typing; restored with a note and «بدء من جديد»; an edit's draft only while the saved updatedAt is still its base; removed on save, delete and «خروج». Tests: apps/nasheed/src/screens/Edit.test.js, App.test.js.
4. Download size: logos resized (Sport 743 KB -> 21 KB, System); new IT and Nasheed logos drawn on the Sport logo (owner-approved images, about 20 KB each), Sport favicon, Sport logo192/logo512 deleted; unused PostCSS import removed; System guidance contexts split out (journey/journeyContext.js, tours/tourContext.js, new) and GuidanceProviders lazy-loads Components/Routes/GuidanceStack.jsx (new) only when enabled; Sport FirstVisitGuide lazy; System TrashPage and the wall DisplayPage lazy; IT screens after the users list lazy; console.log lines that printed API data removed.
5. Server: dashboard summary sends counts plus only the waiting rows (Dashboard.route.js; client Dashboard.jsx); indexes added: Attendances {lesson, dateKey:-1} and {dateKey}, SportAttendance {studentId, date:-1} and {date}, Students {main_teacher}, Lessons {teacher} and {helper} (new ensureLessonIndexes at startup); one $in query for teacher contacts (utils/guideContact.js contactsByIds, used by Student getAllS and Lesson staffNames); Sport listPlayers groups attendance by player once; Files keeps folder sizes 5 minutes (max 500), clears them after any non-GET storage request, adds the quick timeout, and a size that cannot be read gives null instead of failing the listing; utils/singleRun.js guards sportPushJob, monthlySummaryJob, gradePromotionJob and the recycle bin from overlapping runs.
6. Browser: the wall display polls one request at a time; nasheed search normalizes each nasheed once per load (arabic.js searchIndex/search).

New untracked files: apps/nasheed/src/ui/draft.js, apps/nasheed/src/arabic.test.js, apps/system/src/journey/journeyContext.js, apps/system/src/tours/tourContext.js, apps/system/src/Components/Routes/GuidanceStack.jsx, server/utils/singleRun.js, server/test/{efficiency-indexes,guide-contacts-batch,single-run,storage-folder-sizes}.test.js.

Please check especially:
- The session renewal cannot extend a session that should have ended (lock, revoked key, password change, cv), and the cookie options stay httpOnly, SameSite=Strict, host-only, path /api/nasheed.
- A draft on a shared device: anything kept that should not be, or a draft offered on the wrong nasheed or version.
- The dashboard counts and waiting lists keep every scope rule of the list handlers (they still run unchanged); the viewer is still left out of «الطاقم».
- contactsByIds keeps guideContact's hidden-user and tz rules.
- The folder-size cache cannot show one user's folder sizes to another who could not list that folder.
- singleRun does not hide a failure or stop a later run.
- Lazy loading did not change any permission gate or route registration.

Run from server: `node --test test/nasheed-auth.test.js test/deploy-update.test.js test/dashboard-summary.test.js test/efficiency-indexes.test.js test/guide-contacts-batch.test.js test/single-run.test.js test/storage-folder-sizes.test.js test/lesson-own-only.test.js test/alert-job.test.js test/tz-unique.test.js`.

Report in English: problems ordered by severity, each with file:line, what goes wrong and the fix you recommend; then a final line "Verdict: approve" or "Verdict: changes requested".
