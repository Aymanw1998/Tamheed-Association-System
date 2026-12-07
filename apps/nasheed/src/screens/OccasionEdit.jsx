import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { toast } from "../ui/toast.jsx";
import { byTitle, search, searchIndex } from "../arabic";
import { CloseIcon, GripIcon } from "../ui/icons.jsx";
import { placeAt, useDragOrder } from "../ui/useDragOrder";
import useListLock from "../ui/useListLock";

// «قوائم المناسبات» (owner, 2026-12-06), grown from the one-off «بناء قائمة»
// (2026-11-27): staff pick nasheeds from the library, put them in order by
// dragging, give the occasion's name (required) and date, and save. The list
// is kept on the server and shown to every guest. Without an id: a new list.
// An existing list is edited by one tab at a time, as in the main system
// (owner, 2026-12-06): see ui/useListLock.js.
export const NAME_MAX = 120;
let nextKey = 1;

// Today on this device, as the date field wants it.
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const row = (item) => ({ key: nextKey++, _id: item._id, title: item.title, deleted: Boolean(item.deleted) });

export default function OccasionEdit({ id }) {
  const [library, setLibrary] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState([]);
  const [name, setName] = useState("");
  const [date, setDate] = useState(today);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  const lock = useListLock(id);
  // Edits not saved yet, and the version on screen: when the lock comes back
  // after the list was away, it is read again; someone else's save replaces
  // what is on screen, and the editor is told if it had changes.
  const dirty = useRef(false);
  const version = useRef(null);
  // A read that failed is tried again by a button; a save that ends after the
  // page was left opens nothing (review 2026-12-07).
  const [attempt, setAttempt] = useState(0);
  const [readFailed, setReadFailed] = useState(false);
  const here = useRef(true);
  useEffect(() => () => { here.current = false; }, []);

  useEffect(() => {
    let alive = true;
    api.listPublic().then((res) => {
      if (!alive) return;
      if (!res.ok) setError(api.errorText(res));
      else setLibrary([...(res.data.nasheeds || [])].sort(byTitle));
    });
    return () => { alive = false; };
  }, []);

  // The list is read each time its lock is taken: what is edited is always
  // the latest saved version.
  useEffect(() => {
    if (!id || !lock.held) return undefined;
    let alive = true;
    api.getOccasion(id).then((res) => {
      if (!alive) return;
      if (!res.ok) { setReadFailed(true); setError(api.errorText(res)); return; }
      setReadFailed(false);
      setError("");
      const o = res.data.occasion;
      if (version.current && version.current === o.updatedAt) return;
      if (version.current && dirty.current) toast.error("تغيّرت القائمة أثناء غيابك، فحُمّلت من جديد.");
      version.current = o.updatedAt;
      dirty.current = false;
      setName(o.name);
      setDate(o.date);
      setUpdatedAt(o.updatedAt);
      setPicked((o.items || []).map(row));
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [id, lock.held, attempt]);

  const index = useMemo(() => searchIndex(library), [library]);
  const shown = useMemo(() => search(index, query), [index, query]);

  const edit = (fn) => (...args) => { dirty.current = true; fn(...args); };
  const add = edit((n) => setPicked((list) => [...list, row(n)]));
  // The order is changed by dragging a row by its handle (owner, 2026-12-05).
  const pickedList = useRef(null);
  const { dragKey, handleProps } = useDragOrder(pickedList, (key, target) => {
    dirty.current = true;
    setPicked((list) => placeAt(list, list.findIndex((item) => item.key === key), target));
  });
  const remove = edit((key) => setPicked((list) => list.filter((item) => item.key !== key)));

  const canSave = loaded && lock.status === "held" && !busy && name.trim() && date && picked.some((item) => !item.deleted);
  const save = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    const body = { name: name.trim(), date, items: picked.map((item) => item._id) };
    const res = id ? await api.updateOccasion(id, { ...body, updatedAt }) : await api.createOccasion(body);
    if (!here.current) return;
    setBusy(false);
    if (!res.ok) { toast.error(api.errorText(res)); return; }
    toast.success("حُفظت القائمة");
    navigate(`/occasions/${res.data.occasion._id}`);
  };

  return (
    <section className="page">
      <p className="back"><Link to={id ? `/occasions/${id}` : "/occasions"}>قوائم المناسبات</Link></p>
      <h1>{id ? "تعديل قائمة" : "قائمة جديدة"}</h1>
      <p className="muted">القائمة تُحفظ ويراها كل الزوار: اختر الأناشيد ورتّبها بالسحب، ثم احفظ.</p>
      {error && <p role="alert" className="error">{error}</p>}
      {readFailed && <p><button type="button" onClick={() => setAttempt((n) => n + 1)}>إعادة المحاولة</button></p>}
      {lock.status === "failed" && (
        <div role="status" className="card">
          <p>تعذّر فتح القائمة للتعديل: {lock.message}</p>
        </div>
      )}
      {lock.status === "blocked" && (
        <div role="status" className="card">
          <p>هذه القائمة مفتوحة الآن للتعديل لدى {lock.holder?.name || "مستخدم آخر"}{lock.holder?.tz ? ` (${lock.holder.tz})` : ""}.</p>
          <p className="muted">ستُفتح لك هنا تلقائيًا عندما يغادرها.</p>
        </div>
      )}
      {id && !loaded && lock.status === "loading" && <p className="muted">جارٍ فتح القائمة للتعديل…</p>}
      {lock.status === "paused" && (
        <div role="status" className="card row">
          <p className="grow">{lock.reason === "idle"
            ? "توقّف التعديل لأن الصفحة لم تُستعمل 10 دقائق، فصار بإمكان غيرك فتح القائمة."
            : "انقطع اتصالك بالقائمة، فصار بإمكان غيرك فتحها."}</p>
          <button type="button" className="primary" onClick={lock.resume}>متابعة التعديل</button>
        </div>
      )}
      {(!id || loaded) && lock.status !== "blocked" && !(lock.status === "failed" && !loaded) && <form className="build-grid" onSubmit={save}>
        <div className="card">
          <h2>الأناشيد</h2>
          <div className="toolbar">
            <input type="search" aria-label="بحث في الأناشيد" placeholder="ابحث بعنوان أو بكلمة" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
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
          <label htmlFor="occasion-name">اسم المناسبة
            <input id="occasion-name" required maxLength={NAME_MAX} placeholder="مثلًا: حفل الختام" value={name} onChange={edit((e) => setName(e.target.value))} />
          </label>
          <label htmlFor="occasion-date">التاريخ
            <input id="occasion-date" type="date" required value={date} onChange={edit((e) => setDate(e.target.value))} />
          </label>
          <h2>القائمة ({picked.length})</h2>
          {loaded && picked.length === 0 && <p className="muted">لم تُضف أناشيد بعد.</p>}
          <ol ref={pickedList} className="picked">
            {picked.map((item, i) => (
              <li key={item.key} data-key={item.key} className={dragKey === item.key ? "dragging" : undefined}>
                <button type="button" className="drag-handle" aria-label={`اسحب لنقل «${item.title || "محذوفة"}»`} title="اسحب لتغيير الترتيب" {...handleProps(item.key, i)}><GripIcon /></button>
                {item.deleted
                  ? <span className="grow muted">محذوفة</span>
                  : <span className="grow">{item.title}</span>}
                <button type="button" aria-label={`إزالة «${item.title || "محذوفة"}» من القائمة`} onClick={() => remove(item.key)}><CloseIcon size={20} /></button>
              </li>
            ))}
          </ol>
          <div className="row">
            <button type="submit" className="primary" disabled={!canSave}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button>
          </div>
        </div>
      </form>}
    </section>
  );
}
