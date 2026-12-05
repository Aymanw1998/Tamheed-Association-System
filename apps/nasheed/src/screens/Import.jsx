import { useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { Link } from "../router.jsx";
import { normalizeArabic } from "../arabic";
import { readLibrary } from "../offline/libraryCache";

// Creating nasheeds from a Word or PDF file (owner, 2026-12-05). The file is
// read on the device; every nasheed found is shown first, its title and
// lines can be fixed, and only the ticked ones are created, one by one,
// through the usual «add a nasheed» (nasheeds.create). A title already in the
// library comes unticked and marked; one without a title must get one; words
// a PDF may have spoiled are named to be checked.
const LIMITS = { title: 120, text: 200, lines: 300 };
const sameTitle = (a) => normalizeArabic(String(a || "")).replace(/\s+/g, " ").trim();

function problemOf(item) {
  const title = item.title.trim();
  if (!title) return "اكتب عنوانًا لهذه الأنشودة";
  if (title.length > LIMITS.title) return `العنوان أطول من ${LIMITS.title} حرفًا`;
  if (item.lines.length > LIMITS.lines) return `الأنشودة أطول من ${LIMITS.lines} سطرًا`;
  const n = item.lines.findIndex((l) => [l.sadr, l.ajuz, l.text].some((t) => (t || "").trim().length > LIMITS.text));
  if (n >= 0) return `السطر ${n + 1} أطول من ${LIMITS.text} حرفًا`;
  if (item.lines.some((l) => l.kind === "verse" && (!l.sadr.trim() || !l.ajuz.trim()))) return "بيت ينقصه الصدر أو العجز";
  if (!item.lines.some((l) => l.kind !== "break" && (l.text || l.sadr || "").trim())) return "لا توجد أسطر";
  return "";
}

const linesToSend = (lines) => lines.flatMap((l) => {
  if (l.kind === "verse") return [{ kind: "verse", sadr: l.sadr.trim(), ajuz: l.ajuz.trim() }];
  if (l.kind === "center") return l.text.trim() ? [{ kind: "center", text: l.text.trim() }] : [];
  return [{ kind: "break" }];
});

function Lines({ item, onLine, disabled }) {
  return (
    <ol className="line-rows import-lines">
      {item.lines.map((line, i) => (
        <li key={i} className="line-row" data-kind={line.kind}>
          <div className="line-fields">
            {line.kind === "verse" && (
              <>
                <input aria-label={`صدر البيت ${i + 1}`} value={line.sadr} disabled={disabled} onChange={(e) => onLine(i, { sadr: e.target.value })} />
                <input aria-label={`عجز البيت ${i + 1}`} value={line.ajuz} disabled={disabled} onChange={(e) => onLine(i, { ajuz: e.target.value })} />
              </>
            )}
            {line.kind === "center" && <input aria-label={`السطر ${i + 1} في الوسط`} value={line.text} disabled={disabled} onChange={(e) => onLine(i, { text: e.target.value })} />}
            {line.kind === "break" && <span aria-label={`فاصل ${i + 1}`}>***</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function Import() {
  const [library, setLibrary] = useState(() => readLibrary() || []);
  const [fileName, setFileName] = useState("");
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    let alive = true;
    api.listPublic().then((res) => { if (alive && res.ok) setLibrary(res.data.nasheeds || []); });
    return () => { alive = false; };
  }, []);
  const existing = useMemo(() => new Map(library.map((n) => [sameTitle(n.title), n])), [library]);
  const existingOf = (item) => existing.get(sameTitle(item.title)) || null;

  const pick = async (file) => {
    if (!file) return;
    setError(""); setDone(null); setItems(null); setFileName(file.name); setReading(true);
    // The readers (and pdf.js) are loaded only when a file is picked.
    const { readFile } = await import(/* webpackChunkName: "import" */ "../import/read.js");
    const res = await readFile(file);
    setReading(false);
    if (res.error) { setError(res.error); return; }
    if (!res.nasheeds.length) { setError("لم تُوجد أناشيد في الملف. يجب أن يبدأ كل نشيد بعنوان."); return; }
    setItems(res.nasheeds.map((n, key) => {
      const item = { ...n, key, open: false, status: null, message: "", id: null };
      return { ...item, picked: !problemOf(item) && !existing.get(sameTitle(n.title)) };
    }));
  };

  const change = (key, patch) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  const changeLine = (key, at, patch) => setItems((list) => list.map((it) => (
    it.key === key ? { ...it, lines: it.lines.map((l, i) => (i === at ? { ...l, ...patch } : l)) } : it
  )));
  const open = (items || []).filter((it) => it.status !== "created");
  const ready = open.filter((it) => it.picked && !problemOf(it));
  const allPicked = open.length > 0 && open.every((it) => it.picked || problemOf(it));
  const pickAll = (on) => setItems((list) => list.map((it) => (it.status === "created" ? it : { ...it, picked: on && !problemOf(it) })));

  const create = async () => {
    if (!ready.length || busy) return;
    setBusy(true);
    let made = 0;
    let refused = 0;
    for (const item of ready) {
      const res = await api.createNasheed({ title: item.title.trim(), lines: linesToSend(item.lines) });
      if (res.ok) {
        made += 1;
        change(item.key, { status: "created", picked: false, id: res.data.nasheed?._id || null, message: "" });
      } else {
        refused += 1;
        change(item.key, { status: "refused", message: api.errorText(res), open: true });
      }
    }
    setBusy(false);
    setDone({ made, refused });
  };

  return (
    <section className="page import">
      <p className="back"><Link to="/">كل الأناشيد</Link></p>
      <h1>استيراد أناشيد من ملف</h1>
      <p className="muted">اختر ملف Word (‎.docx) أو PDF فيه أناشيد، كل نشيد يبدأ بعنوان. يُقرأ الملف على هذا الجهاز ولا يُرسل؛ تراجع كل ما وُجد ثم تختار ما يُنشأ.</p>
      <label className="button import-pick">
        اختيار ملف
        <input type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden disabled={reading || busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {fileName && <p className="muted import-file">{fileName}</p>}
      {reading && <p className="muted" role="status">جارٍ قراءة الملف…</p>}
      {error && <p role="alert" className="error">{error}</p>}

      {items && (
        <>
          <div className="import-head">
            <h2>وُجدت {items.length} أناشيد</h2>
            {open.length > 0 && (
              <label className="import-all"><input type="checkbox" checked={allPicked} disabled={busy} onChange={(e) => pickAll(e.target.checked)} /> اختيار الكل</label>
            )}
          </div>
          <ul className="import-list">
            {items.map((item) => {
              const problem = problemOf(item);
              const same = item.status !== "created" && existingOf(item);
              return (
                <li key={item.key} className={`import-item${item.status ? ` ${item.status}` : ""}`}>
                  <div className="import-row">
                    <input
                      type="checkbox" aria-label={`إنشاء «${item.title || "بلا عنوان"}»`}
                      checked={item.picked} disabled={busy || item.status === "created" || Boolean(problem)}
                      onChange={(e) => change(item.key, { picked: e.target.checked })}
                    />
                    <span className="import-title">{item.title || "(بلا عنوان)"}</span>
                    <span className="muted import-count">{item.lines.length} سطرًا</span>
                    {item.status !== "created" && (
                      <button type="button" className="import-open" aria-expanded={item.open} onClick={() => change(item.key, { open: !item.open })}>{item.open ? "إغلاق" : "فتح"}</button>
                    )}
                  </div>
                  {item.status === "created" && <p className="import-note ok">أُنشئت. {item.id && <Link to={`/n/${item.id}`}>فتح الأنشودة</Link>}</p>}
                  {item.status === "refused" && <p className="import-note error" role="alert">{item.message}</p>}
                  {same && <p className="import-note warn">موجودة في الأناشيد بهذا العنوان: <Link to={`/n/${same._id}`}>{same.title}</Link></p>}
                  {problem && <p className="import-note warn">{problem}</p>}
                  {item.marks.length > 0 && item.status !== "created" && (
                    <p className="import-note warn">تحقّق من هذه الكلمات (قد تكون الهمزة أو الهاء ناقصة في الملف): {item.marks.map((w) => <mark key={w}>{w}</mark>)}</p>
                  )}
                  {item.open && item.status !== "created" && (
                    <div className="import-body">
                      <label>العنوان
                        <input type="text" aria-label="العنوان" value={item.title} disabled={busy} onChange={(e) => change(item.key, { title: e.target.value })} />
                      </label>
                      <Lines item={item} disabled={busy} onLine={(at, patch) => changeLine(item.key, at, patch)} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {done && <p role="status" className="import-done">أُنشئت {done.made}{done.refused ? `، ولم تُنشأ ${done.refused} (السبب تحت كل واحدة)` : ""}.</p>}
          {open.length > 0 && (
            <button type="button" className="primary import-go" disabled={!ready.length || busy} onClick={create}>
              {busy ? "جارٍ الإنشاء…" : `إنشاء ${ready.length} أناشيد`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
