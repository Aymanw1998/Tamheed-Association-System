// One run at a time for a scheduled job (Codex efficiency review,
// 2026-12-03): a tick that comes while the previous run is still working
// joins that run instead of starting a second scan beside it. The job's own
// durable markers (sent, done, deduplication) still decide what is done; a
// failed run is over like any other, so the next tick tries again.
function singleRun(fn) {
  let running = null;
  return function run(...args) {
    if (running) return running;
    // Starts at once; a throw becomes a rejected run.
    running = (async () => fn(...args))().finally(() => { running = null; });
    return running;
  };
}

module.exports = { singleRun };
