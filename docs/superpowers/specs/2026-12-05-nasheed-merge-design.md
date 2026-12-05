# Merging nasheeds — short design (2026-12-05)

## Why
Owner: some nasheeds were entered as two separate nasheeds although they are
one ("as if the two parts are the same part"). The manager joins them into one
nasheed with a new name, and the two old ones are deleted.

## What
- Two nasheeds **or more**, in the order the manager picks (owner, 2026-12-05).
- On the edit screen of a nasheed: «دمج مع أناشيد أخرى» opens the merge page
  (/merge) with this nasheed first. The manager adds more with the usual search,
  each added at the end, can move any up or down or take it out, sees the merged
  lines (each nasheed's lines in that order), types the new title (required),
  and presses «دمج» (enabled from two nasheeds).
- The merged nasheed is a new nasheed: the new title and the lines of all of
  them in the chosen order. **No recording** (owner, 2026-12-05): an MP3 is uploaded
  to it later if wanted.
- All the old nasheeds go to «سلة المحذوفات» as a normal delete, each with its
  own recording, so any can be restored; deleting them for good there
  deletes their recordings as today. Nothing is shared between the new
  nasheed and the old ones, so no file is ever deleted from under the new one.
- After the merge the site opens the new nasheed.
- Who: someone with both `nasheeds.edit` and `nasheeds.delete` (builder's
  call: it changes content and deletes).
- Audit: one entry «merge» naming the old nasheeds and the new one, besides
  the usual create/delete entries.

## Approaches
1. **One server call (picked).** `POST /api/nasheed/merge` with the ids in
   order, each with its `updatedAt`, and the title. The server checks every
   version is current, creates the new nasheed, then deletes the old ones; if a
   delete fails it undoes what it did (restores those deleted, removes the new one)
   and answers "changed meanwhile". One request, one audit trail, checked
   permissions in one place.
2. Screen does create + one delete each. Rejected: a dropped connection half way
   leaves three nasheeds or a lost one.

## Not doing (ask first)
- Keeping «قوائمي» lists on phones pointing at the old nasheeds (they lose them).
- Moving a recording over.
