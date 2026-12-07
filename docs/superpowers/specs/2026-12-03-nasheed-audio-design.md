# Nasheed audio, personal playlists and listening offline — design

Date: 2026-12-03. Status: draft for the owner's approval.

## Intent

The owner wants every nasheed on the nasheed site (Tamheed-Anasheed) to be
listenable, not only readable. Anyone who installed the web app can listen to a
nasheed that has a recording, build their own playlists for their own listening,
and keep listening after leaving the web app (screen off, another app in front).
Listening works with an internet connection and without one, for what was
downloaded to the phone beforehand.

## Goals

1. **One MP3 per nasheed.** A staff member who may edit nasheeds attaches,
   replaces or removes the recording on the existing edit screen.
2. **Listening for everyone.** Guests need no sign-in, as for reading today. A
   ▶ button on a nasheed's page plays it beside its words.
3. **Personal playlists, kept on the device.** A listener can have several
   named playlists. They can add a nasheed from its page, reorder, remove and
   delete. Playback moves to the next nasheed by itself. There is no account
   and no sharing. A playlist lives only on that phone, so it is lost when the
   web app's data is cleared or the phone is replaced.
4. **Background playback.** Playing goes on with the screen locked or the app in
   the background. The lock screen and notification show the nasheed's title
   with play/pause, next and previous (Media Session API).
5. **Offline.** «تنزيل للاستماع دون إنترنت» on a playlist keeps its nasheeds'
   words and recordings on the device. The web app then opens and plays them
   with no connection. Downloads can be removed, and the space they take is
   shown.

## Non-goals

- Accounts or sign-in for listeners. Syncing playlists between devices.
  Sharing playlists.
- Shuffle, repeat, sleep timer, playback speed and lyrics that scroll in time
  (not asked for; ask before adding).
- Recording or editing audio on the site.
- Audio formats other than MP3 (MP3 plays everywhere).
- Changes to the staff-only «بناء قائمة» PDF list, which stays as it is (since 2026-12-06 «قوائم المناسبات»: see `2026-12-06-nasheed-occasion-lists-design.md`).

## Anti-goals (a failure even if it works)

- A recording that the public can reach in Drive directly, or a Drive link
  that exposes the association's Drive.
- Losing a recording because Drive files were not tracked: a nasheed pointing
  at a missing file, or orphan files nobody can find.
- The nasheed site no longer opening, or reading slowing down, because of
  audio. Reading must work the same as today for a nasheed with no recording.

## Constraints found in the project

- **Who uses the site.** Guests read with no sign-in. Staff sign in with
  `nasheeds.create`, `nasheeds.edit`, `nasheeds.delete` and `nasheeds.purge`
  (`server/Entities/Nasheed/Nasheed.route.js`). The session is the
  `nasheed_session` cookie, path `/api/nasheed`.
- **Where files go.** The owner chose Google Drive. The system already stores
  files in the association's Drive through `server/services/googleDrive.service.js`:
  `uploadPrivateFile`, `ensureFolderPath`, `downloadStream`, `getFileInfo`,
  `deleteByIdIfExists`, `getStatus`. Files are private, and the server is the
  only way in.
- **Upload size.** nginx allows `client_max_body_size 1m` on the nasheed host
  (`deploy/nginx-tamheed.conf`). A recording is about 3–10 MB.
- **No service worker on the nasheed app today.** It cannot open offline. System
  and Sport have one (`src/service-worker.js`, CRA/workbox `injectManifest`).
- **The nasheed list** is `GET /api/nasheed/public` (`_id`, `title`, `lines`,
  `updatedAt`). Deletes go to the recycle bin for 30 days and can be restored.
  Edits are saved only over the version they were read from (409 `STALE`).
- **The repo is public.** No keys or folder ids in committed files.

## Approaches considered (storage of the recordings)

| | Where | Trade-off |
|---|---|---|
| A | Google Drive, private, served through the server — **chosen by the owner** | Uses the Drive the association already pays for and manages. Big files stay out of the database and the server's disk. Every play the phone has not downloaded passes through the server from Drive. If the Drive connection breaks, new playing stops, while downloaded nasheeds still play. |
| B | A folder on the server's disk | Simplest and fastest. Not covered by any backup unless one is added. A server rebuild loses the audio. |
| C | MongoDB (GridFS) | Backed up with the data, but every nightly backup grows by all the audio. |

Rejected outright: YouTube or other outside links (no offline, unreliable in
the background), and the System's «الملفات» page (staff-private files, and a
delete there would break a nasheed).

## Design

### Server

- **Data.** A nasheed gains an optional `audio`:
  `{ fileId, name, size, mimeType: "audio/mpeg", duration?, updatedAt, by: { tz, name } }`.
  `publicView` adds `audio: { size, updatedAt, duration? } | null`, never the
  Drive file id.
- **Upload.** `PUT /api/nasheed/:id/audio` requires `requireNasheed` and
  `nasheeds.edit`. It is a multipart upload of one file, with a 30 MB cap
  (`NASHEED_AUDIO_MAX_MB`) and MP3 only, checked by content and not only the
  extension. It is saved with `uploadPrivateFile` into one Drive folder
  `Tamheed-Anasheed/audio`, then recorded on the nasheed. The old file is
  removed after the new one is recorded. The upload carries the nasheed's
  `updatedAt` and answers 409 like an edit. nginx gets a larger
  `client_max_body_size` for this path only. The rest of the nasheed host stays
  at 1m. Each upload writes an audit row, like an edit.
- **Remove.** `DELETE /api/nasheed/:id/audio` requires `nasheeds.edit`. It
  clears the field, deletes the Drive file and writes an audit row.
- **Listen.** `GET /api/nasheed/public/:id/audio` is public and rate-limited
  like reading. It streams from Drive with HTTP Range (206, `Accept-Ranges`,
  `Content-Length`), which iPhone needs to seek and to play at all. It sends
  `Cache-Control: private, max-age` and an `ETag` from `audio.updatedAt`. A
  nasheed with no audio answers 404. A Drive failure answers 503 with an Arabic
  message.
- **Delete and restore.** A nasheed in the recycle bin keeps its Drive file, so
  a restore brings the audio back. Purging it, or the 30-day cleanup, deletes
  the Drive file.
- **Drive not connected.** Upload answers a clear error («التخزين غير متصل»).
  Reading is unaffected.

### Web app (apps/nasheed)

- **Player.** One `<audio>` element for the whole app, outside the screens, so
  it survives moving between pages. A mini-player bar at the bottom shows the
  title, play/pause, previous/next and a seek bar, and tapping it opens the
  nasheed. Media Session supplies the title, artwork (the logo) and the
  lock-screen actions.
- **Nasheed page.** ▶ «استماع» and «أضف إلى قائمة» appear only when the nasheed
  has audio.
- **Playlists screen** «قوائمي»: create, rename, delete, reorder (up/down
  buttons, as in the edit screen), play from any item, and
  «تنزيل للاستماع دون إنترنت» / «إزالة التنزيل» per playlist. Kept in
  `localStorage` (ids and names only).
- **Offline.**
  - The recordings and the nasheed's words are kept in IndexedDB as blobs,
    keyed by nasheed id and `audio.updatedAt`, and played from a blob URL.
    Downloading asks the browser for persistent storage
    (`navigator.storage.persist`).
  - A newer `audio.updatedAt` online marks the download as outdated, and it is
    fetched again.
  - A new service worker caches the app shell so the web app opens with no
    connection. With no connection the app shows the library from the last
    list it saw and plays what was downloaded. Nasheeds that were not
    downloaded are greyed out.
- **Edit screen.** An «التسجيل الصوتي» area: choose a file, upload with
  progress, play what is there, replace or remove. This is staff only,
  `nasheeds.edit`.
- **«خروج»** keeps playlists and downloads. They belong to the listener on the
  device, not to the staff session. Only drafts are cleared, as today.

### Phones

- **Android (Chrome) and computers.** Background playback, lock-screen controls
  and auto-advance work.
- **iPhone (installed web app).** Playing with the screen locked works on
  current iOS. Moving to the next nasheed while in the background is not always
  allowed by iOS. The player swaps the source on one element at `ended` (the
  most reliable way), but this must be tried on a real iPhone, and the owner
  told plainly if it still stops between nasheeds.

## Left to the builder

- The exact folder name in Drive and the env name for the size cap (documented
  in DEPLOY.md, values never in the repo).
- Whether to read the MP3 duration on upload (nice to show; not required).
- Rate limits for the audio route (a Range request per seek counts).
- Service worker details: which routes it caches, and the update-on-entry
  behaviour used in System.
- Tests: server route guards, Range answers, 409 on upload, purge deleting the
  file, player and playlist logic, and offline storage with a fake IndexedDB.

## Decisions taken in conversation

- Every nasheed can have an MP3 (owner).
- Everyone who installed the web app listens. Playlists are for one's own
  listening only (owner).
- Listening with and without internet (owner).
- Recordings are stored physically in Google Drive (owner).
- My calls (owner may change):
  - Playlists on the device with no accounts.
  - Several named playlists.
  - Upload by `nasheeds.edit`.
  - 30 MB cap.
  - MP3 only.
  - Playlists and downloads kept on «خروج».
  - No shuffle or repeat.
