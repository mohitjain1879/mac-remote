import { describe, expect, test } from "bun:test";
import { SelectionTouch } from "./selection";

describe("hold then drag selection", () => {
  test("quick tap and stationary long hold have different release actions", () => {
    const t = new SelectionTouch(); t.begin(0);
    expect(t.end(100, false)).toBe("tap");
    t.begin(0); expect(t.end(500, false)).toBe("tap");
    t.begin(0); t.arm(800); expect(t.end(800, false)).toBe("right");
  });
  test("a release reported late is still a tap unless the hold was seen while the finger was down", () => {
    const t = new SelectionTouch(); t.begin(0); t.ready(400, true);
    expect(t.end(2000, false)).toBe("tap");
    t.begin(0); t.arm(799); expect(t.mode).toBe("pending"); expect(t.end(900, false)).toBe("tap");
  });
  test("an armed right-click still becomes a selection when the finger moves", () => {
    const t = new SelectionTouch(); t.begin(0); t.ready(400, true); t.arm(800); expect(t.mode).toBe("armed");
    expect(t.update(10, 0, 900, true)).toEqual({ mode: "drag", start: true, dx: 10, dy: 0 });
    expect(t.end(5000, false)).toBe("release");
  });
  test("400ms hold prepares selection but sends no mouse down or right-click", () => {
    const t = new SelectionTouch(); t.begin(0); t.ready(399, true);
    expect(t.mode).toBe("pending"); t.ready(400, true); expect(t.mode).toBe("ready");
    expect(t.update(3, 2, 800, true)).toBeNull(); expect(t.mode).toBe("ready");
  });
  test("hold then move starts once, tracks deltas, and lift only releases", () => {
    const t = new SelectionTouch(); t.begin(0);
    expect(t.update(6, 0, 400, true)).toEqual({ mode: "drag", start: true, dx: 6, dy: 0 });
    expect(t.update(16, 2, 1000, true)).toEqual({ mode: "drag", start: false, dx: 10, dy: 2 });
    expect(t.end(1200, false)).toBe("release"); expect(t.end(1300, false)).toBeNull();
  });
  test("a very long hold can still drag without a right-click first", () => {
    const t = new SelectionTouch(); t.begin(0); t.ready(400, true);
    expect(t.update(10, 0, 4000, true)?.mode).toBe("drag"); expect(t.end(4200, false)).toBe("release");
  });
  test("immediate movement never becomes selection just by taking longer", () => {
    const t = new SelectionTouch(); t.begin(0);
    expect(t.update(10, 0, 100, true)?.mode).toBe("move"); t.ready(500, true);
    expect(t.update(20, 0, 1000, true)?.mode).toBe("move"); expect(t.end(1100, false)).toBeNull();
  });
  test("cancel and additional fingers release selection but produce no click", () => {
    const t = new SelectionTouch(); t.begin(0); t.update(10, 0, 400, true);
    expect(t.cancel()).toBe(true); expect(t.update(20, 0, 500, true)).toBeNull(); expect(t.end(600, false)).toBeNull();
    t.begin(0); expect(t.end(100, true)).toBeNull();
  });
  test("older helpers still move and right-click, never start selection", () => {
    const t = new SelectionTouch(); t.begin(0); t.ready(500, false); expect(t.mode).toBe("pending");
    expect(t.update(10, 0, 800, false)?.mode).toBe("move"); expect(t.end(1000, false)).toBeNull();
    t.begin(0); t.arm(800); expect(t.end(900, false)).toBe("right");
  });
});
