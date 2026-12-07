// The nasheed site's shell (owner, 2026-11-27): guests read; adding, editing
// and building a list need the sign-in. Synthetic values only.
import App from "./App.jsx";
import * as api from "./api";
import { act } from "react";
import { mount, unmountAll, ok, fail, button, click, byText, type } from "./testUtils";

jest.mock("./api", () => ({
  ...jest.requireActual("./api"),
  getMe: jest.fn(),
  login: jest.fn(),
  logout: jest.fn(),
  listPublic: jest.fn(),
  listTrash: jest.fn(),
  getPublic: jest.fn(),
}));

const NASHEED = { _id: "a".repeat(24), title: "أوقدت في قلبي هواك", lines: [{ kind: "verse", sadr: "ص", ajuz: "ع" }], updatedAt: "2026-11-27T10:00:00.000Z" };

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  api.getMe.mockImplementation(() => fail(401, { code: "NASHEED_SIGNED_OUT" }));
  api.listPublic.mockImplementation(() => ok({ nasheeds: [NASHEED] }));
  api.logout.mockImplementation(() => ok());
  api.getPublic.mockImplementation(() => ok({ nasheed: NASHEED }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); });

test("the header has «قوائمي» for everyone, leading to /lists", async () => {
  const c = await mount(<App />);
  expect(byText(c, "a", "قوائمي").getAttribute("href")).toBe("/lists");
});

test("a guest sees the list and a «دخول» link", async () => {
  const c = await mount(<App />);
  expect(c.textContent).toContain(NASHEED.title);
  const signIn = byText(c, "a", "دخول");
  expect(signIn).toBeDefined();
  expect(signIn.getAttribute("href")).toBe("/login?next=%2F");
  expect(byText(c, "a", "إضافة أنشودة")).toBeUndefined();
});

test.each(["/new", `/n/${"a".repeat(24)}/edit`, "/build"])("a guest opening %s is sent to /login with next", async (path) => {
  window.history.replaceState(null, "", path);
  const c = await mount(<App />);
  expect(window.location.pathname).toBe("/login");
  expect(new URLSearchParams(window.location.search).get("next")).toBe(path);
  expect(c.querySelector("form")).not.toBeNull();
  expect(c.querySelector("textarea")).toBeNull();
});

test("after sign-in the user returns to next; the form has noValidate", async () => {
  window.history.replaceState(null, "", "/login?next=%2Fbuild");
  api.login.mockImplementation(() => ok({ user: { name: "منشد" } }));
  const c = await mount(<App />);
  const form = c.querySelector("form");
  expect(form.noValidate).toBe(true);
  await type(c.querySelector("#tz"), "900000002");
  await type(c.querySelector("#password"), "synthetic-pass-1");
  await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(api.login).toHaveBeenCalledWith("900000002", "synthetic-pass-1");
  expect(window.location.pathname).toBe("/build");
  expect(c.textContent).toContain("منشد");
});

test("next never leaves the site", async () => {
  window.history.replaceState(null, "", "/login?next=%2F%2Fevil.example");
  api.login.mockImplementation(() => ok({ user: { name: "منشد" } }));
  const c = await mount(<App />);
  await type(c.querySelector("#tz"), "900000002");
  await type(c.querySelector("#password"), "p");
  await act(async () => { c.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(window.location.pathname).toBe("/");
});

test.each([
  ["NO_ACCESS", "ليس لديك صلاحية إدارة الأناشيد"],
  ["PASSWORD_CHANGE", "يجب تغيير كلمة المرور أولًا في النظام الرئيسي"],
])("a %s answer shows its message and stays on the sign-in", async (code, message) => {
  window.history.replaceState(null, "", "/login");
  api.login.mockImplementation(() => fail(403, { code, message }));
  const c = await mount(<App />);
  await type(c.querySelector("#tz"), "900000003");
  await type(c.querySelector("#password"), "p");
  await act(async () => { c.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(c.querySelector("[role=alert]").textContent).toBe(message);
  expect(window.location.pathname).toBe("/login");
});

test("an empty ID number or password is not sent", async () => {
  window.history.replaceState(null, "", "/login");
  const c = await mount(<App />);
  await act(async () => { c.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(api.login).not.toHaveBeenCalled();
  expect(c.querySelector("[role=alert]").textContent).toBe("أدخل رقم الهوية وكلمة المرور");
});

test("a signed-in user sees the staff buttons and can sign out", async () => {
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.create", "nasheeds.delete", "nasheeds.edit", "nasheeds.purge"] } }));
  window.localStorage.setItem("nasheed.draft.new", JSON.stringify({ title: "مسودة", rows: [] }));
  window.localStorage.setItem("ui.theme", "dark");
  window.localStorage.setItem("nasheed.playlists", JSON.stringify([{ id: "l1", name: "للسيارة", items: [] }]));
  const c = await mount(<App />);
  expect(byText(c, "a", "إضافة أنشودة")).toBeDefined();
  expect(byText(c, "a", "قوائم المناسبات")).toBeDefined();
  await click(button(c, "خروج"));
  expect(api.logout).toHaveBeenCalled();
  expect(byText(c, "a", "دخول")).toBeDefined();
  // Owner, 2026-12-03: «خروج» leaves no unsaved text on a shared device.
  expect(window.localStorage.getItem("nasheed.draft.new")).toBeNull();
  expect(window.localStorage.getItem("ui.theme")).toBe("dark");
  // «قوائمي» belong to the listener on the device, not to the staff session.
  expect(JSON.parse(window.localStorage.getItem("nasheed.playlists"))[0].name).toBe("للسيارة");
  window.localStorage.clear();
});

// The header «موج الصوت» (owner, 2026-11-28): the association logo in a white
// circle with rings going out like sound, on the logo's blue-to-orange.
test("the header shows the association logo and the name Tamheed-Anasheed that leads home, on the library and on a nasheed", async () => {
  const c = await mount(<App />);
  const hero = c.querySelector("header.wave-hero");
  expect(hero).not.toBeNull();
  expect(hero.querySelector('img[alt="شعار جمعية تمهيد"]')).not.toBeNull();
  // The site is called Tamheed-Anasheed (owner, 2026-11-28).
  const home = byText(hero, "a", "Tamheed-Anasheed");
  expect(home.getAttribute("href")).toBe("/");
  expect(hero.textContent).toContain("فريق الأناشيد");
  expect(byText(hero, "a", "دخول")).toBeDefined();
  // The rings and letters are drawing only: a screen reader skips them.
  hero.querySelectorAll(".wave-ring, .wave-letters").forEach((el) => expect(el.getAttribute("aria-hidden")).toBe("true"));
});

test("the sign-in page opens under the same header with the logo", async () => {
  window.history.replaceState(null, "", "/login");
  const c = await mount(<App />);
  expect(c.querySelector('header.wave-hero img[alt="شعار جمعية تمهيد"]')).not.toBeNull();
  expect(c.querySelector("form")).not.toBeNull();
});

// Codex, 2026-11-28, finding 3: a user who may edit but not add sees no
// «إضافة أنشودة», and /new tells him so instead of showing the form; the list
// occasion lists («قوائم المناسبات», 2026-12-06) are open to everyone.
test("without nasheeds.create there is no «إضافة أنشودة» and /new shows no form", async () => {
  api.getMe.mockImplementation(() => ok({ user: { name: "محرر", permissions: ["nasheeds.edit"] } }));
  let c = await mount(<App />);
  expect(byText(c, "a", "إضافة أنشودة")).toBeUndefined();
  expect(byText(c, "a", "قوائم المناسبات")).toBeDefined();
  await unmountAll();
  window.history.replaceState(null, "", "/new");
  c = await mount(<App />);
  expect(window.location.pathname).toBe("/new");
  expect(c.querySelector("textarea, form.edit-form, #title")).toBeNull();
  expect(c.textContent).toContain("ليس لديك صلاحية");
});

// Owner, 2026-11-30: «سلة المحذوفات» is on the nasheed site, for nasheeds.delete.
test("«سلة المحذوفات» shows on the library and opens /trash only with nasheeds.delete", async () => {
  api.listTrash.mockImplementation(() => ok({ items: [] }));
  api.getMe.mockImplementation(() => ok({ user: { name: "محرر", permissions: ["nasheeds.edit"] } }));
  let c = await mount(<App />);
  expect(byText(c, "a", "سلة المحذوفات")).toBeUndefined();
  await unmountAll();
  window.history.replaceState(null, "", "/trash");
  c = await mount(<App />);
  expect(c.textContent).toContain("ليس لديك صلاحية");
  expect(api.listTrash).not.toHaveBeenCalled();
  await unmountAll();

  api.getMe.mockImplementation(() => ok({ user: { name: "حاذف", permissions: ["nasheeds.delete"] } }));
  window.history.replaceState(null, "", "/");
  c = await mount(<App />);
  expect(byText(c, "a", "سلة المحذوفات").getAttribute("href")).toBe("/trash");
  await click(byText(c, "a", "سلة المحذوفات"));
  expect(window.location.pathname).toBe("/trash");
  expect(c.querySelector("h1").textContent).toBe("سلة المحذوفات");
  expect(api.listTrash).toHaveBeenCalled();
});

// Owner, 2026-12-04: a search field always open under the header on every
// page but the library, which has its own.
test("the search field is open on other pages, not twice on the library; a result opens and empties it", async () => {
  const c = await mount(<App />);
  expect(c.querySelector(".quick-search")).toBeNull();
  await act(async () => { window.history.pushState(null, "", "/lists"); window.dispatchEvent(new PopStateEvent("popstate")); });
  const input = c.querySelector(".quick-search input");
  expect(input).not.toBeNull();
  await type(input, "أوقدت");
  await click(c.querySelector(".quick-results a"));
  expect(window.location.pathname).toBe(`/n/${NASHEED._id}`);
  expect(c.querySelector(".quick-search input").value).toBe("");
  expect(c.querySelector(".quick-results")).toBeNull();
});
