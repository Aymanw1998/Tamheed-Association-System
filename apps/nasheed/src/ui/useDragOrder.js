import { useEffect, useRef, useState } from "react";

// Reordering a list by dragging a row's handle, with a mouse or a finger
// (owner, 2026-12-04 for a nasheed's lines; every list, no up/down buttons,
// 2026-12-05). Each row of the list is a child of listRef with data-key.
// reorder(key, target) puts the row at index target and may return its new
// key (a list keyed by place); the arrow keys on a handle move it one place,
// for someone without a mouse.
export const placeAt = (list, from, to) => {
  if (from < 0 || to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

const middle = (el) => { const box = el.getBoundingClientRect(); return box.top + box.height / 2; };

export function useDragOrder(listRef, reorder) {
  const [dragKey, setDragKey] = useState(null);
  const drag = useRef({ key: null, y: 0, timer: null });
  const latest = useRef(reorder);
  latest.current = reorder;

  const moveTo = (key, target) => {
    const now = latest.current(key, target);
    if (now !== undefined && now !== key && drag.current.key === key) { drag.current.key = now; setDragKey(now); }
  };
  // The dragged row goes where the pointer is: after every other row whose middle is above it.
  const dragTo = (y) => {
    const key = drag.current.key;
    if (key === null) return;
    const rows = [...(listRef.current?.children || [])].filter((li) => li.dataset.key !== undefined);
    moveTo(key, rows.filter((li) => li.dataset.key !== String(key) && middle(li) < y).length);
  };
  const stopScroll = () => { clearInterval(drag.current.timer); drag.current.timer = null; };

  // The pointer is followed on the whole window, not on the handle: moving the
  // row in the page takes the pointer away from its handle (seen in Chrome).
  const dragging = dragKey !== null;
  useEffect(() => {
    if (!dragging) return undefined;
    const move = (event) => {
      const y = event.clientY;
      drag.current.y = y;
      dragTo(y);
      // Held near the top or bottom of the screen: scroll, and keep the row under the finger.
      const edge = 60;
      const step = y < edge ? -12 : y > window.innerHeight - edge ? 12 : 0;
      stopScroll();
      if (step) {
        drag.current.timer = setInterval(() => {
          const page = document.scrollingElement || document.documentElement;
          page.scrollTop += step;
          dragTo(drag.current.y);
        }, 16);
      }
    };
    const end = () => { stopScroll(); drag.current.key = null; setDragKey(null); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      stopScroll();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps

  const startDrag = (key) => (event) => {
    event.preventDefault();
    drag.current.key = key;
    setDragKey(key);
  };
  const keyMove = (key, index) => (event) => {
    const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    latest.current(key, index + by);
  };
  // Spread on a row's handle button.
  const handleProps = (key, index) => ({ onPointerDown: startDrag(key), onKeyDown: keyMove(key, index) });
  return { dragKey, handleProps };
}
