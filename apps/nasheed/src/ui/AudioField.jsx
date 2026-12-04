import { useState } from "react";
import * as api from "../api";

// «التسجيل الصوتي» on the edit screen (owner, 2026-12-03): one MP3 per
// nasheed, for whoever may edit it. Each change is saved at once, over the
// nasheed's version; the new version goes back to the screen (onSaved), so
// its next «حفظ» is not refused as stale.
export const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} ميغابايت`;

export default function AudioField({ id, audio, updatedAt, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [converting, setConverting] = useState(false);

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setProgress(0);
    const res = await api.uploadAudio(id, file, updatedAt, setProgress);
    setBusy(false);
    if (!res.ok) { setError(api.errorText(res)); return; }
    onSaved(res.data.nasheed);
  };

  // A YouTube link (owner, 2026-12-04): the server takes the video's sound.
  const convert = async () => {
    if (busy || !link.trim()) return;
    setBusy(true);
    setConverting(true);
    setError("");
    const res = await api.audioFromYoutube(id, link.trim(), updatedAt);
    setBusy(false);
    setConverting(false);
    if (!res.ok) { setError(api.errorText(res)); return; }
    setLink("");
    onSaved(res.data.nasheed);
  };

  const remove = async () => {
    if (busy || !window.confirm("حذف التسجيل الصوتي لهذه الأنشودة؟")) return;
    setBusy(true);
    setError("");
    const res = await api.removeAudio(id, updatedAt);
    setBusy(false);
    if (!res.ok) { setError(api.errorText(res)); return; }
    onSaved(res.data.nasheed);
  };

  return (
    <section className="audio-field" aria-labelledby="audio-title">
      <h2 id="audio-title">التسجيل الصوتي</h2>
      {audio ? (
        <>
          <p className="muted">{megabytes(audio.size)}</p>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio controls preload="none" src={api.audioUrl(id, audio.updatedAt)} />
        </>
      ) : <p className="muted">لا يوجد تسجيل</p>}
      {converting && <p role="status">جارٍ التحويل… قد يستغرق دقيقة</p>}
      {busy && progress > 0 && <p role="status">جارٍ الرفع… {Math.round(progress * 100)}%</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row">
        <label className={`button${busy ? " disabled" : ""}`}>
          {audio ? "استبدال التسجيل" : "إضافة تسجيل (MP3)"}
          <input type="file" accept="audio/mpeg,.mp3" hidden disabled={busy} onChange={choose} />
        </label>
        {audio && <button type="button" className="danger" disabled={busy} onClick={remove}>حذف التسجيل</button>}
      </div>
      <div className="row youtube-link">
        <input type="url" dir="ltr" inputMode="url" placeholder="https://youtu.be/…" aria-label="رابط YouTube"
          value={link} disabled={busy} onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); convert(); } }} />
        <button type="button" disabled={busy || !link.trim()} onClick={convert}>تحويل من YouTube</button>
      </div>
    </section>
  );
}
