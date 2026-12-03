| Rank | Win | Priority | Expected gain | Effort |
|---|---|---|---|---|
| 1 | Resize Sport’s logo and favicon — A1 | High | Remove roughly 1.3 MB from a cold visit | Small |
| 2 | Return dashboard counts and previews instead of complete lists — B1 | High | Potentially 80–99% smaller dashboard data responses | Medium |
| 3 | Stop calculating recursive Drive folder sizes before opening Files — B5 | High | Avoid dozens or hundreds of Drive calls on large folders | Medium |
| 4 | Scope and paginate database reads — B2 | High | Work proportional to the visible page instead of the collection | Medium–large |
| 5 | Add indexes matching attendance and scope queries — B3 | High | Potentially substantial reductions in collection scans | Medium |
| 6 | Group Sport attendance once instead of rescanning it per player — B7 | High | Change approximately players × history work into one history pass | Medium |
| 7 | Reduce System’s service-worker precache — A4 | High | Avoid downloading unused feature chunks during installation | Medium |
| 8 | Remove unused PostCSS and defer disabled guidance — A2 | Medium | Tens of KB compressed are plausible; less parsing and execution | Small–medium |
| 9 | Consolidate update checks and remove the blocking entry check — A5 | Medium | Remove an extra network round trip; up to four seconds during failure | Medium |
| 10 | Build and install only affected deployment targets — B15 | Medium | Skip three app builds when only one app changed | Medium |

Reviewed the requested areas at `9a1ce46e4b787c2b63d0bcc8b86baead2d5822ac` on `master`, following the collaboration documents. This is the Codex review response; I made no changes, including to the review log. Existing working-tree changes were preserved.

The gains below are estimates from code, not production benchmarks. The existing build artifacts differ from the supplied measurements and are not proven to represent this commit. Build-directory size includes files that a browser does not download to open a screen. I did not read credentials, runtime logs or user records, run builds, install packages, or access a database.

## A. What the browser downloads before the first screen

The four apps have different starting points:

| App | Initial loading pattern |
|---|---|
| System | Most business routes are lazy, but several global dependencies remain eager. Its service worker subsequently precaches lazy chunks. |
| Sport | Login, home, notices and disabled guide code are eager. Oversized artwork is a larger immediate issue than its application JavaScript. |
| Nasheed | Screens are eager, but the heavy canvas/PDF libraries load when exporting. Multiple external font families are available. |
| IT | Screens are eager. It has the entry-update check, but its service worker is a one-time removal mechanism, not an ongoing offline precache. |

**A1 — High: Sport sends oversized, duplicated artwork.**

Evidence: [Art.jsx:2](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/Art.jsx:2), [Art.jsx:103](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/Art.jsx:103), [index.html:5](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/public/index.html:5).

`src/logo.png`, `public/favicon.ico`, `public/logo192.png` and `public/logo512.png` contain identical 1,254 × 1,254 PNG data, **743,155 bytes each**. The favicon is PNG content despite its extension. The displayed logo and favicon use different URLs, potentially costing about **1.49 MB on a cold visit**.

Generate appropriately sized logo variants and a small favicon. A reduction exceeding 90% is plausible for these uses. The two legacy public logo files additionally waste about 1.49 MB of deployment storage; they are not automatically first-screen downloads, and the manifest references other icons.

Risk: verify sharpness at high pixel density and installed-app icons.

**A2 — Medium: System and Sport include avoidable global dependencies.**

Evidence:

- [functionsUser.jsx:2](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/WebServer/services/user/functionsUser.jsx:2) imports unused `fromJSON` from PostCSS. [QuickSearch.jsx:5](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Header/QuickSearch.jsx:5) brings that service into the global header.
- [GuidanceProviders.jsx:1](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Routes/GuidanceProviders.jsx:1) imports the guidance providers even though guidance is disabled at line 9. [JourneyProvider.jsx:1](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/journey/JourneyProvider.jsx:1) imports the chapter/action graph.
- [Sport App.jsx:13](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/App.jsx:13) imports `FirstVisitGuide`; [guideSwitch.js:4](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/guide/guideSwitch.js:4) disables it. [characters.js:1](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/guide/characters.js:1) imports DiceBear.
- [SystemToasts.jsx:2](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/ALERT/SystemToasts.jsx:2) globally imports Framer Motion.

Existing source maps confirm PostCSS, guidance code, animation code and Sport’s avatar style in their respective main bundles.

Remove the unused PostCSS import. Separate lightweight guidance contexts/hooks from implementations and load the latter only when enabled. Evaluate CSS transitions or a smaller animation configuration for global toasts.

Gain: plausibly tens of KB compressed across these changes, plus less JavaScript execution. Exact savings require a later build comparison.

Risk: preserve guidance’s disabled state, demo-data isolation, toast exit behavior and reduced-motion support. The DiceBear import selects the Avataaars style; this is not evidence that every avatar style ships.

**A3 — Medium for System; Low for the smaller apps: remaining screens are eagerly imported.**

Evidence: [System Routes.jsx:4](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Routes/Routes.jsx:4), [System index.js:18](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/index.js:18), [IT App.jsx:10](C:/Users/ayman/Desktop/projects/Tamheed/apps/it/src/App.jsx:10), [Nasheed App.jsx:4](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/App.jsx:4), [Sport App.jsx:6](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/App.jsx:6).

System eagerly includes Trash and the display-screen entry. IT imports its screen collection before sign-in completes. Nasheed imports editing, building and trash screens with its library. Sport imports its main screens together.

Lazy-load noninitial screens and consider a separate entry for System’s wall display. Start with System and IT administration screens; excessive fragmentation of small screens can introduce unnecessary request waterfalls.

Gain: smaller initial JavaScript, probably tens of KB depending on the boundary.

Risk: keep existing route registration, permission wrappers, error handling and loading states. Code splitting must not change authorization.

**A4 — High for System, Medium for Sport: precaching downloads lazy features anyway.**

Evidence: [System service-worker.js:24](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/service-worker.js:24), [Sport service-worker.js:23](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/service-worker.js:23).

Both precache the generated manifest. In the existing artifacts:

- System’s manifest contains **44 JavaScript files**, with approximately **4.04 MB uncompressed across all precached assets**.
- Sport precaches approximately **1.12 MB**, including its oversized imported logo.

These are installation/update downloads, **not all prerequisites for the first render**. Nevertheless, they compete for bandwidth and download features a user may never open.

Precache the essential shell and explicitly required offline features; cache other immutable chunks when requested.

Gain: potentially megabytes of avoided System cache-fill downloads, depending on compression and which screens users visit.

Risk: offline attendance, offline navigation and release consistency need focused tests. Preserve the offline write queue and any features intentionally guaranteed offline.

**A5 — Medium: update checks add a blocking request and duplicate background checks.**

Evidence: [entryUpdate.js:120](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/pwa/entryUpdate.js:120), [entryUpdate.js:144](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/pwa/entryUpdate.js:144), [freshNavigation.js:3](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/pwa/freshNavigation.js:3), [serviceWorkerRegistration.js:49](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/serviceWorkerRegistration.js:49). Equivalent entry-update implementations exist in Sport and IT.

The entry check fetches a timestamped, `no-store` asset manifest before mounting, with a four-second timeout. It also polls every minute and checks on return/focus events. System and Sport separately check service-worker updates every minute.

Their network-first HTML navigation can itself wait four seconds. Under a stalled connection, the HTML and entry checks can therefore impose sequential delays approaching eight seconds.

Use one release coordinator, conditional validation and a coherent cached shell. Remove the manifest from the mounting critical path where release safety permits.

Gain: one less blocking round trip normally; up to four seconds from the entry gate under failure. Reduce approximately 60 manifest requests per open tab per hour, plus redundant worker checks.

Risk: retain dirty-form and pending-attendance safeguards. An unchanged manifest does not currently imply that the entire application is downloaded again every minute.

**A6 — Medium: global stylesheets and font CSS delay rendering.**

Evidence: [System index.html:13](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/public/index.html:13), [Sport index.html:13](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/public/index.html:13), [IT index.html:10](C:/Users/ayman/Desktop/projects/Tamheed/apps/it/public/index.html:10), [Nasheed index.html:13](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/public/index.html:13).

System and Sport globally load Bootstrap, approximately **233 KB uncompressed**, alongside their own CSS. System, Sport and IT load external IBM font stylesheets; Nasheed requests several Arabic font families and weights.

`display=swap` helps text remain visible while font files load, but the external stylesheet is still render-blocking. Fonts are downloaded when matching text uses them; listing a family does not necessarily download every face.

Audit Bootstrap usage and generate a smaller stylesheet where worthwhile. Self-host/subset required WOFF2 fonts and defer optional Nasheed reader fonts until selected.

Gain: less CSS transfer/parsing and fewer external critical-path requests.

Risk: preserve RTL layouts, Arabic glyph coverage, fallback metrics and PDF font readiness.

**A7 — Low: public source maps increase deployment size; production console logging remains.**

Evidence: [update.sh:118](C:/Users/ayman/Desktop/projects/Tamheed/deploy/update.sh:118), [server.js:90](C:/Users/ayman/Desktop/projects/Tamheed/server/server.js:90), [functionsAttendance.jsx:18](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/WebServer/services/attendance/functionsAttendance.jsx:18).

The existing builds contain approximately **17.5 MB of source maps** collectively. CRA’s build is invoked without disabling map generation, and static serving makes generated files available. Source maps normally contribute **zero bytes to an ordinary screen opening** unless developer tooling or another consumer requests them.

Keep maps privately for diagnostics or omit them from deployment. Remove or development-gate frontend logs that print complete API results.

Gain: smaller artifacts/uploads and less diagnostic console work; little normal first-load benefit.

Risk: retain useful error diagnostics. These frontend logs are separate from required server audit records, which must remain.

**A8 — Medium: deployment discards old chunks; static compression could move out of Node.**

Evidence: [update.sh:123](C:/Users/ayman/Desktop/projects/Tamheed/deploy/update.sh:123), [nginx-tamheed.conf:30](C:/Users/ayman/Desktop/projects/Tamheed/deploy/nginx-tamheed.conf:30), [sportHost.js:12](C:/Users/ayman/Desktop/projects/Tamheed/server/utils/sportHost.js:12).

Replacing the build removes old hashed chunks. A tab running an older release can subsequently fail to load an unopened lazy route and require a reload. Retain previous hashed assets for a bounded grace period and switch the HTML atomically.

All static requests also pass through Node. Existing compression is useful; precompressed build artifacts served through an appropriately configured static layer could reduce repeated Node compression work.

Gain: fewer update-related failed navigations/reloads; lower server CPU during cold asset delivery.

Risk: preserve host separation, SPA fallbacks, correct content types and current cache policy. Keep HTML and worker files revalidated; only immutable assets should receive long-lived caching.

## B. Run time on the server

**B1 — High: the dashboard loads complete collections to produce a summary.**

Evidence: [Dashboard.route.js:55](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Dashboard/Dashboard.route.js:55), particularly lines 59–62.

The dashboard invokes full users, students, lessons and reports list handlers. It returns complete lists for the first three and loads all visible reports merely to return their count.

Replace these internal calls with scoped counts, projections and the small pending/upcoming lists the dashboard actually displays.

Gain: potentially 80–99% smaller payloads on larger installations, substantially less database transfer and serialization.

Risk: preserve each `PARTS` capability check and exactly the list handlers’ ownership, visibility and record-scope rules. A dashboard permission must not grant access to another section’s data.

**B2 — High: several ordinary list endpoints load whole collections and filter afterward.**

Evidence: [Student.controller.js:176](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Student/Student.controller.js:176), [Report.controller.js:91](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Report/Report.controller.js:91), [User.controller.js:537](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/User/User.controller.js:537), [api.js:51](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/api.js:51).

Student listing reads all students, then applies archive/scope filtering. Report listing applies ownership and sorting in JavaScript and includes full report content. User listing reads complete documents from multiple rooms before sanitization.

Push equivalent scope filters into MongoDB, select list fields and paginate. Provide explicitly authorized export/detail paths where complete data is required. The existing `readPage` helper provides much of the mechanism.

Gain: database transfer, Node memory and response size become proportional to the requested page.

Risk: carefully preserve mixed string/ObjectId handling, archived-record rules, hierarchy, report ownership and field redaction. Search and export must not silently become limited to the current page.

**B3 — High at scale: declared indexes do not match several frequent queries.**

These are gaps in **code-declared indexes**. I did not inspect the production database’s actual indexes or execute `explain()`.

| Query pattern and evidence | Candidate improvement | Expected gain and risk |
|---|---|---|
| Attendance by lesson/date; date-only reminder scans. [Attendance.model.js:103](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Attendance/Attendance.model.js:103), [Attendance.controller.js:466](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Attendance/Attendance.controller.js:466) | Evaluate `{lesson: 1, dateKey: -1}` and a date-leading index for job queries. The existing student-leading index does not cover these. | Avoid scanning growing attendance history. Additional write/storage cost; verify actual plans. |
| Sport history by student; reminder queries by date. [SportAttendance.model.js:43](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Sport/SportAttendance.model.js:43), [SportPortal.controller.js:59](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/SportPortal/SportPortal.controller.js:59) | Evaluate `{studentId: 1, date: -1}` and date-led job access. Existing uniqueness starts with `sportLessonId`. | Faster portal loads and scans. Preserve the existing unique invariant. |
| Lesson teacher/helper and student main-teacher scope. [studentScope.js:18](C:/Users/ayman/Desktop/projects/Tamheed/server/utils/studentScope.js:18), [Student.model.js:132](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Student/Student.model.js:132), [Lesson.model.js:61](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Lesson/Lesson.model.js:61) | Index the actual scope fields, accounting for arrays and mixed ID representations. | Faster permission-scoped reads, including repeated live-channel checks. Do not change scope semantics to suit an index. |
| Storage metadata by relative path/share recipient. [Storage.model.js:67](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.model.js:67), [Storage.controller.js:775](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:775) | Index actual path and recipient lookup fields; use indexed parent/path queries for tree operations. | Avoid repeated metadata scans. Do not introduce uniqueness without checking the data invariant. |

Report pagination would also benefit from owner/type/date indexes, but first make its fallback date ordering explicit and consistent; an index cannot optimize its current JavaScript sort.

**B4 — Medium: teacher/contact enrichment performs repeated queries.**

Evidence: [Student.controller.js:183](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Student/Student.controller.js:183), [Lesson.controller.js:205](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Lesson/Lesson.controller.js:205), [displayScreens.js:111](C:/Users/ayman/Desktop/projects/Tamheed/server/services/displayScreens.js:111), [guideContact.js:23](C:/Users/ayman/Desktop/projects/Tamheed/server/utils/guideContact.js:23).

List handlers resolve teachers individually, including repeated user reads for contact details. The display feed repeats this work on its polling path.

Collect distinct IDs, fetch projected records with one `$in` query and map results locally. Share the resulting map within the request where possible.

Gain: approximately one database query instead of one per distinct teacher.

Risk: retain hidden-user filtering and all phone/identity/contact visibility rules. Avoid a long-lived authorization cache.

**B5 — High: opening Files can recursively traverse Drive; metadata enrichment adds N+1 work.**

Evidence: [Storage.controller.js:523](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:523), [Storage.controller.js:556](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:556), [Storage.controller.js:1296](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:1296).

Folder-size enrichment recursively lists descendants before returning the folder response. Its size cache is request-local. A large tree can therefore generate many remote calls on every opening; sibling calculations also lack a clear global concurrency bound.

Return the authorized folder listing first and calculate sizes separately, with bounded concurrency and explicit invalidation.

Related metadata costs occur at [Storage.controller.js:719](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:719), [Storage.controller.js:761](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:761), and [Storage.controller.js:786](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Storage/Storage.controller.js:786): per-item lookup/create/reread, sequential enrichment, and loading metadata before prefix filtering. Batch existing paths, reuse a request-local owner map, and query scoped trees directly.

Gain: seconds on nested folders are plausible; dozens or hundreds fewer Drive/database operations.

Risk: retain owner inference, share synchronization, path scope and audit ordering. Cached sizes must never expose another user’s folder structure.

**B6 — Medium: Drive clients and path resolution are repeatedly recreated; some calls lack deadlines.**

Evidence: [googleDrive.service.js:97](C:/Users/ayman/Desktop/projects/Tamheed/server/services/googleDrive.service.js:97), [driveLayout.js:43](C:/Users/ayman/Desktop/projects/Tamheed/server/services/driveLayout.js:43), [googleDrive.service.js:153](C:/Users/ayman/Desktop/projects/Tamheed/server/services/googleDrive.service.js:153), [googleDrive.service.js:309](C:/Users/ayman/Desktop/projects/Tamheed/server/services/googleDrive.service.js:309).

Operations reread the connection and create fresh OAuth/Drive clients. This prevents effective reuse of the client’s access-token state. Folder resolution also repeats root/segment lookups.

Reuse a client keyed to the current integration configuration and use a bounded path cache with reconnect, rename and missing-file invalidation.

Several listing/download/upload paths have no explicit request deadline, although other helpers already set deadlines. Add consistent timeouts and cancellation.

Gain: fewer database/token/path round trips; bounded failure time instead of indefinitely occupied requests.

Risk: reconnect must immediately invalidate old credentials. Preserve root ambiguity and parent checks. Do not blindly retry non-idempotent uploads.

**B7 — High: Sport repeatedly scans complete attendance history for each player.**

Evidence: [Sport.controller.js:215](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Sport/Sport.controller.js:215), [sportCards.js:26](C:/Users/ayman/Desktop/projects/Tamheed/server/utils/sportCards.js:26), [sportCards.js:33](C:/Users/ayman/Desktop/projects/Tamheed/server/utils/sportCards.js:33).

The management response loads all attendance and builds each player’s card by scanning history again. This approaches **O(players × attendance history)**, with additional roster searches and broad people reads.

Group attendance and roster information once by the relevant IDs, or calculate equivalent scoped aggregates.

The player portal also loads complete personal history before sorting and retaining 60 entries: [SportPortal.controller.js:56](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/SportPortal/SportPortal.controller.js:56). Separate the recent-history query from lifetime statistics.

Gain: one history pass instead of repeated passes; much smaller portal reads as history grows.

Risk: preserve join-date boundaries, staff exclusions, lesson membership and lifetime totals. Simply limiting the existing history query to 60 would produce incorrect statistics.

**B8 — Medium: live connections create recurring database work per tab.**

Evidence: [Live.route.js:22](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Live/Live.route.js:22), [Live.route.js:229](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Live/Live.route.js:229), [Live.route.js:233](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Live/Live.route.js:233).

Each stream polls event and alert cursors every ten seconds: approximately **12 queries/minute/tab**, before periodic actor and scope refreshes. At 100 open tabs, that is about 20 cursor queries/second. The in-process hub already provides immediate delivery.

Consider shared durable polling per recipient/process, with per-stream filtering and cursor handling, or a durable change-fed dispatcher.

Gain: fewer duplicate idle queries, especially for multiple tabs belonging to one user.

Risk: preserve replay, overlap, deduplication, current permissions and revocation timing. Replacing durable polling with transient hub messages alone would lose recovery behavior.

**B9 — Medium: reminder generation repeats recipient and attendance queries.**

Evidence: [alertJob.js:242](C:/Users/ayman/Desktop/projects/Tamheed/server/services/alertJob.js:242), [alertJob.js:184](C:/Users/ayman/Desktop/projects/Tamheed/server/services/alertJob.js:184), [alertEngine.js:84](C:/Users/ayman/Desktop/projects/Tamheed/server/services/alertEngine.js:84), [alertEngine.js:127](C:/Users/ayman/Desktop/projects/Tamheed/server/services/alertEngine.js:127).

The 15-minute job loads lessons and performs serial checks. Absence processing queries additional attendance per student. Recipient resolution repeatedly reads active users and evaluates permissions for individual alerts; delivery rows are inserted sequentially.

Batch student/history reads, reuse projected recipient data within one run and apply bounded parallelism to independent recipients.

Gain: eliminate repeated collection reads and many serial round trips during busy reminder runs.

Risk: preserve streak definitions, automatic-attendance exclusions, recipient authorization, deduplication and delivery records. Recheck current authorization at delivery where required; do not introduce a long-lived permission snapshot.

**B10 — Medium: passport sweeps serially check every photo and perform unused counts.**

Evidence: [passportPhotoJob.js:14](C:/Users/ayman/Desktop/projects/Tamheed/server/services/passportPhotoJob.js:14), [passportPhotoJob.js:31](C:/Users/ayman/Desktop/projects/Tamheed/server/services/passportPhotoJob.js:31), [passportPhotoJob.js:182](C:/Users/ayman/Desktop/projects/Tamheed/server/services/passportPhotoJob.js:182).

Every half-hour, the job gathers photo links from students and user rooms. `readPage(limit: 0)` fetches all matching links and also computes counts the sweep does not need. Public-file checks are sequential and can each take up to 15 seconds.

Use projected batched reads without counts and a small concurrency limit for remote checks. Reuse the Drive client.

Gain: approximately the concurrency factor for network-bound checking, while keeping memory bounded.

Risk: preserve every public-access check, the two-hour fail-closed validity window and deleted-photo suppression. Do not solve the cost by extending validity.

**B11 — Medium: some scheduled jobs can overlap; not all jobs need optimization.**

The relevant schedule inventory is:

| Job | Frequency | Assessment |
|---|---|---|
| Alerts | Every 15 minutes | Has running/lock protection; query cost is B9 |
| Passport photos | Every 30 minutes; first run after one minute | Has overlap protection; work is B10 |
| Sport push | Every five minutes | Daily lesson deduplication exists, but no equivalent whole-run guard |
| Monthly summary | Hourly at `:05`; startup catch-up | A slow run can overlap another before the sent marker is written |
| Grade promotion | Daily at 00:20; startup catch-up | Completion marker exists; run-level coordination can improve |
| Recycle bin | Daily; startup catch-up | Serial deletion work can overlap if unusually slow |
| Weekly tasks | Every five minutes | Existing closing promise/completed-week checks avoid repeated full work |
| Vehicle reminders | Daily at 01:00; catch-up | Existing running protection |

Evidence: [sportPushJob.js:49](C:/Users/ayman/Desktop/projects/Tamheed/server/services/sportPushJob.js:49), [monthlySummaryJob.js:104](C:/Users/ayman/Desktop/projects/Tamheed/server/services/monthlySummaryJob.js:104), [monthlySummaryJob.js:171](C:/Users/ayman/Desktop/projects/Tamheed/server/services/monthlySummaryJob.js:171), [gradePromotionJob.js:105](C:/Users/ayman/Desktop/projects/Tamheed/server/services/gradePromotionJob.js:105), [recycleBin.js:100](C:/Users/ayman/Desktop/projects/Tamheed/server/services/recycleBin.js:100).

Use one reusable job instance and a run promise/guard where missing, alongside existing durable idempotency.

Gain: avoid duplicate scans and duplicate side effects during slow or failing runs. Normal runs may see little improvement.

Risk: failures must remain retryable. Keep durable completion markers and recipient-level deduplication; an in-memory flag alone is insufficient.

**B12 — Medium: badge counts fetch records and bodies they do not need.**

Evidence: [NoticeBell.jsx:49](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Notice/NoticeBell.jsx:49), [NoticeBell.jsx:66](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Notice/NoticeBell.jsx:66), [functionsAlerts.js:18](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/WebServer/services/alerts/functionsAlerts.js:18).

The bell polls every minute. Alert counting uses a list response, while notice counting loads eligible notices rather than asking the database for just a count. Opening previews also makes multiple list requests.

Add count-only responses and a small combined preview response with the existing visibility predicates.

Gain: remove most badge-poll payload and unnecessary body deserialization; fewer preview requests.

Risk: exactly preserve unread, hidden, expired and notice-type permission rules. Do not cache counts across actors.

**B13 — Medium: some remote side effects keep request handlers waiting; push fan-out is unbounded.**

Evidence: [User.controller.js:681](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/User/User.controller.js:681), [User.controller.js:1773](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/User/User.controller.js:1773), [weeklyTasks.js:219](C:/Users/ayman/Desktop/projects/Tamheed/server/services/weeklyTasks.js:219), [push.js:85](C:/Users/ayman/Desktop/projects/Tamheed/server/utils/push.js:85).

User creation/approval waits for storage-folder provisioning after saving and auditing. Weekly greetings await recipients’ alerts and SMTP sends sequentially. Push sends all subscriptions through one unbounded `Promise.allSettled`, without an explicit delivery timeout in that call.

Use durable provisioning/delivery jobs where asynchronous completion is acceptable, with visible pending/failure states. Otherwise use bounded independent concurrency; SMTP already limits connections to two.

Gain: remove remote-service latency from eligible responses and avoid large delivery bursts.

Risk: preserve audit ordering, idempotency, delivery status and subscription cleanup. Do not defer access revocation or report success for unpersisted background work. Password/reset delivery needs its own explicit success semantics.

**B14 — Low: some long-lived maps lack eviction; startup savings need measurement.**

Evidence: [actorCache.js:11](C:/Users/ayman/Desktop/projects/Tamheed/server/services/actorCache.js:11), [passportPhotoJob.js:56](C:/Users/ayman/Desktop/projects/Tamheed/server/services/passportPhotoJob.js:56), [server.js:19](C:/Users/ayman/Desktop/projects/Tamheed/server/server.js:19).

Expired actor entries remain until reused or cleared. Photo backoff/deleted-ID collections can retain IDs for the process lifetime. These are growth opportunities, not evidence of a large current leak.

Bound ordinary caches and remove expired entries. Deleted-photo suppression needs lifecycle-aware cleanup only after in-flight work cannot resurrect a photo.

Startup eagerly loads substantial route/controller dependencies. Measure module-loading time before moving optional integrations behind lazy factories. Required role/permission initialization must remain before serving requests. Several cleanup tasks already run after listening.

Gain: more predictable memory over long uptime; startup gain currently unquantified.

Risk: do not lengthen authorization-cache validity, remove invalidation, or drop photo deletion barriers prematurely.

**B15 — Medium: every deployment reinstalls and rebuilds every app.**

Evidence: [update.sh:109](C:/Users/ayman/Desktop/projects/Tamheed/deploy/update.sh:109), [update.sh:130](C:/Users/ayman/Desktop/projects/Tamheed/deploy/update.sh:130), [update.sh:164](C:/Users/ayman/Desktop/projects/Tamheed/deploy/update.sh:164), [update.sh:188](C:/Users/ayman/Desktop/projects/Tamheed/deploy/update.sh:188).

The script runs server installation and all four frontend installations/builds regardless of the changed area. It then removes frontend dependencies, guaranteeing fresh installation work next time. This deliberately saves disk but costs deployment time.

Compute affected targets from the deployed commit, including shared files, scripts, lockfiles and toolchain changes. Alternatively deploy validated CI artifacts. Keep clean installs for targets that are rebuilt.

Health-check `curl` calls also lack explicit connection/total deadlines, so retry counts do not bound total waiting time.

Gain: skip three app builds for a one-app change; eliminate frontend build work for suitable server-only changes. Add bounded deployment failure time.

Risk: change detection must include shared permission/generated dependencies. Do not run all builds concurrently on the constrained host without memory evidence. Preserve verification and staged-build failure protection.

**B16 — Medium: database backup downtime grows with dump duration.**

Evidence: [mongo-backup.sh:106](C:/Users/ayman/Desktop/projects/Tamheed/deploy/mongo-backup.sh:106), [mongo-backup.sh:121](C:/Users/ayman/Desktop/projects/Tamheed/deploy/mongo-backup.sh:121), [mongo-backup.sh:151](C:/Users/ayman/Desktop/projects/Tamheed/deploy/mongo-backup.sh:151).

The app is stopped throughout the compressed database dump. As data grows, users lose access for longer. The maintenance lock also spans offsite upload, extending how long deployment can be blocked.

Evaluate a proven consistent online backup or snapshot approach, with restore verification, and separately bound remote upload duration.

Gain: potentially remove the full dump duration from user-visible downtime.

Risk: high correctness sensitivity. Simply disabling the stop would change consistency guarantees. Keep retention, encryption, failure reporting and restore assurance. The current restart-before-upload and streaming encryption are already good.

**B17 — Medium: attendance operations read or write more rows than their output requires.**

Evidence: [Attendance.controller.js:379](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Attendance/Attendance.controller.js:379), [Attendance.controller.js:466](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Attendance/Attendance.controller.js:466), [Attendance.controller.js:508](C:/Users/ayman/Desktop/projects/Tamheed/server/Entities/Attendance/Attendance.controller.js:508).

Available-date lookup reads attendance history to derive unique dates. Bulk saves dispatch per-row operations and return full row results. Automatic absence filling also performs lesson-by-lesson reads and per-record writes.

Use scoped distinct/aggregation for dates and evaluate bounded bulk operations for independent rows. Return only the fields the caller needs.

Gain: fewer documents transferred and fewer round trips for large sheets.

Risk: preserve lock checks, student-versus-staff identity, conversion settlement, auto flags, row outcomes and all required audit behavior. Do not skip an audit merely because the stored value is unchanged.

## C. Run time in the browser

**C1 — Medium: attendance and report lists render duplicate desktop/mobile trees.**

Evidence: [AttendancePage.jsx:511](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Attendance/AttendancePage.jsx:511), [AttendancePage.jsx:553](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Attendance/AttendancePage.jsx:553), [AttendancePage.jsx:260](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Attendance/AttendancePage.jsx:260), [ViewAllReport.jsx:268](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Report/ViewAllReport.jsx:268).

Both responsive versions map the entire list, even when CSS hides one. Editing an attendance note maps the sheet again and rerenders both row sets.

Use one responsive row representation where practical, memoized row components with stable callbacks, and pagination/virtualization for genuinely long lists.

Gain: roughly halve duplicated DOM; reduce edit-time work toward the changed row instead of every row.

Risk: preserve focus, draft notes, keyboard navigation, row identity, lock/read-only state and PDF actions. Virtualization must not discard unsaved edits.

**C2 — Medium: live events trigger repeated full fetches without sufficient coordination.**

Evidence: [useLiveRefresh.js:26](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/locks/useLiveRefresh.js:26), [Sport App.jsx:89](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/App.jsx:89), [Sport App.jsx:174](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/App.jsx:174).

System debounces live refreshes briefly, but does not generally prevent an in-flight fetch from overlapping the next refresh or defer ordinary refresh work while hidden. Sport’s refreshed `me` object can trigger another notices fetch even when the relevant notice state did not change.

Use one in-flight request with a pending-refresh flag, coalesce event bursts and mark hidden data dirty for refresh on return. Separate notice refresh triggers from unrelated profile changes.

Gain: fewer duplicate requests, less repeated rendering and lower background traffic.

Risk: do not defer revocation handling, overwrite dirty forms, suppress lock updates or mix data between sessions on shared devices.

**C3 — Medium: several initial fetches lack cancellation/deadlines; display polling can overlap.**

Evidence: [IT api.js:16](C:/Users/ayman/Desktop/projects/Tamheed/apps/it/src/api.js:16), [Nasheed api.js:15](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/api.js:15), [Sport api.js:26](C:/Users/ayman/Desktop/projects/Tamheed/apps/sport/src/api.js:26), [DisplayPage.jsx:65](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Display/DisplayPage.jsx:65), [DisplayPage.jsx:84](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Display/DisplayPage.jsx:84).

Bare fetches can leave loading states waiting for a long network failure. The display starts another ten-second poll regardless of whether the previous request completed, allowing stale responses to arrive later.

Add request deadlines, abort on obsolete reads and clear retry states. Make display polling single-flight and ignore obsolete responses. Avoid rewriting identical display data to local storage on every poll.

Gain: bounded failure waits, fewer overlapping requests and less main-thread storage work.

Risk: retain the required display refresh cadence and validate its credential on every request. Cancelling a write request does not prove the server cancelled the write; do not automatically retry non-idempotent operations.

**C4 — Medium: Nasheed repeatedly loads and searches complete lyric data.**

Evidence: [Library.jsx:18](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/screens/Library.jsx:18), [Build.jsx:32](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/screens/Build.jsx:32).

Library/build mounts fetch the collection again. Search repeatedly normalizes full lyric text while filtering.

Reuse revision-aware library data within the session, or use paginated server search and fetch complete verses when selected. Precompute normalized search text when records change, rather than on every keystroke.

Gain: eliminate repeated library transfers and repeated character-by-character normalization as the catalogue grows.

Risk: retain Arabic normalization, full-text matching and fresh edits/deletions. Any longer-lived caching must deliberately preserve the intended freshness policy.

**C5 — Medium for large exports; Low for ordinary reading: PDF rasterization and lyric fitting are expensive.**

Evidence: [pdf.js:170](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/pdf.js:170), [pdf.js:177](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/pdf.js:177), [pdf.js:195](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/pdf.js:195), [NasheedLines.jsx:30](C:/Users/ayman/Desktop/projects/Tamheed/apps/nasheed/src/ui/NasheedLines.jsx:30).

Export builds hidden content and renders page canvases at scale two. Long exports consume substantial main-thread CPU and canvas memory. Lyric fitting repeatedly reads dimensions and changes font sizes over several layout passes, with additional font/resize callbacks.

Add progress/cancellation and yield between pages; evaluate adaptive raster scale with output-quality checks. Coalesce fitting triggers and reuse measurements where safe.

Gain: lower peak resource use and better responsiveness; smaller exports if reduced scale is acceptable.

Risk: preserve Arabic shaping, clipping, page breaks and minimum font size. Do not render all canvases concurrently or assume DOM rendering can move directly into a worker.

**C6 — Low: smaller duplicate fetch and cache-retention opportunities remain.**

Evidence: [OpsStatus.jsx:24](C:/Users/ayman/Desktop/projects/Tamheed/apps/it/src/ui/OpsStatus.jsx:24), [traffic.js:61](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/WebServer/services/traffic.js:61), [traffic.js:110](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/WebServer/services/traffic.js:110), [QuickSearch.jsx:74](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/Components/Header/QuickSearch.jsx:74).

IT’s banner and settings status components can each run their own polling hook. System’s GET cache can retain expired keys until another clearing event. Quick Search loads whole datasets when first opened despite showing only a few matches.

Share IT status state, evict expired cache entries with a size cap, and consider a scoped, limited search endpoint.

Gain: modest background-request reductions and more predictable long-session memory; larger benefit for Quick Search on large datasets.

Risk: preserve session/mutation/live invalidation and search visibility. I did not find evidence of a general uncleaned-interval leak.

## D. Tests

I ran only the two inspected, isolated files:

```text
node --test server/test/google-drive-service.test.js server/test/sport-cards.test.js
```

**14 tests passed; total runner duration was approximately 252 ms.** These tests use isolated behavior/fakes and did not exercise real Drive or database records.

I did not run `npm run verify`: it builds files. I also avoided npm test entry points with writing pretest hooks. Consequently, the following identifies likely slow areas from code, not a measured ranking of the entire suite.

**D1 — Low: guidance tests contain real waits and a heavy cold import.**

Evidence: [JourneyProvider.test.js:73](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/journey/JourneyProvider.test.js:73), [JourneyProvider.test.js:284](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/journey/JourneyProvider.test.js:284), [JourneyProvider.test.js:338](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/journey/JourneyProvider.test.js:338), [JourneyProvider.test.js:352](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/journey/JourneyProvider.test.js:352), [actions.test.js:132](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/src/journey/actions.test.js:132).

JourneyProvider’s explicit 300/150/250 ms waits total at least **700 ms**, separate from imports and rendering. It also imports the real guidance dependency graph. Its 60-second timeout is a ceiling, not a mandatory wait.

Use controlled timers/deferred completion for timing behavior and mock decorative avatar rendering in unit tests; retain a smaller real integration test.

Gain: remove fixed sleep time and reduce transformation/import cost.

Risk: keep cancellation, cleanup and delayed-action race coverage.

**D2 — Low: live-channel tests use real polling/sleeps; some apparently large timeouts are harmless ceilings.**

Evidence: [live-channel.test.js:180](C:/Users/ayman/Desktop/projects/Tamheed/server/test/live-channel.test.js:180), [live-channel.test.js:467](C:/Users/ayman/Desktop/projects/Tamheed/server/test/live-channel.test.js:467), [sport-live.test.js:44](C:/Users/ayman/Desktop/projects/Tamheed/server/test/sport-live.test.js:44), [passport-photo.test.js:345](C:/Users/ayman/Desktop/projects/Tamheed/server/test/passport-photo.test.js:345).

Live tests contain real 20–60 ms waits and polling helpers with larger upper bounds. Those helpers may exit early. Passport-photo timeout coverage uses mocked time, so its 30-second timeout does not mean it normally takes 30 seconds.

Prefer injected clocks/event acknowledgements for unit cases while retaining actual HTTP/SSE integration coverage.

Gain: milliseconds to low seconds across repeated runs; less timing flakiness.

Risk: do not eliminate genuine socket-disconnect, replay or revocation integration tests.

**D3 — Low: frontend tests are forced serial; deployment tests have subprocess overhead.**

Evidence: [System package.json:9](C:/Users/ayman/Desktop/projects/Tamheed/apps/system/package.json:9), [deploy-update.test.js:61](C:/Users/ayman/Desktop/projects/Tamheed/server/test/deploy-update.test.js:61), [mongo-backup.test.js:38](C:/Users/ayman/Desktop/projects/Tamheed/server/test/mongo-backup.test.js:38).

Frontend test commands use `--runInBand`. That is reasonable on the small host but can underuse a larger development/CI machine. Deployment/backup tests create temporary fixtures and subprocesses; their stubbed commands do not represent real installs, builds or backups.

Benchmark a small worker count on suitable CI and keep the constrained-host option serial. Consolidate fixture setup only where measured worthwhile.

Gain: possible developer/CI time reduction, not an end-user improvement.

Risk: parallel execution increases memory and can expose shared-state assumptions. Preserve isolation and the prohibition on real database/destructive operations.

## Things that are already fine

Most System business routes already use lazy loading. Excel export and Nasheed’s heavy PDF dependencies load on demand. I found no evidence of eager frontend Moment/Lodash, chart, map or signature libraries simply because similarly named dependencies appear in manifests.

Generic reads already use `.lean()`, and pagination/projection helpers exist. Permission catalogue loading is not a demonstrated per-request file-parsing bottleneck. Authorization-cache invalidation, record scope and lock checks should remain intact.

Hashed static assets already receive one-year immutable caching; HTML and worker files revalidate. Compression exists, and SSE avoids inappropriate buffering/compression. IT’s worker cleanup is a one-time migration.

Server report PDFs already use a bounded queue and separate worker; they are not synchronously rendered inside the HTTP request. SMTP already uses pooling and timeouts. Several jobs have overlap/deduplication protection, and backup encryption/upload streams data after the app has restarted.

Verdict: done