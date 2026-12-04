You are Codex, the code reviewer for the Tamheed repository (a non-profit's own staff system). The owner asked Claude to add recordings to the nasheed site: one MP3 per nasheed kept privately in the association's Google Drive, listening for everyone (in the background, with the lock screen's buttons), personal playlists kept on the device, and listening without internet for what was downloaded. Please review the uncommitted change. Follow AGENTS.md and docs/AI_COLLABORATION.md.

Read-only. Do not edit files, commit, push, install packages or run builds. Do not read server/config/.env, credentials, runtime logs or user records. Review by reading `git diff` and the new untracked files; you may run the test files named here.

Design: docs/superpowers/specs/2026-12-03-nasheed-audio-design.md, and for the YouTube link docs/superpowers/specs/2026-12-04-nasheed-youtube-audio-design.md. Plan: docs/superpowers/plans/2026-12-03-nasheed-audio.md. The 2026-12-04 entry at the end of docs/AI_REVIEW_LOG.md describes what was built.

What changed:
1. Server: services/nasheeds.js (setAudio, removeAudio, audioFile, isMp3, AUDIO_MAX_BYTES; the view shows audio { size, updatedAt } only; purge deletes the Drive file); services/nasheedAudioStore.js (new; Drive private files in NASHEED_AUDIO_FOLDER); googleDrive.service.js downloadStream gains an optional byte range; utils/byteRange.js (new); Entities/Nasheed/Nasheed.route.js (PUT and DELETE /:id/audio with nasheeds.edit, multer in memory with the cap; public GET /public/:id/audio streaming by Range, ETag, 304/206/416/503). Tests: test/nasheeds-service.test.js, test/nasheed-route.test.js, test/nasheed-audio-store.test.js, test/byte-range.test.js, test/route-guards.test.js.
2. Deploy: deploy/nginx-tamheed.conf (two locations in the nasheed block: 32m upload with request buffering off; streaming with buffering off), deploy/DEPLOY.md item 9.
3. App (apps/nasheed): api.js (audioUrl, uploadAudio, removeAudio); player/ (queue.js, PlayerProvider.jsx with one <audio> and the Media Session, MiniPlayer.jsx); ui/AudioField.jsx on the edit screen; ui/AddToList.jsx; playlists/store.js and screens/Playlists.jsx («قوائمي», /lists); offline/store.js (IndexedDB downloads), offline/libraryCache.js; Library and Read fall back to the device without internet; service-worker.js and serviceWorkerRegistration.js (the installed app opens offline); package.json adds workbox 6.6.0 and fake-indexeddb (dev).

4. A recording from a YouTube link (added the same day): services/youtubeAudio.js (new; youtubeId, runTool, the yt-dlp call, one conversion at a time, errors); nasheeds.js setAudioFromYoutube; Nasheed.route.js PUT /:id/audio/youtube (nasheeds.edit); ui/AudioField.jsx and api.js audioFromYoutube; deploy/update.sh fetches and refreshes server/bin/yt-dlp (warn-only), server/.gitignore, the nginx upload location also matches /audio/youtube, DEPLOY.md item 9. Tests: test/youtube-audio.test.js, test/deploy-update.test.js, and the files above.
5. Dragging rows on the nasheed add/edit screen (added the same day, owner request): screens/Edit.jsx gains a handle ⠿ per row (pointer events followed on the window, so mouse and touch; scrolls near the screen's edges; the ▲▼ buttons stay), styles.css; tests in screens/Edit.test.js.

Please check especially:
- The YouTube link: nothing but an 11-character YouTube video id can reach yt-dlp (no other host, playlist, local address, option injection), the process is spawned without a shell and killed on time, the temp folder is always removed, and a failure never leaves the converter busy.
- The Drive file id never reaches the browser (list, one nasheed, ETag, errors), and a recording stays private in Drive.
- The Range answers (bytes=0-1, open, suffix, past the end), no gzip on them, and the Drive stream stopped when the listener leaves.
- No orphan file in Drive on any failure (stale version, failed save, Drive error), and the old file removed only after the new one is recorded.
- Upload and remove need nasheeds.edit; the session and SameSite cookie rules are unchanged; the 32m limit applies only to the upload path.
- The offline store: an outdated download is replaced on the next download, still plays offline, and nothing staff-only is kept on the device.
- Dragging: the row always ends where the pointer is let go, a drag never stays stuck (pointerup/pointercancel anywhere), the autoscroll interval always stops, and the moved rows are what is saved.
- The service worker never caches /api answers or recordings and cannot keep an old site forever.

Run from server: `node --test test/nasheeds-service.test.js test/nasheed-route.test.js test/nasheed-audio-store.test.js test/byte-range.test.js test/route-guards.test.js test/youtube-audio.test.js test/deploy-update.test.js`. From apps/nasheed: `npx react-scripts test --watchAll=false`.

Report in English: problems ordered by severity, each with file:line, what goes wrong and the fix you recommend; then a final line "Verdict: approve" or "Verdict: changes requested".
