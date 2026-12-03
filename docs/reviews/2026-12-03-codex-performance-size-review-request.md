You are Codex, the code reviewer for the Tamheed repository (a non-profit's own staff system). The owner asked for a thorough, read-only review of the whole project focused on efficiency: how long things take to run, and how much a user's browser has to download before a screen opens. Follow AGENTS.md and docs/AI_COLLABORATION.md.

Read-only. Do not edit files, commit, push, install packages or run builds (a build writes files). Do not read server/config/.env, credentials, runtime logs or user records. Review by reading the code; you may run the project's existing test files. Do not run data-clearing, seed, migration or administrator-creation scripts.

Scope, all of it at commit 9a1ce46 on master:
- System: apps/system (React, react-scripts 5)
- Nasheed: apps/nasheed
- Sport: apps/sport (and sport/public)
- IT: apps/it
- Server: server (Express, MongoDB/Mongoose, Google Drive, push, email, scheduled jobs), shared/, deploy/ (nginx, pm2, update.sh, backup)

Measured by Claude on the existing build folders (may be a few days old):
- System: 8.7 MB build, 44 JS files; largest 223.chunk 484 KB, main 444 KB, 389.chunk 300 KB, 228.chunk 84 KB (uncompressed).
- Sport: 3.9 MB build, one main.js 200 KB.
- Nasheed: 2.5 MB build; 258.chunk 220 KB, main 100 KB, 239.chunk 80 KB, 732.chunk 60 KB.
- IT: 818 KB build, one main.js 144 KB.

Please look for, with file:line evidence:

A. What the browser downloads before the first screen (each of the four apps):
   1. Libraries in the first bundle that only some screens need (PDF, Excel, charts, date libraries, icon packs, signature, maps, fonts, animation) and could load on demand (React.lazy / dynamic import), and routes not split.
   2. Whole-library imports where a part would do; duplicate libraries or two libraries doing the same job; moment/lodash style weight.
   3. Large assets in public/ or src/ (images, fonts, logo, videos) that are not compressed, not resized, or sent to every page; font loading that blocks the first paint.
   4. Service worker / cache / update-on-entry behaviour that makes a user download more than needed, and whether static files get long cache headers and compression (deploy/nginx-tamheed.conf, server compression).
   5. Source maps or dev-only code shipped to production.

B. Run time on the server:
   1. Slow MongoDB queries: missing indexes for the filters and sorts actually used, N+1 loops (a query per item in a loop), loading whole documents or whole collections where a projection, .lean(), a count or pagination would do, populate chains.
   2. Work repeated on every request that could be done once (permission catalog parsing, reading files, building regexes, Google API clients).
   3. Scheduled jobs and reminders (cron/intervals): how often they run, what they scan, whether they overlap, whether they scan everything every minute.
   4. Google Drive, email, push and PDF work done inline in a request where it blocks the answer; missing timeouts; sequential awaits that could run in parallel safely.
   5. Start-up time of the server, memory held for the life of the process, large in-memory caches without limits.
   6. update.sh / backup / deploy steps that take longer than needed (repeated npm installs, building all four apps when one changed, etc.).

C. Run time in the browser: repeated fetches of the same data, polling intervals, heavy re-renders of long lists (attendance, students, programs), work in render that should be memoized, timers left running.

D. Tests: the slowest test files and why (timeouts, real sleeps), if easy to see.

For every finding: priority (High / Medium / Low by real effect on users or the server), file:line, what costs time or size now, the change you recommend, the expected gain (rough), and any risk to behaviour, permissions or data (permissions and record scope must stay exactly as they are). Do not propose changes that weaken a permission check, an audit row or a lock check.

Report in English, in this order: a short summary table of the top 10 wins (gain vs effort); then sections A, B, C, D with all findings; then "Things that are already fine" in a few lines; then a final line "Verdict: done".
