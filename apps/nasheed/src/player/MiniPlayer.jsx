import { Link } from "../router.jsx";
import { usePlayer } from "./PlayerProvider.jsx";

const clock = (s) => {
  const t = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

// The player bar at the bottom of every page (owner, 2026-12-03).
export default function MiniPlayer() {
  const { current, playing, position, duration, error, toggle, next, prev, seek, close, queue } = usePlayer();
  if (!current) return null;
  const many = (queue?.items?.length || 0) > 1;
  return (
    <div className="mini-player" role="region" aria-label="المشغّل">
      <div className="row">
        <Link to={`/n/${current.id}`} className="grow mini-title">{current.title}</Link>
        <button type="button" aria-label="إغلاق المشغّل" onClick={close}>✕</button>
      </div>
      <div className="row mini-controls">
        {many && <button type="button" aria-label="السابق" onClick={prev}>⏮</button>}
        <button type="button" className="primary" aria-label={playing ? "إيقاف مؤقت" : "تشغيل"} onClick={toggle}>{playing ? "⏸" : "▶"}</button>
        {many && <button type="button" aria-label="التالي" onClick={next}>⏭</button>}
        <span className="muted">{clock(position)}</span>
        <input type="range" className="grow" aria-label="موضع التشغيل" min="0" max={duration || 0} step="1" value={Math.min(position, duration || 0)} onChange={(e) => seek(Number(e.target.value))} />
        <span className="muted">{clock(duration)}</span>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
