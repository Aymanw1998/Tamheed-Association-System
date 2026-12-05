# A nasheed's recording from any video or audio — short design (2026-12-05)

## Why
Owner: instead of only a YouTube link → MP3, take a video or a link and turn
anything into MP3 (2026-12-05). Asked, the owner chose both: any video or
audio file, and links from other sites.

## What
1. **Any video or audio file.** «رفع ملف» on the recording accepts, besides
   MP3, a phone video (mp4, mov, 3gp, webm), a WhatsApp voice note (opus/ogg),
   m4a/aac, wav, flac, amr. An MP3 is kept as it is (as today); anything else is
   converted on the server by ffmpeg (already installed for YouTube) to MP3
   (sound only, mono 128 kbps for speech-and-song, builder's call), then saved
   to Drive like any recording.
   - **No limit** (owner, 2026-12-05) on the size of the file, the size of
     the MP3, or the length — for files and links alike (today's 30 MB and
     20 minutes go). The file is written to a temporary file on the server,
     never held in memory; nginx lets any size through only to the recording
     upload address. What still bounds it: the server's free disk while
     converting, and the Drive's space.
   - One conversion at a time (shared with the link conversion). Only a guard
     against a stuck conversion: stopped after 30 minutes without finishing
     (builder's call; ffmpeg takes sound out of an hour of video in about a
     minute). The temporary files are always deleted.
2. **Links from other sites.** The link field takes, besides YouTube:
   Facebook (incl. fb.watch), Instagram, TikTok, SoundCloud, X/Twitter, Vimeo
   (builder's list, correct me). Converted by yt-dlp like YouTube.
   - Safety: only those hosts are accepted (checked as for YouTube: https,
     no user/password/port), and yt-dlp is told to use only those sites'
     extractors (`--use-extractors`), never the generic one, so a link can
     never make the server fetch any other address. One video only, never a
     playlist or a profile.
   - Instagram/Facebook often refuse a server without a signed-in account;
     then the message says so and suggests downloading the video and uploading
     it as a file (part 1). No account or cookies are put on the server.
3. The screen: the recording box says «رفع ملف صوت أو فيديو» and «رابط فيديو
   (YouTube، فيسبوك، إنستغرام، تيك توك…)»; the field's file picker allows
   `audio/*,video/*`.

4. **Cutting a part** (owner, 2026-12-05). Optional «قص مقطع» with «من» and
   «إلى» (m:ss or h:mm:ss; either may stay empty = from the start / to the end).
   - For a file: the chosen file plays on the page before upload (from the
     device, nothing sent yet), with «البداية من هنا» / «النهاية هنا» setting
     the times from where it is playing.
   - For a link: the times are typed (the other sites cannot play inside the
     page).
   - The server cuts while converting (ffmpeg `-ss/-to`; yt-dlp
     `--download-sections`). Checked: «إلى» after «من»; a cut that starts
     after the end of the video says so.

## Approaches
- **Convert on the server with ffmpeg (picked).** Works for every phone and
  file the same way; ffmpeg is already there.
- Convert in the browser (ffmpeg.wasm). Rejected: a ~30 MB download to the
  manager's phone, slow and often failing on iPhone.

## Not doing (ask first)
- Cutting the recording a nasheed already has (only while adding a new one).
- Sites beyond the list; signing in to Instagram/Facebook from the server.
