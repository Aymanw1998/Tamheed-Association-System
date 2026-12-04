# A nasheed's recording from a YouTube link — short design

Date: 2026-12-04. Status: approved by the owner in conversation ("כן"), as an
addition to `2026-12-03-nasheed-audio-design.md`.

## Intent

Staff who may edit a nasheed often have its recording on YouTube rather than as
a file. They paste the link; the server takes the sound, makes an MP3 and keeps
it in Drive exactly as an uploaded file. Uploading a file stays as it is and is
the fallback whenever YouTube refuses.

## What was checked first

On the production server (2026-12-04), `yt-dlp -f bestaudio --simulate` on a
YouTube link found the audio stream (format 251) with no sign-in demanded, and
warned that it wants a JavaScript runtime (Node is installed). The server has
2 GB of memory (29% used) and 19.6 GB of disk (48.5% used).

## Approaches

| | How | Trade-off |
|---|---|---|
| A | The server runs `yt-dlp` + `ffmpeg` — **chosen** | Nothing for staff to install. Breaks when YouTube blocks the server's address or changes, so `yt-dlp` is refreshed on each update and the file upload stays. |
| B | A script on the owner's computer that turns a video into an MP3 | Never blocked, but every staff member needs it. |
| C | A third-party conversion service | Sends the association's links to a stranger; unreliable. Rejected. |

## Anti-goals

- A link that makes the server fetch anything other than one YouTube video
  (another site, a playlist, a local address).
- Two conversions at once slowing the sites or MongoDB.
- A request that hangs forever.

## Design

- **Route.** `PUT /api/nasheed/:id/audio/youtube`, JSON `{ url, updatedAt }`,
  `nasheeds.edit`, like the upload.
- **The link.** Only `youtube.com` (www, m, music) and `youtu.be`, as
  `watch?v=`, `youtu.be/<id>`, `/shorts/<id>`, `/live/<id>` or `/embed/<id>`.
  The server keeps only the 11-character video id and hands `yt-dlp` its own
  `https://www.youtube.com/watch?v=<id>`, after `--`, with
  `--use-extractors youtube --no-playlist --no-config`. Anything else: 400
  `BAD_LINK`.
- **The conversion.** Best audio only, to MP3 at 128 kbps, at most 20 minutes
  (`--match-filter`), into a fresh temp folder that is always removed. Node
  is given as the JavaScript runtime. Killed after 4 minutes. One at a time:
  a second request meanwhile answers 429 `BUSY`.
- **Before converting**, the nasheed's version and Drive are checked, so a stale
  screen or a disconnected Drive does not spend minutes for nothing. The MP3 is
  then saved through the same `setAudio` (content check, 30 MB cap, version,
  Drive, audit). The audit row carries the video id. The file is named after
  the video's title.
- **Errors in Arabic:** not set up on the server (no `yt-dlp` or `ffmpeg`),
  YouTube refused the server, video private or gone, longer than 20 minutes,
  took too long, any other failure. Each one that is YouTube's fault suggests
  uploading the file instead.
- **Where the tools live.** `yt-dlp` as one file in `server/bin/` (ignored by
  git), fetched and refreshed by `deploy/update.sh`; a failure there does not
  stop the update. `YTDLP_PATH` overrides the place. `ffmpeg` from `apt`, once.
- **nginx.** The upload location's pattern also takes `/audio/youtube`, so it
  gets the same 300-second read timeout.
- **The edit screen.** Under the upload: a link field and «تحويل من YouTube»,
  with «جارٍ التحويل… قد يستغرق دقيقة» while it runs.

## Tasks

1. `server/services/youtubeAudio.js`: `youtubeId(url)`, `runTool(bin, args, {timeoutMs})`, `createYoutubeAudio({run, bin, tmpRoot})` → `toMp3(videoId)` → `{ buffer, title }`, errors as `{status, code, message}`; tests.
2. `nasheeds.js`: `setAudioFromYoutube(id, {url, updatedAt}, req)` with the
   early checks; `setAudio` takes an optional `source` for the audit; tests.
3. Route, route guards and route tests.
4. App: `api.audioFromYoutube`, the field in `AudioField`, tests.
5. `update.sh`, `server/.gitignore`, nginx, `DEPLOY.md` item 9.
