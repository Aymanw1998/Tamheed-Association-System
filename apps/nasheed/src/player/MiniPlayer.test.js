// The player bar at the bottom (owner, 2026-12-03): hidden until something
// plays; the title opens the nasheed; play/pause, previous, next.
import { act } from "react";
import { PlayerProvider, usePlayer, itemFor } from "./PlayerProvider.jsx";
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
  await click(c.querySelector("[aria-label='إيقاف مؤقت']"));
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  await flush();
  expect(c.querySelector("[aria-label='تشغيل'] svg")).not.toBeNull();
  await click(c.querySelector("[aria-label='إغلاق المشغّل']"));
  expect(c.querySelector(".mini-player")).toBeNull();
});

// Owner, 2026-12-04: in the right-to-left page the times sat on the wrong ends
// of the bar and ⏮/⏭ pointed against their side. The bar and the buttons now
// run left to right like any player, on lines of their own, and are larger.
test("the seek bar and the buttons run left to right, each on its own line", async () => {
  const B = { ...A, _id: "b".repeat(24), title: "طلع البدر" };
  const c = await mount(<PlayerProvider><Probe /><MiniPlayer /></PlayerProvider>);
  await act(async () => { await player.playList([itemFor(A), itemFor(B)], 0); });
  const seek = c.querySelector(".mini-seek");
  const controls = c.querySelector(".mini-controls");
  expect(seek.getAttribute("dir")).toBe("ltr");
  expect(controls.getAttribute("dir")).toBe("ltr");
  expect(seek.querySelector("input[type=range]")).not.toBeNull();
  const labels = [...controls.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
  expect([labels[0], labels[2]]).toEqual(["السابق", "التالي"]);
  expect(controls.querySelector(".mini-play")).not.toBeNull();
});
