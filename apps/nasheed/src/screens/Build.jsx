import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { Link } from "../router.jsx";
import { toast } from "../ui/toast.jsx";
import { byTitle, search, searchIndex } from "../arabic";
import { buildNasheedPdf, sharePdf, printPdf, pdfFileName, HEADING_MAX } from "../pdf";
import { readFont } from "../ui/fonts";
import { CloseIcon, GripIcon } from "../ui/icons.jsx";
import { placeAt, useDragOrder } from "../ui/useDragOrder";

// Build a list for a performance or a rehearsal (owner, 2026-11-27): pick
// nasheeds from the library, put them in order, type a heading if wanted, and
// get the PDF to send or print. The list lives only on this screen: it is not
// saved anywhere and is gone when the screen is left.
let nextKey = 1;

export default function Build() {
  const [library, setLibrary] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState([]);
  const [heading, setHeading] = useState("");
  const [busy, setBusy] = useState(false);
  // The PDF made for the list as it is now; any change to the list or the
  // heading drops it, so what is shared is always what is on screen.
  const [ready, setReady] = useState(null);
  // Counts the changes: a PDF finished after a change is for an older list
  // and is dropped (Codex, 2026-11-28).
  const revision = useRef(0);
  const changed = () => { revision.current += 1; setReady(null); };

  useEffect(() => {
    let alive = true;
    api.listPublic().then((res) => {
      if (!alive) return;
      if (!res.ok) setError(api.errorText(res));
      else setLibrary([...(res.data.nasheeds || [])].sort(byTitle));
    });
    return () => { alive = false; };
  }, []);

  const index = useMemo(() => searchIndex(library), [library]);
  const shown = useMemo(() => search(index, query), [index, query]);

  // A copy of the nasheed as loaded: the PDF prints it even if it is deleted meanwhile.
  const add = (n) => { changed(); setPicked((list) => [...list, { key: nextKey++, title: n.title, lines: n.lines }]); };
  // The order is changed by dragging a row by its handle (owner, 2026-12-05).
  const pickedList = useRef(null);
  const { dragKey, handleProps } = useDragOrder(pickedList, (key, target) => {
    changed();
    setPicked((list) => placeAt(list, list.findIndex((item) => item.key === key), target));
  });
  const remove = (key) => { changed(); setPicked((list) => list.filter((item) => item.key !== key)); };

  // Makes the file only (Codex, 2026-11-28): a phone opens the share sheet
  // only right after a tap, and a long PDF takes longer to draw than that.
  const make = async () => {
    if (!picked.length || busy) return;
    setBusy(true);
    setReady(null);
    const made = revision.current;
    try {
      const blob = await buildNasheedPdf({ heading, nasheeds: picked.map(({ title, lines }) => ({ title, lines })), font: readFont().family });
      if (revision.current === made) setReady({ blob, name: pdfFileName(heading) });
    } catch {
      toast.error("تعذّر إنشاء ملف PDF. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  };
  // Each on its own tap, with the file already made.
  const send = async (then) => {
    if (!ready) return;
    const outcome = await then(ready.blob, ready.name);
    if (outcome === "downloaded") toast.success("نُزّل ملف PDF إلى جهازك");
  };

  return (
    <section className="page">
      <p className="back"><Link to="/">كل الأناشيد</Link></p>
      <h1>بناء قائمة</h1>
      <p className="muted">القائمة لا تُحفظ: اختر الأناشيد ورتّبها، ثم أنشئ ملف PDF لإرساله أو طباعته.</p>
      <div className="build-grid">
        <div className="card">
          <h2>الأناشيد</h2>
          <div className="toolbar">
            <input type="search" aria-label="بحث في الأناشيد" placeholder="ابحث بعنوان أو بكلمة" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          {!error && library === null && <p className="muted">جارٍ التحميل…</p>}
          <ul className="list">
            {shown.map((n) => (
              <li key={n._id} className="row">
                <span className="grow">{n.title}</span>
                <button type="button" aria-label={`إضافة «${n.title}» إلى القائمة`} onClick={() => add(n)}>إضافة</button>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2>القائمة ({picked.length})</h2>
          <label htmlFor="heading">عنوان في أعلى الملف (اختياري)
            <input id="heading" maxLength={HEADING_MAX} placeholder="مثلًا: حفل الختام" value={heading} onChange={(e) => { changed(); setHeading(e.target.value); }} />
          </label>
          {picked.length === 0 && <p className="muted">لم تُضف أناشيد بعد.</p>}
          <ol ref={pickedList} className="picked">
            {picked.map((item, i) => (
              <li key={item.key} data-key={item.key} className={dragKey === item.key ? "dragging" : undefined}>
                <button type="button" className="drag-handle" aria-label={`اسحب لنقل «${item.title}»`} title="اسحب لتغيير الترتيب" {...handleProps(item.key, i)}><GripIcon /></button>
                <span className="grow">{item.title}</span>
                <button type="button" aria-label={`إزالة «${item.title}» من القائمة`} onClick={() => remove(item.key)}><CloseIcon size={20} /></button>
              </li>
            ))}
          </ol>
          <div className="row">
            <button type="button" className={ready ? "" : "primary"} disabled={!picked.length || busy} onClick={make}>{busy ? "جارٍ الإنشاء…" : "إنشاء PDF"}</button>
          </div>
          {ready && (
            <div className="row pdf-ready" aria-live="polite">
              <span className="grow ok">الملف جاهز</span>
              <button type="button" className="primary" onClick={() => send(sharePdf)}>مشاركة</button>
              <button type="button" onClick={() => send(printPdf)}>طباعة</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
