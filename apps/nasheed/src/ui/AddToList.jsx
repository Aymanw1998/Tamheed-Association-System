import { useState } from "react";
import { addItem, createList, readLists } from "../playlists/store";
import { toast } from "./toast.jsx";

// «أضف إلى قائمة» on a nasheed's page (owner, 2026-12-03): pick one of «قوائمي»
// or make a new one; the lists stay on this device.
export default function AddToList({ nasheed }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const lists = open ? readLists() : [];

  const addTo = (list) => {
    addItem(list.id, nasheed._id);
    toast.success(`أُضيفت إلى «${list.name}»`);
    setOpen(false);
  };
  const makeAndAdd = (event) => {
    event.preventDefault();
    addTo(createList(name));
    setName("");
  };

  if (!open) return <button type="button" onClick={() => setOpen(true)}>أضف إلى قائمة</button>;
  return (
    <div className="add-to-list" role="group" aria-label="أضف إلى قائمة">
      <div className="row">
        {lists.map((list) => <button key={list.id} type="button" onClick={() => addTo(list)}>{list.name}</button>)}
      </div>
      <form className="row" onSubmit={makeAndAdd}>
        <input name="new-list" aria-label="اسم قائمة جديدة" placeholder="اسم قائمة جديدة" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="primary">إنشاء وإضافة</button>
        <button type="button" onClick={() => setOpen(false)}>إلغاء</button>
      </form>
    </div>
  );
}
