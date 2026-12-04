import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { can, useSession } from "../session.jsx";
import NasheedLines from "../ui/NasheedLines.jsx";
import { confirmDelete, deleteWithUndo } from "../ui/deleteNasheed";
import { toast } from "../ui/toast.jsx";
import { buildNasheedPdf, sharePdf, printPdf, pdfFileName } from "../pdf";
import { FONTS, readFont, saveFont } from "../ui/fonts";
import { usePlayer } from "../player/PlayerProvider.jsx";
import AddToList from "../ui/AddToList.jsx";
import { offlineNasheed } from "../offline/store";

// One nasheed for reading on a phone (owner, 2026-11-27), laid out like the
// PDF. The manager also gets «تعديل» and «حذف». Anyone signed in (who may
// build a list) also makes a PDF of this nasheed alone (owner, 2026-11-30):
// «إنشاء PDF» makes it, then «مشاركة» and «طباعة» act on their own tap.
export default function Read({ id }) {
  const { user } = useSession();
  const player = usePlayer();
  const [nasheed, setNasheed] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null);
  // «الخط» (owner, 2026-12-01): the reader picks the font; kept on this device.
  const [font, setFont] = useState(readFont);
  const pick = (f) => { saveFont(f.id); setFont(f); setReady(null); };
  // The nasheed the PDF is being made for: a PDF finished after moving to
  // another nasheed is dropped.
  const current = useRef(id);
  current.current = id;

  useEffect(() => {
    let alive = true;
    setNasheed(null);
    setError("");
    setReady(null);
    api.getPublic(id).then(async (res) => {
      if (!alive) return;
      if (res.ok) { setNasheed(res.data.nasheed); return; }
      // Without internet, a nasheed downloaded to this device (owner, 2026-12-03).
      const kept = res.status === 0 ? await offlineNasheed(id) : null;
      if (!alive) return;
      if (kept) setNasheed(kept);
      else setError(api.errorText(res, { NOT_FOUND: "الأنشودة غير موجودة" }));
    });
    return () => { alive = false; };
  }, [id]);

  const remove = async () => {
    if (!(await confirmDelete(nasheed.title))) return;
    if (await deleteWithUndo(nasheed)) navigate("/");
  };

  const make = async () => {
    if (!nasheed || busy) return;
    setBusy(true);
    setReady(null);
    const made = id;
    try {
      const blob = await buildNasheedPdf({ heading: "", nasheeds: [{ title: nasheed.title, lines: nasheed.lines }], font: font.family });
      if (current.current === made) setReady({ blob, name: pdfFileName(nasheed.title) });
    } catch {
      toast.error("تعذّر إنشاء ملف PDF. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  };
  const send = async (then) => {
    if (!ready) return;
    const outcome = await then(ready.blob, ready.name);
    if (outcome === "downloaded") toast.success("نُزّل ملف PDF إلى جهازك");
  };

  if (error) {
    return (
      <section className="page">
        <p role="alert" className="error">{error}</p>
        <Link to="/">كل الأناشيد</Link>
      </section>
    );
  }
  if (!nasheed) return <p className="center muted">جارٍ التحميل…</p>;

  return (
    <article className="page read">
      <p className="back"><Link to="/">كل الأناشيد</Link></p>
      <div className="row font-pick" role="group" aria-label="الخط">
        <span className="muted">الخط:</span>
        {FONTS.map((f) => (
          <button key={f.id} type="button" aria-pressed={f.id === font.id} className={f.id === font.id ? "primary" : ""} style={{ fontFamily: f.family }} onClick={() => pick(f)}>{f.name}</button>
        ))}
      </div>
      <h1 className="read-title" style={{ fontFamily: font.family }}>{nasheed.title}</h1>
      {nasheed.audio && (
        <div className="row listen">
          <button type="button" className="primary" onClick={() => player.playOne(nasheed)}>استماع</button>
          <AddToList nasheed={nasheed} />
        </div>
      )}
      <NasheedLines lines={nasheed.lines} size={25} font={font.family} />
      {user && (
        <div className="row actions">
          {can(user, "nasheeds.edit") && <Link to={`/n/${nasheed._id}/edit`} className="button">تعديل</Link>}
          {can(user, "nasheeds.delete") && <button type="button" className="danger" onClick={remove}>حذف</button>}
          <button type="button" className={ready ? "" : "primary"} disabled={busy} onClick={make}>{busy ? "جارٍ الإنشاء…" : "إنشاء PDF"}</button>
        </div>
      )}
      {user && ready && (
        <div className="row pdf-ready" aria-live="polite">
          <span className="grow ok">الملف جاهز</span>
          <button type="button" className="primary" onClick={() => send(sharePdf)}>مشاركة</button>
          <button type="button" onClick={() => send(printPdf)}>طباعة</button>
        </div>
      )}
    </article>
  );
}
