// skipFor(paths, middleware): runs `middleware` on every request except those
// whose path is one of `paths` (case-insensitive, trailing slash ignored, the
// way Express matches routes). Used to keep xss-clean off the assistant's chat
// message, which must reach the model and storage as typed ("<3" stays "<3");
// the chat window only ever renders it as text. A path ending in "/*" also
// skips everything under it: the nasheed API (Codex, 2026-11-28), whose
// lines are only ever shown as text and must keep "<" as typed.
const normalize = (path) => String(path || "").toLowerCase().replace(/\/+$/, "") || "/";

function skipFor(paths, middleware) {
  const prefixes = paths.filter((p) => String(p).endsWith("/*")).map((p) => normalize(String(p).slice(0, -2)));
  const skipped = new Set(paths.filter((p) => !String(p).endsWith("/*")).map(normalize));
  return function skipForMiddleware(req, res, next) {
    const path = normalize(req.path);
    if (skipped.has(path) || prefixes.some((p) => path === p || path.startsWith(`${p}/`))) return next();
    return middleware(req, res, next);
  };
}

module.exports = { skipFor };
