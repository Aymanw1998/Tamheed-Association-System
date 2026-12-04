// The player bar at the bottom (owner, 2026-12-03): hidden until something
// plays; the title opens the nasheed; play/pause, previous, next.
import { act } from "react";
import { PlayerProvider, usePlayer } from "./PlayerProvider.jsx";
import MiniPlayer from "./MiniPlayer.jsx";
import { mount, unmountAll, flush, button, click } from "../testUtils";

const A = { _id: "a".repeat(24), title: "أوقدت", lines: [], audio: { size: 1, updatedAt: "2026-12-03T10:00:00.000Z" } };
let player;
function Probe() { player = usePlayer(); return null; }

beforeEach(() => {
  jest.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function play() { this.dispatchEvent(new Event("play")); return Promise.resolve(); });
  jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function pause() { this.dispatchEvent(new Event("pause")); });
});
afterEach(async () => { await unmountAll(); jest.restoreAllMocks(); });

test("the bar shows only while something is loaded, with the title linking to the nasheed", async () => {
  const c = await mount(<PlayerProvider><Probe /><MiniPlayer /></PlayerProvider>);
  expect(c.querySelector(".mini-player")).toBeNull();
  await act(async () => { await player.playOne(A); });
  expect(c.querySelector(".mini-player a").getAttribute("href")).toBe(`/n/${A._id}`);
  expect(c.querySelector(".mini-player a").textContent).toBe("أوقدت");
  await click(button(c, "⏸"));
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  await flush();
  expect(button(c, "▶")).toBeDefined();
  await click(c.querySelector("[aria-label='إغلاق المشغّل']"));
  expect(c.querySelector(".mini-player")).toBeNull();
});
