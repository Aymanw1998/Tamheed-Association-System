// The quick search from the header (owner, 2026-12-04): on every page but the
// library, over the library kept on the device and refreshed from the server.
import { act } from "react";
import QuickSearch from "./QuickSearch.jsx";
import * as api from "../api";
import { mount, unmountAll, ok, fail, type, flush, click } from "../testUtils";

jest.mock("../api", () => ({ ...jest.requireActual("../api"), listPublic: jest.fn() }));

const n = (id, title, lines = []) => ({ _id: id.repeat(24), title, lines });
const LIST = [
  n("a", "طلع البدر علينا", [{ kind: "verse", sadr: "وجب الشكر علينا", ajuz: "ما دعا لله داع" }]),
  n("b", "يا رسول الله"),
];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/lists");
  api.listPublic.mockImplementation(() => ok({ nasheeds: LIST }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

const results = (c) => [...c.querySelectorAll(".quick-results li")].map((li) => li.textContent);

test("typing finds nasheeds, loosely too, and a line that matches shows under its title", async () => {
  const c = await mount(<QuickSearch onClose={() => {}} />);
  await flush();
  const input = c.querySelector("input[type=search]");
  expect(document.activeElement).toBe(input);
  expect(results(c)).toEqual([]);
  await type(input, "الرسوك");
  expect(results(c)).toEqual(["يا رسول الله"]);
  await type(input, "شكر");
  expect(results(c)).toEqual(["طلع البدر علينا" + "وجب الشكر علينا … ما دعا لله داع"]);
});

test("without internet it searches the library kept on the device", async () => {
  window.localStorage.setItem("nasheed.library", JSON.stringify(LIST));
  api.listPublic.mockImplementation(() => fail(0, {}));
  const c = await mount(<QuickSearch onClose={() => {}} />);
  await flush();
  await type(c.querySelector("input[type=search]"), "البدر");
  expect(results(c)).toEqual(["طلع البدر علينا"]);
});

test("a result opens the nasheed, keeps the results for «التالية», and closes", async () => {
  const onClose = jest.fn();
  const c = await mount(<QuickSearch onClose={onClose} />);
  await flush();
  await type(c.querySelector("input[type=search]"), "ا");
  await click(c.querySelector(".quick-results a"));
  expect(window.location.pathname).toBe(`/n/${"a".repeat(24)}`);
  expect(JSON.parse(window.sessionStorage.getItem("nasheed.browse"))).toEqual(["a".repeat(24), "b".repeat(24)]);
  expect(onClose).toHaveBeenCalled();
});

test("Escape and ✕ close it", async () => {
  const onClose = jest.fn();
  const c = await mount(<QuickSearch onClose={onClose} />);
  await act(async () => { c.querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await click(c.querySelector("[aria-label='إغلاق البحث']"));
  expect(onClose).toHaveBeenCalledTimes(2);
});
