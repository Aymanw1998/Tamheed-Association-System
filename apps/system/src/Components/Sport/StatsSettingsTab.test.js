import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";

// The sport stats are put in order by dragging a row by its handle, with no
// up/down buttons (owner, 2026-12-05). Synthetic stat names only.
jest.mock("../../WebServer/services/sport/functionsSport", () => ({ setStats: jest.fn() }));
jest.mock("../Provides/confirmBus", () => ({ ask: () => Promise.resolve(true) }));
jest.mock("../../ALERT/SystemToasts", () => ({ toast: { success() {}, warn() {}, error() {} } }));
jest.mock("../../locks/useLiveRefresh", () => () => {});

import { setStats } from "../../WebServer/services/sport/functionsSport";
import StatsSettingsTab from "./StatsSettingsTab";
import { I18nProvider } from "../../i18n/I18nContext";

global.IS_REACT_ACT_ENVIRONMENT = true;

let container, root;
const mount = async (node) => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<I18nProvider>{node}</I18nProvider>));
};
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.clearAllMocks(); });

const SPORT = { stats: [{ key: "a", label: "أهداف" }, { key: "b", label: "تمريرات" }, { key: "c", label: "صدّات" }] };
const labels = () => [...container.querySelectorAll("li input")].map((i) => i.value);
const handles = () => [...container.querySelectorAll('li button[aria-label="اسحب لتغيير الترتيب"]')];
// jsdom lays nothing out: each row is given a 50px-high box in order.
const layOut = () => [...container.querySelectorAll("li")].forEach((row, i) => {
  row.getBoundingClientRect = () => ({ top: i * 50, bottom: i * 50 + 50, height: 50, left: 0, right: 300, width: 300 });
});
const pointer = (el, type, clientY) => act(async () => {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientY, clientX: 10 }));
});

test("each stat has a drag handle and no up/down buttons", async () => {
  await mount(<StatsSettingsTab sport={SPORT} reload={() => {}} />);
  expect(handles()).toHaveLength(3);
  expect(container.textContent).not.toMatch(/[↑↓]/);
  expect(container.querySelector('[aria-label="نقل لأعلى"], [aria-label="نقل لأسفل"]')).toBeNull();
});

test("a stat dragged by its handle goes where it is let go and is saved in that order", async () => {
  setStats.mockResolvedValue({ ok: true });
  await mount(<StatsSettingsTab sport={SPORT} reload={() => {}} />);
  layOut();
  await pointer(handles()[2], "pointerdown", 125);
  await pointer(window, "pointermove", 5);
  layOut();
  await pointer(window, "pointerup", 5);
  expect(labels()).toEqual(["صدّات", "أهداف", "تمريرات"]);
  const save = [...container.querySelectorAll("button")].find((b) => b.textContent.includes("حفظ"));
  await act(async () => { save.click(); });
  expect(setStats.mock.calls[0][0].map((s) => s.key)).toEqual(["c", "a", "b"]);
});

test("the arrow keys on a handle move a stat one place", async () => {
  await mount(<StatsSettingsTab sport={SPORT} reload={() => {}} />);
  await act(async () => { handles()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); });
  expect(labels()).toEqual(["تمريرات", "أهداف", "صدّات"]);
});
