// The times of a cut (owner, 2026-12-05), read like the server reads them.
import { parseTime, clock, checkCut, BAD_TIME, BAD_CUT } from "./audioTime";

test("parseTime reads seconds, m:ss and h:mm:ss; empty is no time; anything else is NaN", () => {
  expect(parseTime("")).toBeNull();
  expect(parseTime("45")).toBe(45);
  expect(parseTime("11:40")).toBe(700);
  expect(parseTime("1:02:03")).toBe(3723);
  expect(parseTime("٢:٣٠")).toBe(150);
  for (const bad of ["1:60", "abc", "1:2:3:4", "-5", "1.5", ":30", "1:"]) expect(parseTime(bad)).toBeNaN();
});

test("clock writes m:ss under an hour and h:mm:ss over it", () => {
  expect(clock(0)).toBe("0:00");
  expect(clock(700.6)).toBe("11:40");
  expect(clock(3723)).toBe("1:02:03");
});

test("checkCut gives the length, or what is wrong", () => {
  expect(checkCut({ from: "", to: "" })).toEqual({ length: null });
  expect(checkCut({ from: "1:00", to: "" })).toEqual({ length: null });
  expect(checkCut({ from: "", to: "1:30" })).toEqual({ length: 90 });
  expect(checkCut({ from: "11:40", to: "17:05" })).toEqual({ length: 325 });
  expect(checkCut({ from: "2:00", to: "1:00" })).toEqual({ error: BAD_CUT });
  expect(checkCut({ from: "x", to: "" })).toEqual({ error: BAD_TIME });
});
