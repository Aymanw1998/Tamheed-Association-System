import { useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { Link } from "../router.jsx";
import { byTitle, matchLine, search, searchIndex } from "../arabic";
import { readLibrary, saveLibrary } from "../offline/libraryCache";
import { saveBrowse } from "../browse";

const MAX_RESULTS = 30;

// The quick search from the header (owner, 2026-12-04): opened by 🔍 on every
// page but the library, which has its own field. It searches the library kept
// on the device at once and the server's copy once it arrives; a result
// opens the nasheed, and «التالية» then moves through these results.
export default function QuickSearch({ onClose }) {
  const [list, setList] = useState(() => [...(readLibrary() || [])].sort(byTitle));
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    api.listPublic().then((res) => {
      if (!alive || !res.ok) return;
      const nasheeds = res.data.nasheeds || [];
      saveLibrary(nasheeds);
      setList([...nasheeds].sort(byTitle));
    });
    return () => { alive = false; };
  }, []);

  const index = useMemo(() => searchIndex(list), [list]);
  const found = useMemo(() => (query.trim() ? search(index, query) : []), [index, query]);
  const open = () => { saveBrowse(found.map((n) => n._id)); onClose(); };

  return (
    <div className="quick-search" role="search">
      <div className="row">
        <input
          type="search" className="grow" autoFocus aria-label="بحث سريع في الأناشيد" placeholder="ابحث بعنوان أو بكلمة"
          value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
        />
        <button type="button" aria-label="إغلاق البحث" onClick={onClose}>✕</button>
      </div>
      {query.trim() && found.length === 0 && <p className="muted center">لا توجد نتائج</p>}
      {found.length > 0 && (
        <ul className="list quick-results">
          {found.slice(0, MAX_RESULTS).map((n) => {
            const line = matchLine(n, query);
            return (
              <li key={n._id}>
                <Link to={`/n/${n._id}`} className="row-link" onClick={open}>
                  <strong>{n.title}</strong>
                  {line && <small className="muted quick-line">{line}</small>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
