import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { confirmDelete, deleteWithUndo } from "../ui/deleteNasheed";
import { saveDraft, loadDraft, clearDraft } from "../ui/draft";
import AudioField from "../ui/AudioField.jsx";
import { CloseIcon, DownIcon, GripIcon, UpIcon } from "../ui/icons.jsx";

// Adding or editing a nasheed (owner, 2026-11-27): the title, then one row
// per line. A verse row has two fields (صدر on the right, عجز on the left), a
// centered row one field, a break row shows ***. Rows are added at the end,
// moved up or down (the arrows, or dragged by the handle ⠿ with a mouse or a
// finger, owner 2026-12-04), or removed. Tashkeel is kept as typed. Empty rows are
// dropped on save; the server checks the same rules again.
const LIMITS = { title: 120, text: 200, lines: 300 };

let nextKey = 1;
const withKey = (line) => ({ ...line, key: nextKey++ });
const blank = (kind) => withKey(kind === "verse" ? { kind, sadr: "", ajuz: "" } : kind === "center" ? { kind, text: "" } : { kind });

// The lines to send, or { error, focus } for the first problem.
function check(title, rows) {
  if (!title.trim()) return { error: "العنوان مطلوب", focus: "title" };
  if (title.trim().length > LIMITS.title) return { error: `العنوان أطول من ${LIMITS.title} حرفًا`, focus: "title" };
  const lines = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const n = i + 1;
    if (row.kind === "verse") {
      const sadr = row.sadr.trim();
      const ajuz = row.ajuz.trim();
      if (!sadr && !ajuz) continue;
      if (!sadr) return { error: `البيت ${n} يحتاج الصدر والعجز`, focus: `sadr-${row.key}` };
      if (!ajuz) return { error: `البيت ${n} يحتاج الصدر والعجز`, focus: `ajuz-${row.key}` };
      if (sadr.length > LIMITS.text) return { error: `صدر البيت ${n} أطول من ${LIMITS.text} حرفًا`, focus: `sadr-${row.key}` };
      if (ajuz.length > LIMITS.text) return { error: `عجز البيت ${n} أطول من ${LIMITS.text} حرفًا`, focus: `ajuz-${row.key}` };
      lines.push({ kind: "verse", sadr, ajuz });
    } else if (row.kind === "center") {
      const text = row.text.trim();
      if (!text) continue;
      if (text.length > LIMITS.text) return { error: `السطر ${n} أطول من ${LIMITS.text} حرفًا`, focus: `text-${row.key}` };
      lines.push({ kind: "center", text });
    } else {
      lines.push({ kind: "break" });
    }
  }
  if (!lines.some((line) => line.kind !== "break")) {
    const first = rows.find((row) => row.kind !== "break");
    return { error: "اكتب سطرًا واحدًا على الأقل", focus: first ? `${first.kind === "verse" ? "sadr" : "text"}-${first.key}` : null };
  }
  if (lines.length > LIMITS.lines) return { error: `الأنشودة أطول من ${LIMITS.lines} سطرًا`, focus: null };
  return { lines };
}

export default function Edit({ id }) {
  const editing = Boolean(id);
  const [loaded, setLoaded] = useState(!editing);
  // A new nasheed opens on its draft, if one is kept (owner, 2026-12-03).
  const [initial] = useState(() => (editing ? null : loadDraft(null)));
  const [title, setTitle] = useState(initial?.title ?? "");
  const [rows, setRows] = useState(() => (initial?.rows.length ? initial.rows.map(withKey) : [blank("verse")]));
  const [updatedAt, setUpdatedAt] = useState(null);
  const [audio, setAudio] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // What was typed and not saved is kept on the device (owner, 2026-12-03):
  // restored marks a screen opened from a draft; touched starts keeping.
  const [restored, setRestored] = useState(Boolean(initial));
  const [touched, setTouched] = useState(false);
  const form = useRef(null);
  const list = useRef(null);
  // The row being dragged, and the screen scrolling while it is held near an edge.
  const [dragKey, setDragKey] = useState(null);
  const drag = useRef({ y: 0, timer: null });

  useEffect(() => {
    if (!editing) return undefined;
    let alive = true;
    api.getPublic(id).then((res) => {
      if (!alive) return;
      if (!res.ok) { setError(api.errorText(res, { NOT_FOUND: "الأنشودة غير موجودة" })); return; }
      const n = res.data.nasheed;
      const draft = loadDraft(id);
      setUpdatedAt(n.updatedAt);
      setAudio(n.audio || null);
      if (draft && draft.base === n.updatedAt) {
        setTitle(draft.title);
        setRows(draft.rows.length ? draft.rows.map(withKey) : [blank("verse")]);
        setRestored(true);
      } else {
        if (draft) clearDraft(id); // the saved nasheed changed since
        setTitle(n.title);
        setRows((n.lines || []).map(withKey));
      }
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [editing, id]);

  useEffect(() => {
    if (touched && loaded) saveDraft(id, { title, rows, base: editing ? updatedAt : null });
  }, [touched, loaded, id, editing, title, rows, updatedAt]);

  const startOver = () => {
    clearDraft(id);
    setTouched(false);
    setRestored(false);
    setError("");
    if (!editing) { setTitle(""); setRows([blank("verse")]); return; }
    setLoaded(false);
    api.getPublic(id).then((res) => {
      if (!res.ok) { setError(api.errorText(res, { NOT_FOUND: "الأنشودة غير موجودة" })); return; }
      setTitle(res.data.nasheed.title);
      setRows((res.data.nasheed.lines || []).map(withKey));
      setUpdatedAt(res.data.nasheed.updatedAt);
      setLoaded(true);
    });
  };

  // A recording saved or removed: the nasheed's new version is the base of
  // the next «حفظ» and of the draft.
  const audioSaved = (n) => { setAudio(n.audio || null); setUpdatedAt(n.updatedAt); };

  const changeTitle = (value) => { setTouched(true); setTitle(value); };
  const edit = (fn) => (...args) => { setTouched(true); fn(...args); };

  const setRow = (key, patch) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const move = (index, by) => setRows((list) => {
    const next = [...list];
    const [row] = next.splice(index, 1);
    next.splice(index + by, 0, row);
    return next;
  });
  // The dragged row goes where the pointer is: after every other row whose middle is above it.
  const dragTo = (key, y) => {
    const items = [...(list.current?.children || [])];
    const target = items.filter((li) => Number(li.dataset.key) !== key && li.getBoundingClientRect().top + li.getBoundingClientRect().height / 2 < y).length;
    setRows((current) => {
      const from = current.findIndex((row) => row.key === key);
      if (from < 0 || from === target) return current;
      const next = [...current];
      const [row] = next.splice(from, 1);
      next.splice(target, 0, row);
      return next;
    });
  };
  const stopScroll = () => { clearInterval(drag.current.timer); drag.current.timer = null; };
  const startDrag = (key) => (event) => {
    event.preventDefault();
    setTouched(true);
    setDragKey(key);
  };
  // The pointer is followed on the whole window, not on the handle: moving the
  // row in the page takes the pointer away from its handle (seen in Chrome).
  useEffect(() => {
    if (dragKey === null) return undefined;
    const move = (event) => {
      const y = event.clientY;
      drag.current.y = y;
      dragTo(dragKey, y);
      // Held near the top or bottom of the screen: scroll, and keep the row under the finger.
      const edge = 60;
      const step = y < edge ? -12 : y > window.innerHeight - edge ? 12 : 0;
      stopScroll();
      if (step) {
        drag.current.timer = setInterval(() => {
          const page = document.scrollingElement || document.documentElement;
          page.scrollTop += step;
          dragTo(dragKey, drag.current.y);
        }, 16);
      }
    };
    const end = () => { stopScroll(); setDragKey(null); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      stopScroll();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [dragKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const removeRow = (key) => setRows((list) => list.filter((row) => row.key !== key));
  const add = (kind) => setRows((list) => (list.length >= LIMITS.lines ? list : [...list, blank(kind)]));
  const focus = (name) => {
    const el = name && form.current?.querySelector(`[data-field="${name}"]`);
    el?.focus();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const result = check(title, rows);
    if (result.error) { setError(result.error); focus(result.focus); return; }
    setBusy(true);
    setError("");
    const body = { title: title.trim(), lines: result.lines };
    const res = editing ? await api.updateNasheed(id, { ...body, updatedAt }) : await api.createNasheed(body);
    setBusy(false);
    if (!res.ok) { setError(api.errorText(res)); return; }
    clearDraft(id);
    navigate(`/n/${res.data.nasheed._id}`);
  };

  const remove = async () => {
    if (!(await confirmDelete(title))) return;
    if (await deleteWithUndo({ _id: id, title })) { clearDraft(id); navigate("/"); }
  };

  if (editing && !loaded) {
    return error
      ? <section className="page"><p role="alert" className="error">{error}</p><Link to="/">كل الأناشيد</Link></section>
      : <p className="center muted">جارٍ التحميل…</p>;
  }

  return (
    <section className="page">
      <p className="back"><Link to={editing ? `/n/${id}` : "/"}>{editing ? "العودة إلى النشيد" : "كل الأناشيد"}</Link></p>
      <h1>{editing ? "تعديل أنشودة" : "إضافة أنشودة"}</h1>
      {restored && (
        <p className="draft-note" role="status">
          هذا ما كتبته ولم يُحفظ بعد.{" "}
          <button type="button" className="link" onClick={startOver}>بدء من جديد</button>
        </p>
      )}
      <form ref={form} className="edit-form" onSubmit={submit} noValidate aria-describedby={error ? "edit-error" : undefined}>
        <label htmlFor="title">العنوان
          <input id="title" data-field="title" value={title} maxLength={LIMITS.title + 20} onChange={(e) => changeTitle(e.target.value)} />
        </label>
        <ol ref={list} className="line-rows" aria-label="أسطر الأنشودة">
          {rows.map((row, i) => {
            const n = i + 1;
            return (
              <li key={row.key} className={`line-row${dragKey === row.key ? " dragging" : ""}`} data-kind={row.kind} data-key={row.key}>
                <div className="line-fields">
                  {row.kind === "verse" && (
                    <>
                      <input aria-label={`صدر البيت ${n}`} placeholder="الصدر" data-field={`sadr-${row.key}`} value={row.sadr} onChange={(e) => edit(setRow)(row.key, { sadr: e.target.value })} />
                      <input aria-label={`عجز البيت ${n}`} placeholder="العجز" data-field={`ajuz-${row.key}`} value={row.ajuz} onChange={(e) => edit(setRow)(row.key, { ajuz: e.target.value })} />
                    </>
                  )}
                  {row.kind === "center" && (
                    <input aria-label={`السطر ${n} في الوسط`} placeholder="سطر في الوسط" data-field={`text-${row.key}`} value={row.text} onChange={(e) => edit(setRow)(row.key, { text: e.target.value })} />
                  )}
                  {row.kind === "break" && <span aria-label={`فاصل ${n}`}>***</span>}
                </div>
                <div className="line-tools">
                  <button type="button" className="drag-handle" aria-label={`اسحب لنقل السطر ${n}`} title="اسحب لنقل السطر" onPointerDown={startDrag(row.key)}><GripIcon /></button>
                  <button type="button" aria-label={`تحريك السطر ${n} للأعلى`} disabled={i === 0} onClick={() => edit(move)(i, -1)}><UpIcon /></button>
                  <button type="button" aria-label={`تحريك السطر ${n} للأسفل`} disabled={i === rows.length - 1} onClick={() => edit(move)(i, 1)}><DownIcon /></button>
                  <button type="button" aria-label={`حذف السطر ${n}`} onClick={() => edit(removeRow)(row.key)}><CloseIcon size={20} /></button>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="add-row">
          <button type="button" onClick={() => edit(add)("verse")}>+ بيت</button>
          <button type="button" onClick={() => edit(add)("center")}>+ سطر في الوسط</button>
          <button type="button" onClick={() => edit(add)("break")}>+ فاصل</button>
        </div>
        {error && <p id="edit-error" role="alert" className="error">{error}</p>}
        <div className="row">
          <button type="submit" className="primary" disabled={busy}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button>
          {editing && <button type="button" className="danger" onClick={remove}>حذف الأنشودة</button>}
        </div>
      </form>
      {editing && <AudioField id={id} audio={audio} updatedAt={updatedAt} onSaved={audioSaved} />}
    </section>
  );
}
