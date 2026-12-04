import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { Link } from "../router.jsx";
import { toast } from "../ui/toast.jsx";
import { search, searchIndex } from "../arabic";

// «سلة المحذوفات» of the nasheed site (owner, 2026-11-30): the deleted
// nasheeds, kept 30 days (no longer in the main system's bin). «استعادة» for
// nasheeds.delete; «حذف نهائي» asks first and shows only where the server says
// this user may (nasheeds.purge).
const day = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

export default function Trash() {
  const [state, setState] = useState({ loading: true, items: [], error: "" });
  const [busy, setBusy] = useState("");
  // The same search as everywhere (owner, 2026-12-04), over the titles.
  const [query, setQuery] = useState("");
  const index = useMemo(() => searchIndex(state.items, (item) => item.label), [state.items]);
  const shown = useMemo(() => search(index, query), [index, query]);

  const load = useCallback(async () => {
    const res = await api.listTrash();
    setState(res.ok ? { loading: false, items: res.data.items || [], error: "" } : { loading: false, items: [], error: api.errorText(res) });
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (key, work, done) => {
    setBusy(key);
    const res = await work();
    setBusy("");
    if (!res.ok) { toast.error(api.errorText(res)); return; }
    toast.success(done);
    await load();
  };
  const restore = (item) => act(`r${item.id}`, () => api.restoreFromTrash(item.id), `أُعيدت «${item.label}»`);
  const purge = (item) => {
    if (!window.confirm(`ستُحذف «${item.label}» نهائيًا، ولا يمكن التراجع. هل تريد المتابعة؟`)) return;
    act(`p${item.id}`, () => api.purgeFromTrash(item.id), `حُذفت «${item.label}» نهائيًا`);
  };

  return (
    <section className="page">
      <p className="back"><Link to="/">كل الأناشيد</Link></p>
      <h1>سلة المحذوفات</h1>
      <p className="muted">الأنشودة المحذوفة تبقى هنا 30 يومًا، ثم تُحذف نهائيًا.</p>
      {state.items.length > 0 && (
        <div className="toolbar">
          <input type="search" aria-label="بحث في سلة المحذوفات" placeholder="ابحث بعنوان" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}
      {state.loading && <p className="center muted">جارٍ التحميل…</p>}
      {state.items.length > 0 && shown.length === 0 && <p className="center muted">لا توجد نتائج</p>}
      {!state.loading && state.error && (
        <div role="alert" className="card">
          <p className="error">{state.error}</p>
          <button type="button" onClick={load}>إعادة المحاولة</button>
        </div>
      )}
      {!state.loading && !state.error && state.items.length === 0 && <p className="center muted">سلة المحذوفات فارغة</p>}
      {shown.length > 0 && (
        <ul className="list trash-list">
          {shown.map((item) => (
            <li key={item.id} className="trash-item">
              <strong>{item.label}</strong>
              <span className="muted trash-meta">
                حُذفت {day(item.deletedAt)}{item.deletedBy ? ` بواسطة ${item.deletedBy}` : ""} · تُحذف نهائيًا في {day(item.expiresAt)}
              </span>
              <span className="row trash-actions">
                <button type="button" disabled={Boolean(busy)} onClick={() => restore(item)}>{busy === `r${item.id}` ? "…" : "استعادة"}</button>
                {item.canPurge && <button type="button" className="danger" disabled={Boolean(busy)} onClick={() => purge(item)}>{busy === `p${item.id}` ? "…" : "حذف نهائي"}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
