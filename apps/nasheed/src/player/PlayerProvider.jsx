import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { audioUrl } from "../api";
import { createQueue, current as currentOf, nextIndex, prevIndex } from "./queue";

// The player of the nasheed site (owner, 2026-12-03): one <audio> for the
// whole site, so playing goes on between pages and with the screen locked;
// the next nasheed plays by itself on the same element (the way an iPhone
// allows most); the lock screen shows the title and its buttons.
export const PLAY_ERROR = "تعذّر تشغيل التسجيل";
export const NOT_DOWNLOADED = "هذه الأنشودة غير منزّلة على الجهاز";
// An empty sound to start the element from the tap itself: an iPhone lets an
// element play only from a tap, and the real source is looked up on the
// device first (a download). Started once, the same element keeps playing
// the next nasheeds by itself.
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
const ARTWORK = [{ src: "/icons/icon-512-v2.png", sizes: "512x512", type: "image/png" }];

export const itemFor = (nasheed) => ({ id: nasheed._id, title: nasheed.title, nasheed, playable: Boolean(nasheed.audio) });
const networkSource = async (nasheed) => (nasheed?.audio ? audioUrl(nasheed._id, nasheed.audio.updatedAt) : null);

const NOOP = {
  current: null, playing: false, position: 0, duration: 0, error: "",
  playOne: async () => {}, playList: async () => {}, toggle: () => {}, next: () => {}, prev: () => {}, seek: () => {}, close: () => {},
};
const PlayerContext = createContext(NOOP);
export const usePlayer = () => useContext(PlayerContext);

export function PlayerProvider({ children, resolveSource = networkSource }) {
  const audioRef = useRef(null);
  const queueRef = useRef(null);
  const [queue, setQueue] = useState(null);
  const [playing, setPlaying] = useState(false);
  // What the element last said (its play / pause events).
  const playingRef = useRef(false);
  playingRef.current = playing;
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState("");

  const start = useCallback(async (q) => {
    const audio = audioRef.current;
    queueRef.current = q;
    setQueue(q);
    setError("");
    setPosition(0);
    setDuration(0);
    const item = currentOf(q);
    if (!item || !audio) return;
    const src = await resolveSource(item.nasheed);
    if (queueRef.current !== q) return;
    const old = audio.getAttribute("src");
    if (!src) {
      setError(NOT_DOWNLOADED);
      setPlaying(false);
      return;
    }
    audio.setAttribute("src", src);
    if (old && old.startsWith("blob:") && old !== src) URL.revokeObjectURL?.(old);
    if (typeof window.MediaMetadata === "function" && navigator.mediaSession) {
      navigator.mediaSession.metadata = new window.MediaMetadata({ title: item.title, artist: "أناشيد تمهيد", artwork: ARTWORK });
    }
    try {
      await audio.play();
    } catch {
      setError(PLAY_ERROR);
      setPlaying(false);
    }
  }, [resolveSource]);

  const next = useCallback(() => {
    const q = queueRef.current;
    const i = nextIndex(q);
    if (i < 0) {
      audioRef.current?.pause();
      setPlaying(false);
      return;
    }
    start({ ...q, index: i });
  }, [start]);

  const prev = useCallback(() => {
    const q = queueRef.current;
    if (!q) return;
    start({ ...q, index: prevIndex(q) });
  }, [start]);

  const playList = useCallback((items, index = 0) => {
    const audio = audioRef.current;
    if (audio && !audio.getAttribute("src")) {
      audio.setAttribute("src", SILENT);
      try { audio.play()?.catch?.(() => {}); } catch { /* not allowed here */ }
    }
    return start(createQueue(items, index));
  }, [start]);
  const playOne = useCallback((nasheed) => playList([itemFor(nasheed)], 0), [playList]);
  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !queueRef.current) return;
    if (playingRef.current) audio.pause();
    else audio.play().catch(() => setError(PLAY_ERROR));
  }, []);
  const seek = useCallback((seconds) => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(seconds)) audio.currentTime = seconds;
  }, []);
  const close = useCallback(() => {
    const audio = audioRef.current;
    audio?.pause();
    audio?.removeAttribute("src");
    queueRef.current = null;
    setQueue(null);
    setPlaying(false);
    setError("");
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    const on = {
      play: () => setPlaying(true),
      pause: () => setPlaying(false),
      timeupdate: () => setPosition(audio.currentTime || 0),
      durationchange: () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0),
      ended: () => { if (audio.getAttribute("src") !== SILENT) next(); },
      error: () => {
        const src = audio.getAttribute("src");
        if (src && src !== SILENT) { setError(PLAY_ERROR); setPlaying(false); }
      },
    };
    Object.entries(on).forEach(([name, fn]) => audio.addEventListener(name, fn));
    const session = navigator.mediaSession;
    if (session?.setActionHandler) {
      const set = (name, fn) => { try { session.setActionHandler(name, fn); } catch { /* not supported here */ } };
      set("play", () => audio.play().catch(() => {}));
      set("pause", () => audio.pause());
      set("nexttrack", () => next());
      set("previoustrack", () => prev());
      set("seekto", (d) => { if (Number.isFinite(d?.seekTime)) audio.currentTime = d.seekTime; });
    }
    return () => Object.entries(on).forEach(([name, fn]) => audio.removeEventListener(name, fn));
  }, [next, prev]);

  const value = useMemo(() => ({
    current: currentOf(queue), queue, playing, position, duration, error,
    playOne, playList, toggle, next, prev, seek, close,
  }), [queue, playing, position, duration, error, playOne, playList, toggle, next, prev, seek, close]);

  return (
    <PlayerContext.Provider value={value}>
      {children}
      <audio ref={audioRef} preload="metadata" hidden />
    </PlayerContext.Provider>
  );
}
