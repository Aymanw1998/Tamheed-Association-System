You are Codex, the code reviewer for the Tamheed repository (a non-profit's own staff system). The owner asked for a code-reading review of an uncommitted change. Follow AGENTS.md and docs/AI_COLLABORATION.md.

Read-only. Do not edit files, commit or push. Do not read server/config/.env, credentials or user records. Review by reading the code and running the project's existing test files only; do not write new scripts or probes.

The change: `git diff` against commit cc44015 on master. What it is meant to do is described in docs/AI_REVIEW_LOG.md, the 2026-11-28 entries at the end (the earlier findings, the fixes, and the owner's ruling that restore stays with nasheeds.delete, which is closed).

Please confirm, by reading the code:
1. After a correct password, the failure count is reset only while the account is unlocked (System, IT and nasheed sign-ins), and a sign-in is refused if the account became locked.
2. Session tokens carry `cv` (the credentials checked) and every session check compares it: server/utils/systemPassword.js tokenIsStale, middleware/authMiddleware.js, middleware/permissionMiddleware.js, getme and refreshAccessToken in Entities/User/User.controller.js, middleware/requireIt.js, middleware/requireNasheed.js.
3. Email-code tickets (Entities/User/SystemCode.auth.js), IT email codes (Entities/It/It.auth.js) and one-time passes (Entities/It/sitePass.js) are bound to the credentials at issue time, including those issued without cv.
4. The nasheed permissions (create, edit, delete, purge) are checked per route and in the trash, and the app shows only the allowed buttons.
5. apps/nasheed/src/screens/Build.jsx never offers a PDF made for an older list.

Run these existing test files: `node --test test/system-password.test.js test/login-lockout.test.js test/it-auth.test.js test/site-pass.test.js test/nasheed-auth.test.js test/nasheed-route.test.js test/user-permissions-api.test.js test/session-device-guard.test.js test/recycle-bin.test.js test/open-items.test.js` from the server folder.

Report in English: for each of the five points "confirmed" or "not confirmed" with file:line; then any problems you see, ordered by severity, each with file:line, what goes wrong and the fix you recommend; then a final line "Verdict: approve" or "Verdict: changes requested".
