// The nasheed site's service worker (owner, 2026-12-03): the installed web
// app opens without internet (service-worker.js). Production builds only. A
// new version takes over by itself; the page checks for one when it is shown
// again.
let started = false;

export function register() {
  if (started || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  started = true;
  const start = () => {
    navigator.serviceWorker.register(`${process.env.PUBLIC_URL || ""}/service-worker.js`, { updateViaCache: "none" })
      .then((reg) => {
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden && navigator.onLine !== false) reg.update().catch(() => {});
        });
      })
      .catch((error) => console.error("[sw] registration failed", error));
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
