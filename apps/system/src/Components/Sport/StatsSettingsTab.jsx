import React, { useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nContext";
import { toast } from "../../ALERT/SystemToasts";
import { ask } from "../Provides/confirmBus";
import Button from "../UI/Button.jsx";
import { setStats } from "../../WebServer/services/sport/functionsSport";
import { MAX_STATS, validateStats } from "./sportForm";
import styles from "./Sport.module.css";
import useLiveRefresh from "../../locks/useLiveRefresh";
import { placeAt, useDragOrder } from "../../utils/useDragOrder";

// A new stat has no key until it is saved: it is known by a number meanwhile.
let nextNew = 1;
const idOf = (s) => s.key || s.tmp;
const Grip = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {[7, 12, 17].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
  </svg>
);

export default function StatsSettingsTab({ sport, reload }) {
  const { t } = useI18n();
  // Existing stats keep their key so the server keeps their values.
  const [list, setList] = useState((sport?.stats || []).map((s) => ({ ...s })));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const label = (key) => t(`sport.settings.${key}`);
  // The stat list is edited here, so a refresh only updates the parent's copy; it never replaces what is typed.
  useLiveRefresh(["sport"], reload);

  const rename = (i, value) => setList((l) => l.map((s, j) => (j === i ? { ...s, label: value } : s)));
  const add = () => setList((l) => [...l, { label: "", tmp: `new-${nextNew++}` }]);
  // The order is changed by dragging a stat by its handle, no up/down buttons (owner, 2026-12-05).
  const listRef = useRef(null);
  const { dragKey, handleProps } = useDragOrder(listRef, (id, target) => {
    setList((l) => placeAt(l, l.findIndex((s) => idOf(s) === id), target));
  });
  const remove = async (i) => {
    const confirmed = await ask("delete", {
      title: label("deleteTitle"), message: label("deleteConfirm"), confirmText: label("deleteOk"),
    }).catch(() => false);
    if (confirmed) setList((l) => l.filter((_, j) => j !== i));
  };

  const save = async () => {
    const found = validateStats(list);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    const res = await setStats(list.map(({ tmp, ...s }) => ({ ...s, label: s.label.trim() })));
    setBusy(false);
    if (!res.ok) return setErrors({ list: res.message });
    toast.success(t("sport.saved"));
    reload();
  };

  return (
    <div className={styles.settings}>
      <p className={styles.summary}>{label("intro")}</p>
      {list.length === 0 && <div className={styles.emptyState}>{label("empty")}</div>}
      <ul ref={listRef} className={styles.statList}>
        {list.map((s, i) => (
          <li key={idOf(s)} data-key={idOf(s)} className={`${styles.statItem}${dragKey === idOf(s) ? ` ${styles.dragging}` : ""}`}>
            <button type="button" className={styles.dragHandle} aria-label={label("drag")} title={label("drag")} {...handleProps(idOf(s), i)}><Grip /></button>
            <input
              value={s.label}
              maxLength={40}
              placeholder={`${label("label")} *`}
              aria-label={label("label")}
              onChange={(e) => rename(i, e.target.value)}
            />
            <Button size="sm" variant="danger" onClick={() => remove(i)}>{label("delete")}</Button>
            {errors[i] && <span className={styles.error} role="alert">{errors[i]}</span>}
          </li>
        ))}
      </ul>
      {errors.list && <div className={styles.formError} role="alert">{errors.list}</div>}
      <div className={styles.rowActions}>
        <Button variant="secondary" disabled={list.length >= MAX_STATS} onClick={add}>{label("add")}</Button>
        <Button loading={busy} onClick={save}>{t("sport.save")}</Button>
      </div>
    </div>
  );
}
