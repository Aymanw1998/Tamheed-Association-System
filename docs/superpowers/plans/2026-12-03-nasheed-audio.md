# Nasheed Audio, Playlists and Offline Listening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every nasheed can carry one MP3, kept privately in the association's
Google Drive. Anyone with the web app listens: in the background, from
personal playlists kept on the device, and offline for what was downloaded.

**Architecture:**
- **Server.** The nasheed service stores an `audio` record on the nasheed. A
  small audio store wraps `googleDrive.service`. The nasheed router adds
  upload, remove and a public Range-streaming route.
- **Web app.** One player context owns a single `<audio>` element and the
  Media Session. Playlists live in `localStorage`. Downloads, the recordings
  plus the nasheed's words, live in IndexedDB. A workbox service worker
  caches the app shell so the installed app opens offline.

**Tech Stack:**
- Server: Node/Express, `multer` (memory storage), `googleapis` via
  `server/services/googleDrive.service.js`, `node --test`.
- Web app: React 18 (CRA 5), workbox 6.6.0 (as in `apps/system`), IndexedDB,
  Jest, and `fake-indexeddb` as a dev dependency for tests.

**Spec:** `docs/superpowers/specs/2026-12-03-nasheed-audio-design.md`

## Global Constraints

- **Commits.** Do not commit. The owner commits. At the end, propose one
  commit message with no co-author trailer.
- **Public repo.** No keys, Drive folder ids, passwords or real ID numbers in
  code, tests, docs or the review log. Tests use synthetic values only.
- **One recording per nasheed:** MP3 only, checked by content and not only by
  name; at most 30 MB (`NASHEED_AUDIO_MAX_MB`, default 30).
- **Permissions.** Upload and remove need the nasheed session and
  `nasheeds.edit`. Listening is public and rate-limited like reading.
- **Drive.** Files are private (`uploadPrivateFile`) in the Drive folder
  `NASHEED_AUDIO_FOLDER` (default `Tamheed-Anasheed/audio`). A Drive file id
  never reaches the browser.
- **UI copy** (exact Arabic):

  | Where | Text |
  |---|---|
  | Play button | «استماع» |
  | Add-to-playlist button | «أضف إلى قائمة» |
  | Playlists screen and header link | «قوائمي» |
  | Download a playlist | «تنزيل للاستماع دون إنترنت» |
  | Remove a download | «إزالة التنزيل» |
  | Edit-screen area | «التسجيل الصوتي» |
  | Drive not connected | «التخزين غير متصل» |
  | Nasheed gone from a playlist | «غير متوفرة» |
  | Not downloaded and offline | «غير منزّلة» |

- **Not built:** shuffle, repeat, sleep timer, speed, synced lyrics, accounts,
  sharing playlists.
- **«خروج»** clears drafts only. Playlists and downloads stay.
- **Code comments** follow the repo's style: say what the owner decided and
  when (e.g. `(owner, 2026-12-03)`).

## Review Focus

1. **Range requests from iPhone.** `bytes=0-1`, an open-ended `bytes=N-`, and
   a start past the size. Expected: 206 with exact `Content-Range` and
   `Content-Length`, or 416. The response is never gzipped. → Task 3 tests.
2. **A recording replaced after a phone downloaded it.** Expected: the phone
   sees the newer `audio.updatedAt` when online, marks the download outdated
   and downloads it again on the next «تنزيل». Offline, it still plays the old
   one. → Task 7 tests.
3. **A non-MP3 named `.mp3`, or a file over 30 MB.** Expected: 400 or 413 with
   an Arabic message. The current recording and the Drive folder are
   unchanged, with no orphan file. → Tasks 1 and 3 tests.
4. **Drive down or disconnected while listening or uploading.** Expected: the
   listen route answers 503 with an Arabic message and the player shows it
   without stopping the app. Upload answers «التخزين غير متصل». Downloaded
   nasheeds still play. → Tasks 3 and 5 tests.
5. **A nasheed in a playlist was deleted, or lost its audio.** Expected: the
   playlist shows it as «غير متوفرة», playback skips it, and it can be removed
   from the list. → Tasks 5 and 6 tests.

---

### Task 1: Audio on the nasheed service

**Files:**
- Modify: `server/services/nasheeds.js` (`view`, `createNasheeds`, `trashHooks.purge`, `defaultDeps`)
- Test: `server/test/nasheeds-service.test.js`

**Interfaces:**
- Consumes: `store` dependency (Task 2 shape):
  - `upload({ buffer, name, mimeType }) -> Promise<{ fileId }>`
  - `remove(fileId) -> Promise<void>`
  - `ready() -> Promise<boolean>`
- Produces:
  - `view(doc).audio` is `{ size, updatedAt } | null`. Never `fileId`.
  - `setAudio(id, { buffer, name, updatedAt }, req) -> Promise<view>`
  - `removeAudio(id, { updatedAt }, req) -> Promise<view>`
  - `audioFile(id) -> Promise<{ fileId, size, mimeType, updatedAt }>`. Throws
    404 `NO_AUDIO` when there is none.
  - `isMp3(buffer) -> boolean`, exported.
  - `AUDIO_MAX_BYTES`, exported.

- [ ] **Step 1: Write failing tests** in `nasheeds-service.test.js`, using the
  file's existing fake models plus a fake store that records calls:
  - `setAudio stores the recording and view shows size and updatedAt but no fileId`:
    - `view.audio` deep-equals `{ size: buffer.length, updatedAt: <the new stamp> }`.
    - `"fileId" in view.audio === false`.
    - The audit row has `action: "audio"`.
  - `setAudio replaces the old file only after the new one is recorded`: the
    store's call order is `["upload:new", "remove:old"]`.
  - `setAudio refuses what is not MP3` → status 400, code `BAD_AUDIO`, and the
    store has no `upload` call.
  - `setAudio refuses over AUDIO_MAX_BYTES` → status 413, code `TOO_BIG`.
  - `setAudio on a stale updatedAt` → 409 `STALE`, and the uploaded file is
    removed again (no orphan).
  - `setAudio when Drive is not connected` (`ready()` resolves false) → 503,
    code `STORAGE_OFF`, message «التخزين غير متصل».
  - `removeAudio clears the field and deletes the file`.
  - `update keeps the audio`: editing the title leaves `audio` as it was.
  - `purge deletes the Drive file of a nasheed with audio` → `{ failed: 0 }`
    and `remove:<fileId>`. A store failure gives `{ failed: 1 }`.
  - `isMp3`:
    - true for a buffer starting `ID3`;
    - true for one starting `0xFF 0xFB`;
    - false for `%PDF`;
    - false for an empty buffer.

- [ ] **Step 2: Run them to see them fail.**
  Run: `cd server && node --test test/nasheeds-service.test.js`.
  Expected: FAIL (`setAudio is not a function`).

- [ ] **Step 3: Implement the service changes.**
  - `AUDIO_MAX_BYTES = Number(process.env.NASHEED_AUDIO_MAX_MB || 30) * 1024 * 1024`.
  - `isMp3`: an `ID3` tag, or MPEG frame sync (`b[0] === 0xFF && (b[1] & 0xE0) === 0xE0`).
  - The stored field is
    `audio: { fileId, name, size, mimeType: "audio/mpeg", updatedAt, by: who(req) }`.
  - `setAudio` and `removeAudio` bump the nasheed's `updatedAt` with
    `nextStamp` and save with the same `{ _id, updatedAt }` filter as `update`.
  - Errors use the existing `fail` helper.
  - `defaultDeps` gets `store: require("./nasheedAudioStore").nasheedAudioStore()`.

- [ ] **Step 4: Run the tests again.** Expected: PASS, the whole file.

### Task 2: Drive audio store with Range

**Files:**
- Create: `server/services/nasheedAudioStore.js`
- Modify: `server/services/googleDrive.service.js` (`downloadStream` gains an optional range)
- Test: `server/test/nasheed-audio-store.test.js`

**Interfaces:**
- Produces:
  - `createAudioStore({ drive, folder }) -> { ready, upload, remove, stream }`
  - `stream(fileId, { start, end }) -> Promise<Readable>`
  - `nasheedAudioStore()` is the shared instance, with
    `folder = process.env.NASHEED_AUDIO_FOLDER || "Tamheed-Anasheed/audio"`.
  - `googleDrive.downloadStream(fileId, { start, end } = {})` sends the header
    `Range: bytes=start-end` when `start` is given.

- [ ] **Step 1: Write failing tests** with a fake `drive` object:
  - `ready is true only when getStatus says connected`.
  - `upload sends a private file into the folder`: it calls
    `uploadPrivateFile` with `folderPath: folder` and
    `mimeType: "audio/mpeg"`, and returns `{ fileId }` from the result's id.
  - `remove uses deleteByIdIfExists`.
  - `stream passes the byte range`: it calls `downloadStream("f1", { start: 10, end: 19 })`.

- [ ] **Step 2: Run them to see them fail.**
  Run: `node --test test/nasheed-audio-store.test.js`. Expected: FAIL (module
  not found).

- [ ] **Step 3: Implement the store and the range on `downloadStream`.**
  - Read `getStatus()` and `uploadPrivateFile()` for their exact return shapes
    and map them.
  - The range goes through gaxios as
    `{ responseType: "stream", headers: { Range: ... } }`.

- [ ] **Step 4: Run the tests again.** Expected: PASS. Also run
  `node --test test/photo-storage.test.js`; it still passes, because
  `downloadStream` with no range is unchanged.

### Task 3: Routes: upload, remove, listen

**Files:**
- Modify: `server/Entities/Nasheed/Nasheed.route.js`
- Create: `server/utils/byteRange.js`
- Test: `server/test/nasheed-route.test.js`, `server/test/route-guards.test.js`,
  `server/test/byte-range.test.js`

**Interfaces:**
- Consumes:
  - Task 1: `setAudio`, `removeAudio`, `audioFile`, `AUDIO_MAX_BYTES`.
  - Task 2: `store.stream`.
- Produces (HTTP):
  - `PUT /api/nasheed/:id/audio`: multipart field `audio`, plus field
    `updatedAt`. Needs `nasheeds.edit`. Answers `{ ok, nasheed }`.
  - `DELETE /api/nasheed/:id/audio`: JSON `{ updatedAt }`. Needs
    `nasheeds.edit`. Answers `{ ok, nasheed }`.
  - `GET /api/nasheed/public/:id/audio`: public. Answers 200, or 206 with
    Range, with `Content-Type: audio/mpeg`, `Accept-Ranges: bytes`,
    `Cache-Control: private, max-age=86400`, and `ETag: "<audio.updatedAt ms>"`.
    Answers 404 `NO_AUDIO`, 416 for an unsatisfiable range, and 503 on a Drive
    failure.
  - `parseRange(header, size) -> { start, end } | null | "unsatisfiable"`.
  - `publicView` includes `audio`.
  - `createNasheedRouter` deps gain `store`.

- [ ] **Step 1: Write failing tests.**
  - `byte-range.test.js`, with size 100:
    - no header → `null`;
    - `bytes=0-1` → `{0,1}`;
    - `bytes=10-` → `{10,99}`;
    - `bytes=-10` → `{90,99}`;
    - `bytes=0-500` → `{0,99}`;
    - `bytes=100-` → `"unsatisfiable"`;
    - `bytes=5-2` → `"unsatisfiable"`;
    - multiple ranges → `null` (send the whole file).
  - `nasheed-route.test.js`:
    - `a guest streams the audio with a range` → 206 with
      `content-range: bytes 0-1/<size>`, `content-length: 2`, no
      `content-encoding`, and `cache-control` not `no-store`.
    - `a guest gets the whole file` → 200 with `content-length = size`.
    - `no audio` → 404.
    - `bytes=999999-` → 416 with `content-range: bytes */<size>`.
    - `Drive throws while streaming` → 503 with an Arabic `message`.
    - `upload needs nasheeds.edit` → 403 with only `nasheeds.create`.
    - `upload passes buffer, name and updatedAt to setAudio`.
    - `upload over the cap` → 413 with an Arabic message.
    - `remove needs nasheeds.edit`.
    - `public list and one nasheed carry audio without fileId`.
  - `route-guards.test.js`: add both write routes with `nasheeds.edit`, in the
    file's existing table style.

- [ ] **Step 2: Run them to see them fail.**
  Run: `node --test test/byte-range.test.js test/nasheed-route.test.js test/route-guards.test.js`.
  Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Upload uses `multer({ storage: memoryStorage(), limits: { fileSize: AUDIO_MAX_BYTES, files: 1 } })`.
    Multer's `LIMIT_FILE_SIZE` maps to 413 with the message «الملف أكبر من 30 ميغابايت».
  - The audio GET route sets its own `Cache-Control`, overriding the router's
    `no-store`.
  - It answers 304 when `If-None-Match` matches.
  - The audio route is placed before `/public/:id` so it matches first.
  - Mount order keeps `/:id/audio` from colliding with the `/trash` routes.

- [ ] **Step 4: Run the tests again,** then the whole server suite.
  Run: `node --test`. Expected: all pass.

### Task 4: Deploy: upload size and docs

**Files:**
- Modify: `deploy/nginx-tamheed.conf` (nasheed server block), `deploy/DEPLOY.md`
- Test: `server/test/deploy-update.test.js` only if it already reads nginx
  conf. Otherwise this task needs no test, and the check is the grep in Step 2.

- [ ] **Step 1: Add the nginx location.** In the nasheed `server {}` block,
  before `location /`:
  - `location ~ ^/api/nasheed/[0-9a-fA-F]{24}/audio$`
  - `client_max_body_size 32m;`
  - `proxy_request_buffering off;`
  - `proxy_read_timeout 300s;`
  - the same `proxy_*` headers as `location /`.

  Add `proxy_buffering off;` for `^/api/nasheed/public/[0-9a-fA-F]{24}/audio$`,
  so long recordings stream. Leave the rest of the block at 1m.

- [ ] **Step 2: Verify.**
  Run: `grep -n "audio" deploy/nginx-tamheed.conf`. Expected: the two
  locations, inside the nasheed block only.

- [ ] **Step 3: Update `DEPLOY.md`** (Hebrew, like the file). Explain:
  - `NASHEED_AUDIO_MAX_MB` and `NASHEED_AUDIO_FOLDER`, with no real values;
  - that the nginx file must be copied again and `nginx -t && systemctl reload nginx` run;
  - that recordings live in the association's Drive, are not in the MongoDB
    backup, and Drive keeps them.

### Task 5: App: api, Edit-screen upload, listen button and player

**Files:**
- Modify: `apps/nasheed/src/api.js`, `apps/nasheed/src/screens/Edit.jsx`,
  `apps/nasheed/src/screens/Read.jsx`, `apps/nasheed/src/App.jsx`,
  `apps/nasheed/src/styles.css`
- Create: `apps/nasheed/src/player/queue.js`,
  `apps/nasheed/src/player/PlayerProvider.jsx`,
  `apps/nasheed/src/player/MiniPlayer.jsx`
- Test: `apps/nasheed/src/player/queue.test.js`,
  `apps/nasheed/src/player/PlayerProvider.test.js`,
  `apps/nasheed/src/screens/Edit.test.js`, `apps/nasheed/src/screens/Read.test.js`

**Interfaces:**
- Produces:
  - api:
    - `audioUrl(id, updatedAt) -> string`, which is
      `/api/nasheed/public/<id>/audio?v=<ms>`.
    - `uploadAudio(id, file, updatedAt, onProgress) -> Promise<{status, ok, data}>`,
      using XHR for progress and the same answer shape as `call`.
    - `removeAudio(id, updatedAt)`.
  - `queue.js` (pure functions):
    - `createQueue(items, index)` → `{ items, index }`;
    - `nextIndex(q)` and `prevIndex(q)` skip items with
      `playable === false`, and return -1 at the end;
    - `current(q)`.
  - `PlayerProvider` and `usePlayer()` give:
    - state: `current`, `playing`, `position`, `duration`, `error`;
    - actions: `playOne(nasheed)`, `playList(items, startIndex)`, `toggle()`,
      `next()`, `prev()`, `seek(seconds)`.
    - An item is `{ id, title, src, playable }`.
  - `sourceFor(nasheed) -> Promise<string|null>`, from Task 7, through a
    `resolveSource` prop that defaults to the network `audioUrl`.

- [ ] **Step 1: Write failing tests.**
  - `queue.test.js`:
    - `next skips unplayable`;
    - `next at the end gives -1`;
    - `prev at start stays 0`.
  - `PlayerProvider.test.js`:
    - mock `HTMLMediaElement.prototype.play`/`pause`, and
      `navigator.mediaSession` with a `setActionHandler` spy;
    - `playList sets src of one shared audio element and plays`;
    - `ended moves to the next playable item on the same element`;
    - `media session gets title and nexttrack/previoustrack handlers`;
    - `an audio error shows «تعذّر تشغيل التسجيل» and the app keeps working`.
  - `Read.test.js`:
    - `«استماع» shows only when nasheed.audio is set`;
    - clicking it calls `playOne` with `src` ending `?v=<ms>`.
  - `Edit.test.js`:
    - `«التسجيل الصوتي» appears on edit, not on a new nasheed`;
    - `choosing a file calls uploadAudio with the nasheed's updatedAt and shows the new size`;
    - `a 409 shows the stale message and keeps the old recording`;
    - `«حذف التسجيل» calls removeAudio after confirm`.

- [ ] **Step 2: Run them to see them fail.**
  Run: `cd apps/nasheed && npx react-scripts test --watchAll=false src/player src/screens/Read.test.js src/screens/Edit.test.js`.
  Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `PlayerProvider` wraps `<Shell/>` in `App.jsx`.
  - `MiniPlayer` is fixed at the bottom and hidden when nothing is loaded.
    Tapping the title navigates to `/n/:id`.
  - `<main>` gets bottom padding while it shows.
  - One `new Audio()` is created once, held in a ref, and never re-created.
  - Media Session artwork is `/icons/icon-512-v2.png`.
  - In the Edit screen, accept `audio/mpeg,.mp3`. After an upload, take the
    returned nasheed's `updatedAt` as the base for the text save, so the next
    «حفظ» is not stale.

- [ ] **Step 4: Run the tests again,** then the whole app suite.
  Run: `npx react-scripts test --watchAll=false`. Expected: all pass.

### Task 6: Playlists «قوائمي»

**Files:**
- Create: `apps/nasheed/src/playlists/store.js`,
  `apps/nasheed/src/screens/Playlists.jsx`, `apps/nasheed/src/ui/AddToList.jsx`
- Modify: `apps/nasheed/src/App.jsx` (routes `/lists` and `/lists/:id`,
  header link «قوائمي»), `apps/nasheed/src/screens/Read.jsx` («أضف إلى قائمة»)
- Test: `apps/nasheed/src/playlists/store.test.js`,
  `apps/nasheed/src/screens/Playlists.test.js`

**Interfaces:**
- Consumes: `usePlayer().playList` (Task 5), `api.listPublic`.
- Produces, in `store.js` (key `nasheed.playlists`, value
  `[{ id, name, items: [nasheedId] }]`):
  - `readLists()`
  - `createList(name) -> list`
  - `renameList(id, name)`
  - `deleteList(id)`
  - `addItem(id, nasheedId)`, which ignores duplicates
  - `removeItem(id, index)`
  - `moveItem(id, from, to)`
  - `onListsChange(fn) -> unsubscribe`, for same-tab updates

- [ ] **Step 1: Write failing tests.**
  - `store.test.js`:
    - `create, add, move, remove, rename, delete round-trip through localStorage`;
    - `add ignores a duplicate`;
    - `a broken value in localStorage reads as no lists`;
    - `names are trimmed and capped at 60`.
  - `Playlists.test.js`:
    - `a list plays from the tapped item with the nasheeds that have audio`;
    - `a deleted nasheed shows «غير متوفرة», is not playable, and can be removed`;
    - `up/down reorder`;
    - `«خروج» does not clear lists` (use the existing sign-out helper in
      `App.test.js`).

- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `/lists` shows the lists with «قائمة جديدة».
  - `/lists/:id` shows the items with ▶, up, down and remove, plus «تشغيل الكل».
  - `AddToList` is a small sheet on Read: pick a list or make a new one.
  - Reorder uses the same up/down buttons as the edit screen.

- [ ] **Step 4: Run the tests again.** Expected: PASS, the whole app suite.

### Task 7: Offline downloads

**Files:**
- Create: `apps/nasheed/src/offline/store.js`,
  `apps/nasheed/src/offline/libraryCache.js`
- Modify: `apps/nasheed/src/screens/Playlists.jsx` (download/remove/usage),
  `apps/nasheed/src/screens/Library.jsx`, `apps/nasheed/src/screens/Read.jsx`
  (fallbacks), `apps/nasheed/src/App.jsx` (pass `resolveSource`),
  `apps/nasheed/package.json` (devDependency `fake-indexeddb`),
  `apps/nasheed/src/setupTests.js` (create if missing:
  `import "fake-indexeddb/auto"`)
- Test: `apps/nasheed/src/offline/store.test.js`,
  `apps/nasheed/src/screens/Library.test.js`, `apps/nasheed/src/screens/Read.test.js`

**Interfaces:**
- Consumes: `api.audioUrl`, `api.getPublic`.
- Produces:
  - `store.js` (IndexedDB `nasheed-offline` v1, stores `audio` keyed by id
    with `{ id, updatedAt, blob }`, and `nasheeds` keyed by id with
    `{ id, nasheed }`):
    - `downloadNasheeds(nasheeds, onProgress) -> { done, failed }`, which
      fetches only those that are missing or outdated;
    - `removeDownloads(ids)`;
    - `downloadState(nasheed) -> "none" | "ready" | "outdated"`;
    - `sourceFor(nasheed) -> Promise<string|null>`, a blob URL when ready or
      outdated (offline), else `audioUrl`, else `null` when offline with
      nothing;
    - `offlineNasheed(id)`;
    - `usage() -> bytes`;
    - `askPersist()`.
  - `libraryCache.js`: `saveLibrary(list)` and `readLibrary()`, under the
    `localStorage` key `nasheed.library`.

- [ ] **Step 1: Write failing tests.**
  - `store.test.js`, with mocked `fetch` returning a Blob:
    - `download keeps audio and words`;
    - `a second download skips what is ready`;
    - `a newer audio.updatedAt makes it outdated and the next download replaces it`;
    - `removeDownloads frees it and usage drops`;
    - `sourceFor gives a blob URL for a ready nasheed even with navigator.onLine false`;
    - `a fetch failure counts in failed and leaves others downloaded`.
  - `Library.test.js`: `offline (NETWORK) shows the last saved library, and nasheeds not downloaded are marked «غير منزّلة»`.
  - `Read.test.js`: `offline opens a downloaded nasheed from IndexedDB`.

- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Playlists gets «تنزيل للاستماع دون إنترنت», with progress shown as
    `n/m`, and «إزالة التنزيل».
  - A line shows the space used, in MB.
  - The first download calls `askPersist()`.
  - Library saves each good list it loads.
  - Revoke old blob URLs when the player moves on.

- [ ] **Step 4: Run the tests again.** Expected: PASS, the whole app suite.

### Task 8: Service worker so the installed app opens offline

**Files:**
- Create: `apps/nasheed/src/service-worker.js`,
  `apps/nasheed/src/serviceWorkerRegistration.js`
- Modify: `apps/nasheed/src/index.js` (register),
  `apps/nasheed/package.json` (workbox-core, workbox-precaching and
  workbox-routing at `6.6.0`, the System versions)
- Test: `apps/nasheed/src/serviceWorkerRegistration.test.js`

**Interfaces:**
- Produces:
  - The service worker precaches the build (`self.__WB_MANIFEST`) and serves
    `/index.html` for navigations. Excluded: `/api/` and any path with a file
    extension.
  - It does **not** cache API answers or audio; Task 7 owns offline data.
  - `register()` runs in production only. A new worker takes over on the next
    open (`skipWaiting` on a message, the same pattern as
    `apps/system/src/serviceWorkerRegistration.js`; copy only what is needed).

- [ ] **Step 1: Write the failing test** `register does nothing outside production and registers /service-worker.js in production`, modelled on `apps/system/src/serviceWorkerRegistration.test.js`.
- [ ] **Step 2: Run it to see it fail.** Expected: FAIL.
- [ ] **Step 3: Implement and build.**
  Run: `GENERATE_SOURCEMAP=false BUILD_PATH=build.check npx react-scripts build`.
  Expected: `build.check/service-worker.js` exists and contains `index.html`.
  Remove `build.check` afterwards.
- [ ] **Step 4: Run the whole app suite.** Expected: all pass.

### Task 9: Wrap-up

**Files:**
- Modify: `docs/AI_REVIEW_LOG.md`
- Create: `docs/reviews/2026-12-03-nasheed-audio-codex-request.md`

- [ ] **Step 1: Run everything.**
  Run: `cd server && node --test`, then
  `cd apps/nasheed && npx react-scripts test --watchAll=false` and a build.
  Expected: all pass, and the build compiles.
- [ ] **Step 2: Write the log entry.** Say what was built, the test counts,
  and what was not checked: a real Drive, a real iPhone or Android, nginx on
  the server.
- [ ] **Step 3: Write the Codex review request** in the style of
  `docs/reviews/2026-12-03-efficiency-fixes-codex-request.md`. Ask especially
  about:
  - the Drive id never reaching the browser;
  - the Range answers;
  - orphan files on failure;
  - the upload permission;
  - the offline store's outdated handling.
- [ ] **Step 4: Propose the commit message to the owner.** Do not commit.
