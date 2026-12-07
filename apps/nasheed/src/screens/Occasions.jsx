import { useCallback, useEffect, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { useSession } from "../session.jsx";
import { toast } from "../ui/toast.jsx";
import { buildNasheedPdf, sharePdf, printPdf, pdfFileName, formatDate } from "../pdf";
import { readFont } from "../ui/fonts";
import { saveBrowse } from "../browse";

// «قوائم المناسبات» (owner, 2026-12-06): every saved occasion list, for
// everyone, the latest occasion first. Staff also start a new one.
export function Occasions() {
  const { user } = useSession();
  const [list, setList] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    const res = await api.listOccasions();
    if (!res.ok) { setError(api.errorText(res)); return; }
    setList(res.data.occasions || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <section className="page">
      <p className="back"><Link to="/">كل الأناشيد</Link></p>
      <div className="page-head">
        <h1>قوائم المناسبات</h1>
        {user && <Link to="/occasions/new" className="button primary">قائمة جديدة</Link>}
      </div>
      {error && (
        <div role="alert" className="card">
          <p className="error">{error}</p>
          <button type="button" onClick={load}>إعادة المحاولة</button>
        </div>
      )}
      {!error && list === null && <p className="muted">جارٍ التحميل…</p>}
      {list?.length === 0 && <p className="muted">لا توجد قوائم بعد.</p>}
      <ul className="list">
        {(list || []).map((o) => (
          <li key={o._id} className="row">
            <Link to={`/occasions/${o._id}`} className="grow">{o.name}</Link>
            <span className="muted">{formatDate(o.date)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// One occasion list: its nasheeds (each opens to read, and «السابقة» /
// «التالية» move through this list), and its PDF for anyone. A nasheed
// deleted since is left out. Staff also edit and delete the list.
export function Occasion({ id }) {
  const { user } = useSession();
  const [occasion, setOccasion] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null);

  useEffect(() => {
    let alive = true;
    api.getOccasion(id).then((res) => {
      if (!alive) return;
      if (!res.ok) { setError(api.errorText(res)); return; }
      setOccasion(res.data.occasion);
    });
    return () => { alive = false; };
  }, [id]);

  const live = (occasion?.items || []).filter((item) => !item.deleted);
  useEffect(() => { if (occasion) saveBrowse(live.map((n) => n._id)); }, [occasion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Makes the file only (Codex, 2026-11-28): a phone opens the share sheet
  // only right after a tap, and a long PDF takes longer to draw than that.
  const make = async () => {
    if (!live.length || busy) return;
    setBusy(true);
    setReady(null);
    try {
      const blob = await buildNasheedPdf({
        occasion: { name: occasion.name, date: occasion.date },
        nasheeds: live.map(({ title, lines }) => ({ title, lines })),
        font: readFont().family,
      });
      setReady({ blob, name: pdfFileName(occasion.name) });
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

  // For good (owner's call in the spec): the bin is for nasheeds.
  const remove = async () => {
    if (!window.confirm(`حذف القائمة «${occasion.name}»؟ لا يمكن التراجع. الأناشيد نفسها لا تُحذف.`)) return;
    const res = await api.deleteOccasion(id, occasion.updatedAt);
    if (!res.ok) { toast.error(api.errorText(res)); return; }
    toast.success("حُذفت القائمة");
    navigate("/occasions");
  };

  return (
    <section className="page">
      <p className="back"><Link to="/occasions">قوائم المناسبات</Link></p>
      {error && <p role="alert" className="error">{error}</p>}
      {!error && !occasion && <p className="muted">جارٍ التحميل…</p>}
      {occasion && (
        <>
          <div className="page-head">
            <h1>{occasion.name}</h1>
            {user && (
              <div className="row">
                <Link to={`/occasions/${id}/edit`} className="button">تعديل</Link>
                <button type="button" onClick={remove}>حذف</button>
              </div>
            )}
          </div>
          <p className="muted">{formatDate(occasion.date)}</p>
          {live.length === 0 && <p className="muted">لا أناشيد في هذه القائمة.</p>}
          <ul className="list">
            {live.map((n, i) => (
              <li key={`${n._id}-${i}`} className="row"><Link to={`/n/${n._id}`} className="grow">{n.title}</Link></li>
            ))}
          </ul>
          <div className="row">
            <button type="button" className={ready ? "" : "primary"} disabled={!live.length || busy} onClick={make}>{busy ? "جارٍ الإنشاء…" : "إنشاء PDF"}</button>
          </div>
          {ready && (
            <div className="row pdf-ready" aria-live="polite">
              <span className="grow ok">الملف جاهز</span>
              <button type="button" className="primary" onClick={() => send(sharePdf)}>مشاركة</button>
              <button type="button" onClick={() => send(printPdf)}>طباعة</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
