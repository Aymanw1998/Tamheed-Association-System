import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { Link } from "../router.jsx";
import { can, useSession } from "../session.jsx";
import { byTitle, search, searchIndex } from "../arabic";
import { readLibrary, saveLibrary } from "../offline/libraryCache";
import { downloadedIds } from "../offline/store";
import { saveBrowse } from "../browse";

// Every nasheed, A–Z, with a search over the title and every line (owner,
// 2026-11-27). Anyone may read and open «قوائم المناسبات» (2026-12-06); the
// manager also sees «إضافة أنشودة».
export default function Library() {
  const { user } = useSession();
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  // Without internet (owner, 2026-12-03): the last list seen, and which
  // nasheeds are downloaded on this device.
  const [offline, setOffline] = useState(null);

  const load = useCallback(async () => {
    setError("");
    const res = await api.listPublic();
    if (!res.ok) {
      const kept = res.status === 0 ? readLibrary() : null;
      if (!kept) { setError(api.errorText(res)); return; }
      setOffline(await downloadedIds());
      setList([...kept].sort(byTitle));
      return;
    }
    const nasheeds = res.data.nasheeds || [];
    saveLibrary(nasheeds);
    setOffline(null);
    setList([...nasheeds].sort(byTitle));
  }, []);
  useEffect(() => { load(); }, [load]);

  const index = useMemo(() => searchIndex(list), [list]);
  const shown = useMemo(() => search(index, query), [index, query]);
  // What is shown is what the reading page moves through (owner, 2026-12-04).
  useEffect(() => { if (list) saveBrowse(shown.map((n) => n._id)); }, [list, shown]);

  return (
    <section className="page">
      <div className="page-head">
        <h1>الأناشيد</h1>
        <div className="row">
          {can(user, "nasheeds.create") && <Link to="/new" className="button primary">إضافة أنشودة</Link>}
          {can(user, "nasheeds.create") && <Link to="/import" className="button">استيراد من ملف</Link>}
          {/* For everyone (owner, 2026-12-06). */}
          <Link to="/occasions" className="button">قوائم المناسبات</Link>
          {can(user, "nasheeds.delete") && <Link to="/trash" className="button">سلة المحذوفات</Link>}
        </div>
      </div>
      <div className="toolbar">
        <input type="search" aria-label="بحث في العناوين والأبيات" placeholder="ابحث بعنوان أو بكلمة من الأبيات" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {/* The whole library, also while searching (owner, 2026-12-04). */}
      {!error && list !== null && <p className="library-total muted">مجموع الأناشيد: {list.length}</p>}
      {error && (
        <div role="alert" className="card">
          <p className="error">{error}</p>
          <button type="button" onClick={load}>إعادة المحاولة</button>
        </div>
      )}
      {offline && (
        <div className="card offline-note">
          <p>لا يوجد اتصال بالإنترنت. هذه الأناشيد كما رآها الجهاز آخر مرة.</p>
          <button type="button" onClick={load}>إعادة المحاولة</button>
        </div>
      )}
      {!error && list === null && <p className="center muted">جارٍ التحميل…</p>}
      {!error && list?.length === 0 && <p className="center muted">لا توجد أناشيد بعد</p>}
      {!error && list?.length > 0 && shown.length === 0 && <p className="center muted">لا توجد نتائج</p>}
      {shown.length > 0 && (
        <ul className="list library-list">
          {shown.map((n) => (
            <li key={n._id} className={offline && !offline.has(n._id) ? "not-downloaded" : undefined}>
              <Link to={`/n/${n._id}`} className="row-link"><strong>{n.title}</strong></Link>
              {offline && !offline.has(n._id) && <span className="muted">غير منزّلة</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
