// The player (owner, 2026-12-03): one <audio> for the whole site, the next
// nasheed by itself, the lock screen's title and buttons (Media Session).
import { act } from "react";
import { PlayerProvider, usePlayer, itemFor } from "./PlayerProvider.jsx";
import { mount, unmountAll, flush } from "../testUtils";

const nasheed = (id, audio = { size: 10, updatedAt: "2026-12-03T10:00:00.000Z" }) => ({ _id: id.repeat(24), title: `أنشودة ${id}`, lines: [], updatedAt: "x", audio });
const A = nasheed("a");
const B = nasheed("b", null);
const C = nasheed("c");

let player;
function Probe() { player = usePlayer(); return null; }

let handlers;
beforeEach(() => {
  jest.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function play() { this.dispatchEvent(new Event("play")); return Promise.resolve(); });
  jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function pause() { this.dispatchEvent(new Event("pause")); });
  handlers = {};
  navigator.mediaSession = { metadata: null, setActionHandler: jest.fn((name, fn) => { handlers[name] = fn; }) };
  global.MediaMetadata = function MediaMetadata(init) { Object.assign(this, init); };
});
afterEach(async () => { await unmountAll(); jest.restoreAllMocks(); delete navigator.mediaSession; delete global.MediaMetadata; });

const render = async (props = {}) => {
  const c = await mount(<PlayerProvider {...props}><Probe /></PlayerProvider>);
  return { c, audio: c.querySelector("audio") };
};

test("playList sets the source of the one audio element and plays", async () => {
  const { c, audio } = await render();
  await act(async () => { await player.playList([itemFor(A), itemFor(B), itemFor(C)], 0); });
  expect(c.querySelectorAll("audio")).toHaveLength(1);
  expect(audio.getAttribute("src")).toBe(`/api/nasheed/public/${A._id}/audio?v=${Date.parse(A.audio.updatedAt)}`);
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  expect(player.playing).toBe(true);
  expect(player.current.id).toBe(A._id);
});

test("the end of a nasheed plays the next playable one on the same element", async () => {
  const { c, audio } = await render();
  await act(async () => { await player.playList([itemFor(A), itemFor(B), itemFor(C)], 0); });
  await act(async () => { audio.dispatchEvent(new Event("ended")); });
  await flush();
  expect(c.querySelector("audio")).toBe(audio);
  expect(player.current.id).toBe(C._id);
  expect(audio.getAttribute("src")).toContain(C._id);
  await act(async () => { audio.dispatchEvent(new Event("ended")); });
  await flush();
  expect(player.playing).toBe(false);
});

test("the lock screen gets the title and next / previous / play / pause", async () => {
  await render();
  await act(async () => { await player.playList([itemFor(A), itemFor(C)], 0); });
  expect(navigator.mediaSession.metadata.title).toBe(A.title);
  expect(navigator.mediaSession.metadata.artwork[0].src).toBe("/icons/icon-512-v2.png");
  for (const name of ["play", "pause", "nexttrack", "previoustrack"]) expect(typeof handlers[name]).toBe("function");
  await act(async () => { handlers.nexttrack(); });
  await flush();
  expect(player.current.id).toBe(C._id);
  await act(async () => { handlers.previoustrack(); });
  await flush();
  expect(player.current.id).toBe(A._id);
});

test("a recording that cannot play shows «تعذّر تشغيل التسجيل» and the site keeps working", async () => {
  const { audio } = await render();
  await act(async () => { await player.playOne(A); });
  await act(async () => { audio.dispatchEvent(new Event("error")); });
  expect(player.error).toBe("تعذّر تشغيل التسجيل");
  expect(player.playing).toBe(false);
});

test("a source the provider is given (a download on the phone) is used instead of the network", async () => {
  const resolveSource = jest.fn(async () => "blob:offline-a");
  const { audio } = await render({ resolveSource });
  await act(async () => { await player.playOne(A); });
  expect(resolveSource).toHaveBeenCalledWith(A);
  expect(audio.getAttribute("src")).toBe("blob:offline-a");
});

// An iPhone lets an element play only from a tap; the source is looked up on
// the device first (a download), so the tap itself starts the element once.
test("the first tap starts the element at once, before the source is looked up", async () => {
  let release;
  const resolveSource = jest.fn(() => new Promise((r) => { release = r; }));
  await render({ resolveSource });
  let pending;
  act(() => { pending = player.playOne(A); });
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  await act(async () => { release("blob:a"); await pending; });
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
});
