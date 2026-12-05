// Adding and editing a nasheed (owner, 2026-11-27): the title, then one row
// per line (a verse with صدر and عجز, a centered line, a break), each moved up
// or down or removed; delete with «تراجع». Synthetic values only.
import Edit from "./Edit.jsx";
import * as api from "../api";
import { SessionProvider } from "../session.jsx";
import { act } from "react";
import { mount, unmountAll, ok, fail, flush, type, click, button, toastText, press } from "../testUtils";

jest.mock("../api", () => ({
  ...jest.requireActual("../api"),
  getMe: jest.fn(), getPublic: jest.fn(), createNasheed: jest.fn(), updateNasheed: jest.fn(), deleteNasheed: jest.fn(), restoreNasheed: jest.fn(),
  uploadAudio: jest.fn(), removeAudio: jest.fn(), audioFromLink: jest.fn(),
}));

const ID = "a".repeat(24);
const STORED = {
  _id: ID, title: "أوقدت", updatedAt: "2026-11-27T10:00:00.000Z",
  lines: [{ kind: "center", text: "الله الله" }, { kind: "verse", sadr: "أَوْقَدْتَ", ajuz: "وَقُلْتَ" }, { kind: "break" }],
};

beforeEach(() => {
  window.history.replaceState(null, "", "/new");
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد" } }));
  api.getPublic.mockImplementation(() => ok({ nasheed: STORED }));
});
afterEach(async () => { await unmountAll(); jest.clearAllMocks(); window.localStorage.clear(); });

const render = async (id) => { const c = await mount(<SessionProvider><Edit id={id} /></SessionProvider>); await flush(); return c; };
const rows = (c) => [...c.querySelectorAll(".line-row")];
const kinds = (c) => rows(c).map((r) => r.dataset.kind);
const save = (c) => act(async () => { c.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });

test("a new nasheed starts with one verse row; «بيت», «سطر في الوسط» and «فاصل» add a row at the end", async () => {
  const c = await render();
  expect(kinds(c)).toEqual(["verse"]);
  await click(button(c, "+ سطر في الوسط"));
  await click(button(c, "+ فاصل"));
  await click(button(c, "+ بيت"));
  expect(kinds(c)).toEqual(["verse", "center", "break", "verse"]);
  const verse = rows(c)[0];
  const [sadr, ajuz] = verse.querySelectorAll("input");
  expect(sadr.getAttribute("aria-label")).toBe("صدر البيت 1");
  expect(ajuz.getAttribute("aria-label")).toBe("عجز البيت 1");
  expect(rows(c)[2].textContent).toContain("***");
});

test("a row has no up/down buttons; its handle moves it with the arrow keys; ✕ removes it", async () => {
  const c = await render(ID);
  expect(kinds(c)).toEqual(["center", "verse", "break"]);
  expect(c.querySelector('[aria-label*="للأعلى"], [aria-label*="للأسفل"]')).toBeNull();
  await press(handle(c, 2), "ArrowUp");
  expect(kinds(c)).toEqual(["verse", "center", "break"]);
  await press(handle(c, 1), "ArrowUp");
  expect(kinds(c)).toEqual(["verse", "center", "break"]);
  await press(handle(c, 1), "ArrowDown");
  expect(kinds(c)).toEqual(["center", "verse", "break"]);
  await click(rows(c)[2].querySelector('[aria-label="حذف السطر 3"]'));
  expect(kinds(c)).toEqual(["center", "verse"]);
});

// Dragging a row by its handle (owner, 2026-12-04), with a mouse or a finger.
// jsdom lays nothing out: each row is given a 50px-high box in list order.
const layOut = (c) => rows(c).forEach((row, i) => {
  row.getBoundingClientRect = () => ({ top: i * 50, bottom: i * 50 + 50, height: 50, left: 0, right: 300, width: 300 });
});
const pointer = (el, type, clientY) => act(async () => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientY, clientX: 10 });
  Object.defineProperty(e, "pointerId", { value: 1 });
  el.dispatchEvent(e);
});
const handle = (c, n) => c.querySelector(`[aria-label="اسحب لنقل السطر ${n}"]`);

test("a row is dragged by its handle to where the pointer is let go", async () => {
  const c = await render(ID);
  expect(kinds(c)).toEqual(["center", "verse", "break"]);
  layOut(c);
  const grip = handle(c, 1);
  await pointer(grip, "pointerdown", 25);
  expect(rows(c)[0].classList.contains("dragging")).toBe(true);
  await pointer(grip, "pointermove", 80);
  layOut(c);
  expect(kinds(c)).toEqual(["verse", "center", "break"]);
  await pointer(grip, "pointermove", 140);
  layOut(c);
  expect(kinds(c)).toEqual(["verse", "break", "center"]);
  await pointer(grip, "pointerup", 140);
  expect(c.querySelector(".line-row.dragging")).toBeNull();
  await pointer(grip, "pointermove", 0);
  expect(kinds(c)).toEqual(["verse", "break", "center"]);
});

test("a dragged row is saved in its new place", async () => {
  api.updateNasheed.mockImplementation(() => ok({ nasheed: STORED }));
  const c = await render(ID);
  layOut(c);
  const grip = handle(c, 3);
  await pointer(grip, "pointerdown", 125);
  await pointer(grip, "pointermove", 5);
  await pointer(grip, "pointerup", 5);
  expect(kinds(c)).toEqual(["break", "center", "verse"]);
  await save(c);
  expect(api.updateNasheed.mock.calls[0][1].lines.map((l) => l.kind)).toEqual(["break", "center", "verse"]);
});

test("each row's handle is named for its line", async () => {
  const c = await render(ID);
  expect(rows(c).map((r) => r.querySelector(".drag-handle").getAttribute("aria-label"))).toEqual(["اسحب لنقل السطر 1", "اسحب لنقل السطر 2", "اسحب لنقل السطر 3"]);
});

test("editing loads the stored lines into rows in order", async () => {
  const c = await render(ID);
  expect(c.querySelector("#title").value).toBe("أوقدت");
  expect(rows(c)[0].querySelector("input").value).toBe("الله الله");
  expect([...rows(c)[1].querySelectorAll("input")].map((i) => i.value)).toEqual(["أَوْقَدْتَ", "وَقُلْتَ"]);
});

test("an empty title shows the field error, focuses it, and sends nothing", async () => {
  const c = await render();
  const [sadr, ajuz] = rows(c)[0].querySelectorAll("input");
  await type(sadr, "صدر");
  await type(ajuz, "عجز");
  await save(c);
  expect(api.createNasheed).not.toHaveBeenCalled();
  expect(c.querySelector("[role=alert]").textContent).toBe("العنوان مطلوب");
  expect(document.activeElement).toBe(c.querySelector("#title"));
});

test("no line with text, or a verse missing a half, shows the error on that field and sends nothing", async () => {
  const c = await render();
  await type(c.querySelector("#title"), "نشيد");
  await save(c);
  expect(c.querySelector("[role=alert]").textContent).toBe("اكتب سطرًا واحدًا على الأقل");
  await type(rows(c)[0].querySelectorAll("input")[0], "صدر فقط");
  await save(c);
  expect(c.querySelector("[role=alert]").textContent).toBe("البيت 1 يحتاج الصدر والعجز");
  expect(document.activeElement).toBe(rows(c)[0].querySelectorAll("input")[1]);
  expect(api.createNasheed).not.toHaveBeenCalled();
});

test("save sends the trimmed title and lines (empty rows dropped) and opens the read page", async () => {
  api.createNasheed.mockImplementation(() => ok({ nasheed: { ...STORED, _id: "b".repeat(24) } }));
  const c = await render();
  await type(c.querySelector("#title"), "  نشيد جديد  ");
  const [sadr, ajuz] = rows(c)[0].querySelectorAll("input");
  await type(sadr, " صَدْرٌ ");
  await type(ajuz, "عَجُزٌ");
  await click(button(c, "+ سطر في الوسط"));
  await save(c);
  expect(api.createNasheed).toHaveBeenCalledWith({ title: "نشيد جديد", lines: [{ kind: "verse", sadr: "صَدْرٌ", ajuz: "عَجُزٌ" }] });
  expect(window.location.pathname).toBe(`/n/${"b".repeat(24)}`);
});

test("an edit sends the loaded updatedAt; a STALE answer keeps the typed text", async () => {
  api.updateNasheed.mockImplementation(() => fail(409, { code: "STALE", message: "تغيّرت الأنشودة في هذه الأثناء. أعد التحميل." }));
  window.history.replaceState(null, "", `/n/${ID}/edit`);
  const c = await render(ID);
  await type(c.querySelector("#title"), "عنوان آخر");
  await save(c);
  expect(api.updateNasheed).toHaveBeenCalledWith(ID, expect.objectContaining({ title: "عنوان آخر", updatedAt: STORED.updatedAt }));
  expect(c.querySelector("[role=alert]").textContent).toBe("تغيّرت الأنشودة في هذه الأثناء. أعد التحميل.");
  expect(c.querySelector("#title").value).toBe("عنوان آخر");
  expect(window.location.pathname).toBe(`/n/${ID}/edit`);
});

test("delete asks first, then goes to the list with «تراجع» for 8 seconds; تراجع restores and opens the nasheed", async () => {
  window.history.replaceState(null, "", `/n/${ID}/edit`);
  const confirm = jest.spyOn(window, "confirm");
  confirm.mockReturnValueOnce(false);
  api.deleteNasheed.mockImplementation(() => ok({ trashId: "t1" }));
  api.restoreNasheed.mockImplementation(() => ok({ id: ID }));
  const c = await render(ID);
  await click(button(c, "حذف الأنشودة"));
  expect(api.deleteNasheed).not.toHaveBeenCalled();

  confirm.mockReturnValueOnce(true);
  await click(button(c, "حذف الأنشودة"));
  expect(api.deleteNasheed).toHaveBeenCalledWith(ID);
  expect(window.location.pathname).toBe("/");
  expect(toastText()).toContain("نُقلت الأنشودة إلى سلة المحذوفات");
  const undo = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "تراجع");
  await click(undo);
  expect(api.restoreNasheed).toHaveBeenCalledWith("t1");
  expect(window.location.pathname).toBe(`/n/${ID}`);
  confirm.mockRestore();
});

// Owner, 2026-12-03: what was typed and not saved is kept on the device, so a
// session that ended (the save answers NASHEED_SIGNED_OUT and the site goes
// to the sign-in), a reload or a closed tab never loses it.
const notice = (c) => c.querySelector(".draft-note");

test("typed text is kept while typing and comes back after the screen closes, with a note and «بدء من جديد»", async () => {
  let c = await render();
  await type(c.querySelector("#title"), "مسودة");
  await type(rows(c)[0].querySelectorAll("input")[0], "صدر محفوظ");
  await click(button(c, "+ فاصل"));
  await unmountAll();

  c = await render();
  expect(c.querySelector("#title").value).toBe("مسودة");
  expect(rows(c)[0].querySelectorAll("input")[0].value).toBe("صدر محفوظ");
  expect(kinds(c)).toEqual(["verse", "break"]);
  expect(notice(c).textContent).toContain("لم يُحفظ");

  await click(button(c, "بدء من جديد"));
  expect(c.querySelector("#title").value).toBe("");
  expect(kinds(c)).toEqual(["verse"]);
  expect(notice(c)).toBeNull();
  await unmountAll();
  c = await render();
  expect(c.querySelector("#title").value).toBe("");
});

test("a save refused because the session ended keeps the draft; a save that succeeds removes it", async () => {
  api.createNasheed.mockImplementationOnce(() => fail(401, { code: "NASHEED_SIGNED_OUT", message: "انتهت الجلسة، سجّل الدخول من جديد" }));
  let c = await render();
  await type(c.querySelector("#title"), "قبل انتهاء الجلسة");
  await type(rows(c)[0].querySelectorAll("input")[0], "صدر");
  await type(rows(c)[0].querySelectorAll("input")[1], "عجز");
  await save(c);
  await unmountAll();

  api.createNasheed.mockImplementation(() => ok({ nasheed: { ...STORED, _id: "b".repeat(24) } }));
  c = await render();
  expect(c.querySelector("#title").value).toBe("قبل انتهاء الجلسة");
  await save(c);
  expect(api.createNasheed).toHaveBeenLastCalledWith({ title: "قبل انتهاء الجلسة", lines: [{ kind: "verse", sadr: "صدر", ajuz: "عجز" }] });
  await unmountAll();
  window.history.replaceState(null, "", "/new");
  c = await render();
  expect(c.querySelector("#title").value).toBe("");
  expect(notice(c)).toBeNull();
});

test("an edit's draft comes back only while the saved nasheed is still the version it started from", async () => {
  window.history.replaceState(null, "", `/n/${ID}/edit`);
  let c = await render(ID);
  await type(c.querySelector("#title"), "عنوان معدّل");
  await unmountAll();

  c = await render(ID);
  expect(c.querySelector("#title").value).toBe("عنوان معدّل");
  expect(notice(c)).not.toBeNull();
  await unmountAll();

  api.getPublic.mockImplementation(() => ok({ nasheed: { ...STORED, title: "تغيّر في مكان آخر", updatedAt: "2026-12-01T10:00:00.000Z" } }));
  c = await render(ID);
  expect(c.querySelector("#title").value).toBe("تغيّر في مكان آخر");
  expect(notice(c)).toBeNull();
});

test("a new nasheed's draft is not shown on an edit, and nothing is kept before anything is typed", async () => {
  let c = await render();
  await unmountAll();
  expect(window.localStorage.length).toBe(0);
  c = await render();
  await type(c.querySelector("#title"), "جديدة");
  await unmountAll();
  window.history.replaceState(null, "", `/n/${ID}/edit`);
  c = await render(ID);
  expect(c.querySelector("#title").value).toBe("أوقدت");
});

// ---- «التسجيل الصوتي» (owner, 2026-12-03): one recording per nasheed ----
// Since 2026-12-05: any audio or video file or a link of a known site, turned
// into MP3 on the server, optionally cut; a chosen file is seen and heard
// on the page before it is sent.
const WITH_AUDIO = { ...STORED, audio: { size: 3 * 1024 * 1024, updatedAt: STORED.updatedAt } };
const fileBox = (c) => c.querySelector(".audio-from-file");
const linkBox = (c) => c.querySelector(".audio-from-link");
const chooseFile = async (c, file) => {
  const input = c.querySelector("input[type=file]");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
};
const cutField = (box, which) => box.querySelector(`input[aria-label="${which === "from" ? "بداية المقطع" : "نهاية المقطع"}"]`);
const VIDEO = () => new File(["....ftypisom"], "حفلة المولد.mp4", { type: "video/mp4" });

test("«التسجيل الصوتي» shows on an edit, not on a new nasheed, and takes any audio or video file", async () => {
  let c = await render();
  expect(c.textContent).not.toContain("التسجيل الصوتي");
  await unmountAll();
  c = await render(ID);
  expect(c.textContent).toContain("التسجيل الصوتي");
  expect(c.textContent).toContain("لا يوجد تسجيل");
  expect(c.querySelector("input[type=file]").getAttribute("accept")).toBe("audio/*,video/*");
  expect(fileBox(c).textContent).toContain("رفع ملف صوت أو فيديو");
});

test("a chosen file is shown and played on the page first, and sent only with «تحويل وحفظ»", async () => {
  const NEW_AT = "2026-12-05T12:00:00.000Z";
  api.uploadAudio.mockImplementation(async (id, file, at, onProgress) => {
    onProgress(0.5);
    return { status: 200, ok: true, data: { ok: true, nasheed: { ...STORED, updatedAt: NEW_AT, audio: { size: 2 * 1024 * 1024, updatedAt: NEW_AT } } } };
  });
  api.updateNasheed.mockImplementation(() => ok({ nasheed: STORED }));
  const c = await render(ID);
  const file = VIDEO();
  await chooseFile(c, file);
  expect(api.uploadAudio).not.toHaveBeenCalled();
  expect(fileBox(c).textContent).toContain("حفلة المولد.mp4");
  expect(fileBox(c).querySelector("video")).not.toBeNull();
  await click(button(c, "تحويل وحفظ"));
  await flush();
  expect(api.uploadAudio).toHaveBeenCalledWith(ID, file, STORED.updatedAt, expect.any(Function), { from: "", to: "" });
  expect(c.textContent).toContain("2.0 ميغابايت");
  expect(c.querySelector(".audio-current audio").getAttribute("src")).toBe(`/api/nasheed/public/${ID}/audio?v=${Date.parse(NEW_AT)}`);
  expect(fileBox(c).querySelector("video")).toBeNull();
  await save(c);
  expect(api.updateNasheed.mock.calls[0][1].updatedAt).toBe(NEW_AT);
});

test("an audio file plays in an audio player; «إلغاء» puts the file back without sending it", async () => {
  const c = await render(ID);
  await chooseFile(c, new File(["ID3"], "a.mp3", { type: "audio/mpeg" }));
  expect(fileBox(c).querySelector("audio")).not.toBeNull();
  await click(button(c, "إلغاء"));
  expect(fileBox(c).querySelector("audio")).toBeNull();
  expect(fileBox(c).textContent).toContain("رفع ملف صوت أو فيديو");
  expect(api.uploadAudio).not.toHaveBeenCalled();
});

test("cutting a file: times typed or taken from where it is playing, its length shown, sent with the file", async () => {
  api.uploadAudio.mockImplementation(() => ok({ nasheed: WITH_AUDIO }));
  const c = await render(ID);
  await chooseFile(c, VIDEO());
  const media = fileBox(c).querySelector("video");
  Object.defineProperty(media, "currentTime", { value: 700.6, configurable: true, writable: true });
  await click(button(c, "البداية من هنا"));
  expect(cutField(fileBox(c), "from").value).toBe("11:40");
  await type(cutField(fileBox(c), "to"), "17:05");
  expect(fileBox(c).textContent).toContain("المدة 5:25");
  await click(button(c, "تحويل وحفظ"));
  await flush();
  expect(api.uploadAudio.mock.calls[0][4]).toEqual({ from: "11:40", to: "17:05" });
});

test("a wrong cut says so and sends nothing", async () => {
  const c = await render(ID);
  await chooseFile(c, VIDEO());
  await type(cutField(fileBox(c), "from"), "2:00");
  await type(cutField(fileBox(c), "to"), "1:00");
  expect(fileBox(c).textContent).toContain("«إلى» يجب أن يكون بعد «من»");
  await type(cutField(fileBox(c), "to"), "1:7x");
  expect(fileBox(c).textContent).toContain("اكتب الوقت هكذا: 1:30 أو 1:02:03");
  await click(button(c, "تحويل وحفظ"));
  expect(api.uploadAudio).not.toHaveBeenCalled();
});

test("while it uploads and converts the screen says so; a refusal shows the message and keeps the file and the old recording", async () => {
  api.getPublic.mockImplementation(() => ok({ nasheed: WITH_AUDIO }));
  let finish;
  let progress;
  api.uploadAudio.mockImplementation((id, file, at, onProgress) => { progress = onProgress; return new Promise((r) => { finish = r; }); });
  const c = await render(ID);
  await chooseFile(c, VIDEO());
  await click(button(c, "تحويل وحفظ"));
  await act(async () => { progress(0.4); });
  expect(c.querySelector(".audio-field [role=status]").textContent).toBe("جارٍ الرفع… 40%");
  await act(async () => { progress(1); });
  expect(c.querySelector(".audio-field [role=status]").textContent).toBe("جارٍ التحويل… قد يستغرق بضع دقائق");
  await act(async () => { finish({ status: 400, ok: false, data: { ok: false, code: "NO_SOUND", message: "لا يوجد صوت في هذا الملف." } }); });
  await flush();
  expect(c.querySelector(".audio-field [role=alert]").textContent).toBe("لا يوجد صوت في هذا الملف.");
  expect(fileBox(c).textContent).toContain("حفلة المولد.mp4");
  expect(c.textContent).toContain("3.0 ميغابايت");
});

test("«حذف التسجيل» asks first, then removes it with the nasheed's version", async () => {
  api.getPublic.mockImplementation(() => ok({ nasheed: WITH_AUDIO }));
  api.removeAudio.mockImplementation(() => ok({ nasheed: { ...STORED, updatedAt: "2026-12-03T13:00:00.000Z", audio: null } }));
  const confirm = jest.spyOn(window, "confirm");
  const c = await render(ID);
  confirm.mockReturnValueOnce(false);
  await click(button(c, "حذف التسجيل"));
  expect(api.removeAudio).not.toHaveBeenCalled();
  confirm.mockReturnValueOnce(true);
  await click(button(c, "حذف التسجيل"));
  await flush();
  expect(api.removeAudio).toHaveBeenCalledWith(ID, STORED.updatedAt);
  expect(c.textContent).toContain("لا يوجد تسجيل");
  confirm.mockRestore();
});

// ---- A recording from a link (YouTube 2026-12-04, the other sites 2026-12-05) ----
const LINK = "https://www.facebook.com/watch?v=123";
const linkInput = (c) => linkBox(c).querySelector('input[aria-label="رابط فيديو"]');

test("the link box names the sites it takes", async () => {
  const c = await render(ID);
  for (const site of ["YouTube", "فيسبوك", "إنستغرام", "تيك توك", "SoundCloud", "X", "Vimeo"]) expect(linkBox(c).textContent).toContain(site);
});

test("a link is converted with the nasheed's version and the cut: a status while it runs, then the recording", async () => {
  const NEW_AT = "2026-12-05T12:00:00.000Z";
  let finish;
  api.audioFromLink.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const c = await render(ID);
  expect(button(c, "تحويل إلى MP3").disabled).toBe(true);
  await type(linkInput(c), LINK);
  await type(cutField(linkBox(c), "from"), "0:30");
  await click(button(c, "تحويل إلى MP3"));
  expect(api.audioFromLink).toHaveBeenCalledWith(ID, LINK, STORED.updatedAt, { from: "0:30", to: "" });
  expect(c.querySelector(".audio-field [role=status]").textContent).toBe("جارٍ التنزيل والتحويل… قد يستغرق بضع دقائق");
  expect(button(c, "تحويل إلى MP3").disabled).toBe(true);
  await act(async () => { finish({ status: 200, ok: true, data: { ok: true, nasheed: { ...STORED, updatedAt: NEW_AT, audio: { size: 4 * 1024 * 1024, updatedAt: NEW_AT } } } }); });
  await flush();
  expect(c.textContent).toContain("4.0 ميغابايت");
  expect(linkInput(c).value).toBe("");
  expect(cutField(linkBox(c), "from").value).toBe("");
  expect(c.querySelector(".audio-field [role=status]")).toBeNull();
});

test("a refused link shows the server's message and keeps the link", async () => {
  api.audioFromLink.mockImplementation(() => fail(503, { code: "SITE_BLOCKED", message: "رفض الموقع التنزيل من الخادم الآن." }));
  const c = await render(ID);
  await type(linkInput(c), LINK);
  await click(button(c, "تحويل إلى MP3"));
  await flush();
  expect(c.querySelector(".audio-field [role=alert]").textContent).toBe("رفض الموقع التنزيل من الخادم الآن.");
  expect(linkInput(c).value).toBe(LINK);
  expect(c.textContent).toContain("لا يوجد تسجيل");
});

// ---- «دمج مع أناشيد أخرى» (owner, 2026-12-05) ----
test("an edit offers «دمج مع أناشيد أخرى» to whoever may also delete, opening the merge with this nasheed", async () => {
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.edit", "nasheeds.delete"] } }));
  let c = await render(ID);
  const link = [...c.querySelectorAll("a")].find((a) => a.textContent === "دمج مع أناشيد أخرى");
  expect(link.getAttribute("href")).toBe(`/merge?first=${ID}`);
  await unmountAll();
  api.getMe.mockImplementation(() => ok({ user: { name: "منشد", permissions: ["nasheeds.edit"] } }));
  c = await render(ID);
  expect(c.textContent).not.toContain("دمج مع أناشيد أخرى");
});
