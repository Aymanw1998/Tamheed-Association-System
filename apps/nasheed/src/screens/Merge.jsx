import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { byTitle, search, searchIndex } from "../arabic";
import { readLibrary } from "../offline/libraryCache";
import { CloseIcon, GripIcon, SearchIcon } from "../ui/icons.jsx";
import { placeAt, useDragOrder } from "../ui/useDragOrder";

// Merging nasheeds (owner, 2026-12-05): nasheeds entered apart that are
// really one. Opened from a nasheed's edit screen, which comes first; each
// one added goes to the end, a row is dragged by its handle to change the
// order, ✕ takes one out.
// A new title, then «دمج»: one new nasheed with all their lines in this
// order and no recording; the old ones go to «سلة المحذوفات», each with its
// recording, so any can be restored. Needs nasheeds.edit and nasheeds.delete.
const MAX_RESULTS = 20;
const lineText = (line) => {
  if (line.kind === "verse") return [line.sadr, line.ajuz].filter(Boolean).join(" … ");
  if (line.kind === "break") return "—";
  return line.text || "";
};

export default function Merge() {
  const [library, setLibrary] = useState(() => [...(readLibrary() || [])].sort(byTitle));
  const [picked, setPicked] = useState([]);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const first = new URLSearchParams(window.location.search).get("first");
    api.listPublic().then((res) => {
      if (!alive) return;
      if (!res.ok) { setError(api.errorText(res)); return; }
      const list = [...(res.data.nasheeds || [])].sort(byTitle);
      setLibrary(list);
      const start = list.find((n) => n._id === first);
      if (start) setPicked((now) => (now.length ? now : [start]));
    });
    return () => { alive = false; };
  }, []);

  const index = useMemo(() => searchIndex(library), [library]);
  const offered = useMemo(() => {
    if (!query.trim()) return [];
    const taken = new Set(picked.map((n) => n._id));
    return search(index, query).filter((n) => !taken.has(n._id)).slice(0, MAX_RESULTS);
  }, [index, query, picked]);

  const add = (n) => { setPicked((list) => [...list, n]); setQuery(""); setError(""); };
  const pickedList = useRef(null);
  const { dragKey, handleProps } = useDragOrder(pickedList, (key, target) => {
    if (busy) return;
    setPicked((list) => placeAt(list, list.findIndex((n) => n._id === key), target));
  });
  const takeOut = (id) => setPicked((list) => list.filter((n) => n._id !== id));

  const ready = picked.length >= 2 && title.trim() && !busy;
  const merge = async () => {
    if (!ready) return;
    if (!window.confirm(`دمج ${picked.length} أناشيد في «${title.trim()}»؟ الأناشيد القديمة تنتقل إلى سلة المحذوفات ويمكن استعادتها.`)) return;
    setBusy(true);
    setError("");
    const res = await api.mergeNasheeds({ title: title.trim(), items: picked.map((n) => ({ _id: n._id, updatedAt: n.updatedAt })) });
    setBusy(false);
    if (!res.ok) { setError(api.errorText(res)); return; }
    navigate(`/n/${res.data.nasheed._id}`);
  };

  const first = picked[0]?._id;
  return (
    <section className="page merge">
      <p className="back"><Link to={first ? `/n/${first}/edit` : "/"}>{first ? "العودة إلى التعديل" : "كل الأناشيد"}</Link></p>
      <h1>دمج أناشيد</h1>
      <p className="muted">اختر الأناشيد التي هي أنشودة واحدة، بالترتيب. تُنشأ أنشودة جديدة بكل أبياتها، والقديمة تنتقل إلى سلة المحذوفات.</p>

      <h2>الأناشيد المختارة ({picked.length})</h2>
      {picked.length === 0 && <p className="muted">لم تُختر أناشيد بعد.</p>}
      <ol ref={pickedList} className="merge-picked">
        {picked.map((n, i) => (
          <li key={n._id} data-key={n._id} className={dragKey === n._id ? "dragging" : undefined}>
            <button type="button" className="drag-handle" aria-label={`اسحب لنقل «${n.title}»`} title="اسحب لتغيير الترتيب" disabled={busy} {...handleProps(n._id, i)}><GripIcon /></button>
            <span className="merge-num">{i + 1}</span>
            <span className="merge-title">{n.title}</span>
            <button type="button" className="merge-out" aria-label={`إزالة «${n.title}» من الدمج`} disabled={busy} onClick={() => takeOut(n._id)}><CloseIcon size={20} /></button>
          </li>
        ))}
      </ol>
      <div className="merge-add">
        <SearchIcon size={20} />
        <input
          type="search" aria-label="إضافة أنشودة إلى الدمج" placeholder="أضف أنشودة: ابحث بعنوان أو بكلمة"
          value={query} disabled={busy} onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {query.trim() && (
        offered.length
          ? <ul className="list merge-results">{offered.map((n) => <li key={n._id}><button type="button" onClick={() => add(n)}>{n.title}</button></li>)}</ul>
          : <p className="muted">لا توجد نتائج</p>
      )}

      <label className="merge-name">
        عنوان الأنشودة الجديدة
        <input type="text" aria-label="عنوان الأنشودة الجديدة" value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
      </label>

      {picked.length > 0 && (
        <div className="merge-preview" aria-label="معاينة">
          <h2>المعاينة</h2>
          {picked.map((n, i) => (
            <div key={n._id} className="merge-part">
              <p className="merge-part-name">{i + 1}. {n.title}</p>
              {(n.lines || []).map((line, j) => <p key={j} className="merge-line">{lineText(line)}</p>)}
            </div>
          ))}
        </div>
      )}

      {error && <p role="alert" className="error">{error}</p>}
      <button type="button" className="primary merge-go" disabled={!ready} onClick={merge}>{busy ? "جارٍ الدمج…" : "دمج"}</button>
    </section>
  );
}
