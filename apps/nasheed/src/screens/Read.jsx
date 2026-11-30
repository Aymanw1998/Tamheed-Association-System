import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { can, useSession } from "../session.jsx";
import NasheedLines from "../ui/NasheedLines.jsx";
import { confirmDelete, deleteWithUndo } from "../ui/deleteNasheed";
import { toast } from "../ui/toast.jsx";
import { buildNasheedPdf, sharePdf, printPdf, pdfFileName } from "../pdf";

// One nasheed for reading on a phone (owner, 2026-11-27), laid out like the
// PDF. The manager also gets «تعديل» and «حذف». Anyone signed in (who may
// build a list) also makes a PDF of this nasheed alone (owner, 2026-11-30):
// «إنشاء PDF» makes it, then «مشاركة» and «طباعة» act on their own tap.
export default function Read({ id }) {
  const { user } = useSession();
  const [nasheed, setNasheed] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null);
  // The nasheed the PDF is being made for: a PDF finished after moving to
  // another nasheed is dropped.
  const current = useRef(id);
  current.current = id;

  useEffect(() => {
    let alive = true;
    setNasheed(null);
    setError("");
    setReady(null);
    api.getPublic(id).then((res) => {
      if (!alive) return;
      if (!res.ok) setError(api.errorText(res, { NOT_FOUND: "النشيد غير موجود" }));
      else setNasheed(res.data.nasheed);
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
      const blob = await buildNasheedPdf({ heading: "", nasheeds: [{ title: nasheed.title, lines: nasheed.lines }] });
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
      <h1 className="read-title">{nasheed.title}</h1>
      <NasheedLines lines={nasheed.lines} size={19} />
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
