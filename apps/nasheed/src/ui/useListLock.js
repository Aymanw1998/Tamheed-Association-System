import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../api";

// One tab edits an occasion list at a time (owner, 2026-12-06), with the main
// system's timings (apps/system/src/locks/useItemLock.js): a heartbeat every
// 20 s while the edit page is open, another try every 15 s while someone
// else has it, and the list let go after 10 minutes without use. The server
// lets a lock lapse 120 s after its last heartbeat.
//   status: "loading" | "held" | "blocked" (holder: who has it)
//           | "paused" (reason "idle": let go after 10 minutes; "lost": the
//             heartbeat was refused, or none got through for 120 s; "left":
//             the page was left) — resume() takes it again
//           | "failed" (message: why; tried again every 15 s, except a list
//             that does not exist).
//   held: how many times it was taken, so the screen can re-read the list
//         after it was away.
// No id (a new list): nothing to lock, status "held".
export const HEARTBEAT_MS = 20 * 1000;
export const RETRY_MS = 15 * 1000;
export const IDLE_MS = 10 * 60 * 1000;
export const LOCK_TTL_MS = 120 * 1000;
const INPUT_EVENTS = ["keydown", "click", "touchstart", "input"];
// The latest hook of each list in this tab. The server keeps one lock per tab,
// so a hook that is gone lets the lock go only if no newer one took its place
// (StrictMode mounts twice; the edit page left and opened again at once).
const latest = new Map();

export default function useListLock(id) {
  const [state, setState] = useState({ status: id ? "loading" : "held", holder: null, reason: null, message: "", held: 0 });
  const control = useRef({ resume: () => {} });

  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    const me = {};
    latest.set(id, me);
    const mine = () => latest.get(id) === me || !latest.has(id);
    const letGo = () => { if (mine()) api.releaseOccasion(id); };
    let status = "loading";
    let lastBeatOk = 0;
    let beat = null;
    let retry = null;
    let idle = null;
    let taking = false;
    const set = (next) => {
      status = next.status;
      setState((prev) => ({ ...prev, holder: null, reason: null, message: "", ...next }));
    };
    const stopTimers = () => {
      clearInterval(beat);
      clearInterval(retry);
      clearTimeout(idle);
      beat = retry = idle = null;
    };
    const armIdle = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        if (!alive || status !== "held") return;
        stopTimers();
        set({ status: "paused", reason: "idle" });
        letGo();
      }, IDLE_MS);
    };
    const onInput = () => { if (status === "held") armIdle(); };

    async function take() {
      if (!alive || taking) return;
      taking = true;
      const res = await api.lockOccasion(id);
      taking = false;
      if (!alive) { if (res.ok) letGo(); return; }
      // Let go or paused meanwhile: a lock that came anyway is let go.
      if (status !== "loading" && status !== "blocked" && status !== "failed") { if (res.ok) letGo(); return; }
      if (res.ok) {
        clearInterval(retry);
        retry = null;
        setState((prev) => ({ status: "held", holder: null, reason: null, message: "", held: prev.held + 1 }));
        status = "held";
        lastBeatOk = Date.now();
        armIdle();
        clearInterval(beat);
        beat = setInterval(async () => {
          const answer = await api.heartbeatOccasion(id);
          if (!alive || status !== "held") return;
          if (answer.ok) { lastBeatOk = Date.now(); return; }
          // Refused, or none got through for the lock's lifetime: it is gone.
          if (answer.status === 410 || Date.now() - lastBeatOk >= LOCK_TTL_MS) {
            stopTimers();
            set({ status: "paused", reason: "lost" });
          }
        }, HEARTBEAT_MS);
        return;
      }
      if (res.status === 423) set({ status: "blocked", holder: res.data?.holder || null });
      else set({ status: "failed", message: api.errorText(res) });
      // A list that does not exist is not tried again.
      if (res.status === 404) { clearInterval(retry); retry = null; return; }
      // Someone else has it, or the network or the server failed: try again.
      if (!retry) retry = setInterval(take, RETRY_MS);
    }

    control.current.resume = () => {
      if (status !== "paused") return;
      set({ status: "loading" });
      take();
    };
    // Leaving the page lets the list go; a page brought back from the
    // browser's cache takes it again.
    const onClose = () => {
      if (status !== "held") return;
      stopTimers();
      set({ status: "paused", reason: "left" });
      api.releaseOccasionOnClose(id);
    };
    const onShow = (event) => {
      if (!event.persisted || status !== "paused") return;
      set({ status: "loading" });
      take();
    };
    INPUT_EVENTS.forEach((type) => window.addEventListener(type, onInput, true));
    window.addEventListener("pagehide", onClose);
    window.addEventListener("pageshow", onShow);
    take();
    return () => {
      alive = false;
      INPUT_EVENTS.forEach((type) => window.removeEventListener(type, onInput, true));
      window.removeEventListener("pagehide", onClose);
      window.removeEventListener("pageshow", onShow);
      stopTimers();
      if (status === "held") letGo();
      if (latest.get(id) === me) latest.delete(id);
    };
  }, [id]);

  const resume = useCallback(() => control.current.resume(), []);
  return { ...state, resume };
}
