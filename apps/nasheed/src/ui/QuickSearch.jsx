import { useMemo, useRef, useState } from "react";
import * as api from "../api";
import { Link } from "../router.jsx";
import { byTitle, matchLine, search, searchIndex } from "../arabic";
import { readLibrary, saveLibrary } from "../offline/libraryCache";
import { saveBrowse } from "../browse";
import { CloseIcon, SearchIcon } from "./icons.jsx";

const MAX_RESULTS = 30;

// The search on every page (owner, 2026-12-04): a field always open under the
// header on every page but the library, which has its own. It searches the
// library kept on the device at once, and the server's copy from the first
// time the field is used; a result opens the nasheed, and «التالية» then
// moves through these results. It never takes the focus by itself, so a
// phone's keyboard does not pop up on every page.
export default function QuickSearch() {
  const [list, setList] = useState(() => [...(readLibrary() || [])].sort(byTitle));
  const [query, setQuery] = useState("");
  const fetched = useRef(false);

  const refresh = () => {
    if (fetched.current) return;
    fetched.current = true;
    api.listPublic().then((res) => {
      if (!res.ok) { fetched.current = false; return; }
      const nasheeds = res.data.nasheeds || [];
      saveLibrary(nasheeds);
      setList([...nasheeds].sort(byTitle));
    });
  };

  const index = useMemo(() => searchIndex(list), [list]);
  const found = useMemo(() => (query.trim() ? search(index, query) : []), [index, query]);
  const open = () => { saveBrowse(found.map((n) => n._id)); setQuery(""); };

  return (
    <div className="quick-search" role="search">
      <div className="quick-field">
        <SearchIcon size={20} />
        <input
          type="search" aria-label="بحث في الأناشيد" placeholder="ابحث عن أنشودة بعنوان أو بكلمة"
          value={query} onFocus={refresh} onChange={(e) => { refresh(); setQuery(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
        />
        {query && <button type="button" className="quick-clear" aria-label="مسح البحث" onClick={() => setQuery("")}><CloseIcon size={18} /></button>}
      </div>
      {query.trim() && found.length === 0 && <p className="muted center quick-none">لا توجد نتائج</p>}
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
