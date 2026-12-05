// The search on every page (owner, 2026-12-04): a field always open under the
// header on every page but the library (which has its own), over the library
// kept on the device and refreshed from the server once the field is used.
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
const focus = async (input) => { await act(async () => { input.focus(); input.dispatchEvent(new FocusEvent("focus")); }); await flush(); };

test("the field is open and does not take the focus (no keyboard popping up on a phone)", async () => {
  const c = await mount(<QuickSearch />);
  const input = c.querySelector("input[type=search]");
  expect(input).not.toBeNull();
  expect(document.activeElement).not.toBe(input);
  expect(api.listPublic).not.toHaveBeenCalled();
});

test("typing finds nasheeds, loosely too, and a line that matches shows under its title", async () => {
  const c = await mount(<QuickSearch />);
  const input = c.querySelector("input[type=search]");
  await focus(input);
  expect(api.listPublic).toHaveBeenCalledTimes(1);
  expect(results(c)).toEqual([]);
  await type(input, "الرسوك");
  expect(results(c)).toEqual(["يا رسول الله"]);
  await type(input, "شكر");
  expect(results(c)).toEqual(["طلع البدر علينا" + "وجب الشكر علينا … ما دعا لله داع"]);
});

test("without internet it searches the library kept on the device", async () => {
  window.localStorage.setItem("nasheed.library", JSON.stringify(LIST));
  api.listPublic.mockImplementation(() => fail(0, {}));
  const c = await mount(<QuickSearch />);
  await focus(c.querySelector("input[type=search]"));
  await type(c.querySelector("input[type=search]"), "البدر");
  expect(results(c)).toEqual(["طلع البدر علينا"]);
});

test("a result opens the nasheed, keeps the results for «التالية», and empties the field", async () => {
  const c = await mount(<QuickSearch />);
  const input = c.querySelector("input[type=search]");
  await focus(input);
  await type(input, "ا");
  await click(c.querySelector(".quick-results a"));
  expect(window.location.pathname).toBe(`/n/${"a".repeat(24)}`);
  expect(JSON.parse(window.sessionStorage.getItem("nasheed.browse"))).toEqual(["a".repeat(24), "b".repeat(24)]);
  expect(input.value).toBe("");
  expect(c.querySelector(".quick-results")).toBeNull();
});

test("Escape and ✕ empty the field; ✕ shows only while there is text", async () => {
  const c = await mount(<QuickSearch />);
  const input = c.querySelector("input[type=search]");
  expect(c.querySelector("[aria-label='مسح البحث']")).toBeNull();
  await type(input, "البدر");
  await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(input.value).toBe("");
  await type(input, "البدر");
  await click(c.querySelector("[aria-label='مسح البحث']"));
  expect(input.value).toBe("");
});
