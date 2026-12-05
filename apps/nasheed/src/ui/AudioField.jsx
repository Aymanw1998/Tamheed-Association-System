import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { checkCut, clock } from "./audioTime";
import { LinkIcon, ScissorsIcon, UploadIcon } from "./icons.jsx";

// «التسجيل الصوتي» on the edit screen (owner, 2026-12-03): one recording per
// nasheed, for whoever may edit it. Each change is saved at once, over the
// nasheed's version; the new version goes back to the screen (onSaved), so
// its next «حفظ» is not refused as stale.
// Since 2026-12-05 (owner): any audio or video file, or a link from one of
// several sites, turned into MP3 on the server, of any size, optionally cut.
// A chosen file is seen and heard here first (from the device, nothing sent),
// and the cut can be taken from where it is playing.
export const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} ميغابايت`;
const SITES = ["YouTube", "فيسبوك", "إنستغرام", "تيك توك", "SoundCloud", "X", "Vimeo"];
const NO_CUT = { from: "", to: "" };

// «من» / «إلى» with the length of the part; with a player, the buttons take
// the time from where it is playing.
function Cut({ cut, onChange, media, disabled }) {
  const check = checkCut(cut);
  const here = (field) => onChange({ ...cut, [field]: clock(media.current?.currentTime) });
  const field = (name, label, placeholder) => (
    <div className="cut-field">
      <input
        type="text" dir="ltr" inputMode="numeric" autoComplete="off" aria-label={label} placeholder={placeholder}
        value={cut[name]} disabled={disabled} onChange={(e) => onChange({ ...cut, [name]: e.target.value })}
      />
      {media && (
        <button type="button" disabled={disabled} onClick={() => here(name)}>
          {name === "from" ? "البداية من هنا" : "النهاية هنا"}
        </button>
      )}
    </div>
  );
  return (
    <fieldset className="audio-cut">
      <legend><ScissorsIcon size={18} /> قص مقطع (اختياري)</legend>
      <div className="cut-fields">
        {field("from", "بداية المقطع", "من 0:00")}
        {field("to", "نهاية المقطع", "إلى النهاية")}
      </div>
      {check.error
        ? <p className="error cut-note">{check.error}</p>
        : check.length !== null && <p className="muted cut-note">المدة {clock(check.length)}</p>}
    </fieldset>
  );
}

export default function AudioField({ id, audio, updatedAt, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);
  const [fileCut, setFileCut] = useState(NO_CUT);
  const [link, setLink] = useState("");
  const [linkCut, setLinkCut] = useState(NO_CUT);
  const media = useRef(null);

  // The chosen file plays from the device; its address is let go after.
  useEffect(() => () => { if (picked?.url) URL.revokeObjectURL?.(picked.url); }, [picked]);

  const choose = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    setError("");
    setFileCut(NO_CUT);
    setPicked({ file, url: URL.createObjectURL?.(file) || "", video: String(file.type).startsWith("video/") });
  };

  const run = async (work, waiting) => {
    setBusy(true);
    setError("");
    setStatus(waiting);
    const res = await work();
    setBusy(false);
    setStatus("");
    if (!res.ok) { setError(api.errorText(res)); return false; }
    onSaved(res.data.nasheed);
    return true;
  };

  const upload = async () => {
    if (busy || !picked || checkCut(fileCut).error) return;
    const onProgress = (part) => {
      setStatus(part >= 1 ? "جارٍ التحويل… قد يستغرق بضع دقائق" : `جارٍ الرفع… ${Math.round(part * 100)}%`);
    };
    const done = await run(() => api.uploadAudio(id, picked.file, updatedAt, onProgress, fileCut), "جارٍ الرفع… 0%");
    if (done) { setPicked(null); setFileCut(NO_CUT); }
  };

  const convert = async () => {
    if (busy || !link.trim() || checkCut(linkCut).error) return;
    const done = await run(() => api.audioFromLink(id, link.trim(), updatedAt, linkCut), "جارٍ التنزيل والتحويل… قد يستغرق بضع دقائق");
    if (done) { setLink(""); setLinkCut(NO_CUT); }
  };

  const remove = async () => {
    if (busy || !window.confirm("حذف التسجيل الصوتي لهذه الأنشودة؟")) return;
    await run(() => api.removeAudio(id, updatedAt), "");
  };

  const Player = picked?.video ? "video" : "audio";
  return (
    <section className="audio-field" aria-labelledby="audio-title">
      <div className="audio-head">
        <h2 id="audio-title">التسجيل الصوتي</h2>
        <span className="badge">{audio ? megabytes(audio.size) : "لا يوجد تسجيل"}</span>
      </div>
      {audio && (
        <div className="audio-current">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio controls preload="none" src={api.audioUrl(id, audio.updatedAt)} />
          <button type="button" className="danger" disabled={busy} onClick={remove}>حذف التسجيل</button>
        </div>
      )}
      {status && <p role="status" className="audio-status">{status}</p>}
      {error && <p role="alert" className="error">{error}</p>}

      <div className="audio-source audio-from-file">
        <p className="audio-label"><UploadIcon size={18} /> {audio ? "استبدال من ملف" : "من ملف"}</p>
        {!picked ? (
          <label className={`audio-pick${busy ? " disabled" : ""}`}>
            <UploadIcon size={26} />
            <strong>رفع ملف صوت أو فيديو</strong>
            <small className="muted">MP3، فيديو من الهاتف، رسالة صوتية من واتساب…</small>
            <input type="file" accept="audio/*,video/*" hidden disabled={busy} onChange={choose} />
          </label>
        ) : (
          <>
            <div className="audio-picked">
              <div className="audio-picked-name">
                <strong>{picked.file.name}</strong>
                <small className="muted">{megabytes(picked.file.size)}</small>
              </div>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <Player ref={media} controls playsInline preload="metadata" src={picked.url} />
            </div>
            <Cut cut={fileCut} onChange={setFileCut} media={media} disabled={busy} />
            <div className="audio-actions">
              <button type="button" className="primary" disabled={busy || Boolean(checkCut(fileCut).error)} onClick={upload}>تحويل وحفظ</button>
              <button type="button" disabled={busy} onClick={() => { setPicked(null); setFileCut(NO_CUT); }}>إلغاء</button>
            </div>
          </>
        )}
      </div>

      <div className="audio-source audio-from-link">
        <p className="audio-label"><LinkIcon size={18} /> من رابط</p>
        <input
          type="url" dir="ltr" inputMode="url" placeholder="https://…" aria-label="رابط فيديو"
          value={link} disabled={busy} onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); convert(); } }}
        />
        <ul className="audio-sites" aria-label="المواقع">
          {SITES.map((site) => <li key={site}>{site}</li>)}
        </ul>
        <Cut cut={linkCut} onChange={setLinkCut} disabled={busy} />
        <div className="audio-actions">
          <button type="button" className="primary" disabled={busy || !link.trim() || Boolean(checkCut(linkCut).error)} onClick={convert}>تحويل إلى MP3</button>
        </div>
      </div>
    </section>
  );
}
