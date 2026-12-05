import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { Link, navigate } from "../router.jsx";
import { usePlayer, itemFor } from "../player/PlayerProvider.jsx";
import { createList, deleteList, moveItem, onListsChange, readLists, removeItem, renameList } from "../playlists/store";
import { askPersist, downloadedIds, downloadNasheeds, removeDownloads, usage } from "../offline/store";
import { readLibrary } from "../offline/libraryCache";
import { megabytes } from "../ui/AudioField.jsx";
import { toast } from "../ui/toast.jsx";
import { CloseIcon, GripIcon, PlayIcon } from "../ui/icons.jsx";
import { useDragOrder } from "../ui/useDragOrder";

// «قوائمي» (owner, 2026-12-03): the listener's own playlists, on this device
// only. /lists shows them; /lists/:id plays one from any nasheed, in order,
// skipping a nasheed that is gone or has no recording («غير متوفرة»).
export const UNAVAILABLE = "غير متوفرة";

function useLists() {
  const [lists, setLists] = useState(readLists);
  useEffect(() => onListsChange(() => setLists(readLists())), []);
  return lists;
}

// The library from the server, or without internet the last one this device
// saw; offline is then the set of nasheeds downloaded here.
function useLibrary() {
  const [library, setLibrary] = useState(null);
  const [offline, setOffline] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api.listPublic().then(async (res) => {
      if (!alive) return;
      if (res.ok) { setLibrary(res.data.nasheeds || []); return; }
      const kept = res.status === 0 ? readLibrary() : null;
      const here = kept ? await downloadedIds() : null;
      if (!alive) return;
      if (kept) { setOffline(here); setLibrary(kept); return; }
      setError(api.errorText(res));
      setLibrary([]);
    });
    return () => { alive = false; };
  }, []);
  return { library, offline, error };
}

// «تنزيل للاستماع دون إنترنت» and «إزالة التنزيل» for one list, with the space
// the downloads take on this device.
function Downloads({ list, nasheeds }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [used, setUsed] = useState(null);
  const refresh = () => usage().then(setUsed).catch(() => setUsed(null));
  useEffect(() => { refresh(); }, []);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    askPersist();
    const { done, failed } = await downloadNasheeds(nasheeds, (n, total) => setProgress(`${n}/${total}`));
    setBusy(false);
    setProgress(null);
    refresh();
    if (failed) toast.error(`نُزّلت ${done} وتعذّر تنزيل ${failed}. حاول مرة أخرى عند الاتصال.`);
    else toast.success(`نُزّلت ${done} للاستماع دون إنترنت`);
  };
  const remove = async () => {
    if (busy) return;
    await removeDownloads(list.items);
    refresh();
    toast.success("أُزيل التنزيل من هذا الجهاز");
  };

  return (
    <div className="downloads">
      <div className="row">
        <button type="button" disabled={busy || !nasheeds.length} onClick={download}>{busy ? `جارٍ التنزيل… ${progress || ""}` : "تنزيل للاستماع دون إنترنت"}</button>
        <button type="button" disabled={busy} onClick={remove}>إزالة التنزيل</button>
      </div>
      {used !== null && <p className="muted">مساحة التنزيلات على هذا الجهاز: {megabytes(used)}</p>}
    </div>
  );
}

function AllLists() {
  const lists = useLists();
  const [name, setName] = useState("");
  const make = (event) => {
    event.preventDefault();
    createList(name);
    setName("");
  };
  return (
    <section className="page">
      <p className="back"><Link to="/">كل الأناشيد</Link></p>
      <h1>قوائمي</h1>
      <p className="muted">قوائم للاستماع، محفوظة على هذا الجهاز فقط.</p>
      {lists.length ? (
        <ul className="playlists">
          {lists.map((list) => (
            <li key={list.id} className="row">
              <Link to={`/lists/${list.id}`} className="grow">{list.name}</Link>
              <span className="muted">{list.items.length}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted">لا توجد قوائم بعد.</p>}
      <form className="row" onSubmit={make}>
        <input name="new-list" aria-label="اسم القائمة" placeholder="اسم القائمة" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="primary">قائمة جديدة</button>
      </form>
    </section>
  );
}

function OneList({ id }) {
  const lists = useLists();
  const list = lists.find((l) => l.id === id);
  const { library, offline, error } = useLibrary();
  const player = usePlayer();
  // The order is changed by dragging a row by its handle (owner, 2026-12-05).
  // A list may hold a nasheed twice, so a row is known by its place.
  const itemsList = useRef(null);
  const { dragKey, handleProps } = useDragOrder(itemsList, (from, to) => {
    if (!list || from === to || to < 0 || to >= list.items.length) return undefined;
    moveItem(list.id, from, to);
    return to;
  });

  if (!list) {
    return (
      <section className="page">
        <p role="alert" className="error">القائمة غير موجودة</p>
        <Link to="/lists">قوائمي</Link>
      </section>
    );
  }
  if (!library) return <p className="center muted">جارٍ التحميل…</p>;

  const byId = new Map(library.map((n) => [n._id, n]));
  const rows = list.items.map((nasheedId) => {
    const nasheed = byId.get(nasheedId);
    // Without internet only what is downloaded here can play.
    const item = nasheed && itemFor(nasheed);
    if (item && offline && !offline.has(nasheedId)) item.playable = false;
    return nasheed
      ? { nasheedId, title: nasheed.title, item }
      : { nasheedId, title: UNAVAILABLE, item: { id: nasheedId, title: UNAVAILABLE, nasheed: null, playable: false } };
  });
  const items = rows.map((r) => r.item);
  const playFrom = (index) => player.playList(items, index);
  const rename = () => {
    const name = window.prompt("اسم القائمة", list.name);
    if (name !== null) renameList(list.id, name);
  };
  const drop = () => {
    if (!window.confirm(`حذف القائمة «${list.name}»؟ الأناشيد نفسها لا تُحذف.`)) return;
    deleteList(list.id);
    navigate("/lists");
  };

  return (
    <section className="page">
      <p className="back"><Link to="/lists">قوائمي</Link></p>
      <h1>{list.name}</h1>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row actions">
        <button type="button" className="primary" disabled={!items.some((i) => i.playable)} onClick={() => playFrom(0)}>تشغيل الكل</button>
        <button type="button" onClick={rename}>تغيير الاسم</button>
        <button type="button" className="danger" onClick={drop}>حذف القائمة</button>
      </div>
      {offline && <p className="muted">لا يوجد اتصال بالإنترنت: تعمل الأناشيد المنزّلة على هذا الجهاز فقط.</p>}
      <Downloads list={list} nasheeds={rows.map((r) => r.item.nasheed).filter((n) => n?.audio)} />
      {rows.length ? (
        <ol ref={itemsList} className="list-items">
          {rows.map((row, i) => {
            const playable = row.item.playable;
            const unavailable = !playable;
            return (
              <li key={`${row.nasheedId}-${i}`} data-key={i} className={`list-item row${unavailable ? " unavailable" : ""}${dragKey === i ? " dragging" : ""}`}>
                <button type="button" className="drag-handle" aria-label={`اسحب لنقل ${row.title}`} title="اسحب لتغيير الترتيب" {...handleProps(i, i)}><GripIcon /></button>
                <button type="button" aria-label={`تشغيل ${row.title}`} disabled={!playable} onClick={() => playFrom(i)}><PlayIcon size={20} /></button>
                <span className="grow">
                  <span className="item-title">{row.title}</span>
                  {unavailable && row.title !== UNAVAILABLE && <span className="muted">{UNAVAILABLE}</span>}
                </span>
                <button type="button" aria-label={`إزالة ${row.title}`} onClick={() => removeItem(list.id, i)}><CloseIcon size={20} /></button>
              </li>
            );
          })}
        </ol>
      ) : <p className="muted">القائمة فارغة. أضف أناشيد من صفحة كل أنشودة بزر «أضف إلى قائمة».</p>}
    </section>
  );
}

export default function Playlists({ id }) {
  return id ? <OneList id={id} /> : <AllLists />;
}
