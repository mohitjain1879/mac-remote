import { describe, expect, test } from "bun:test";
import { clampSensitivity, PointerQueue, type PointerCommand, sensitivityAt, swipeDirection, textEdit, TwoFingers, ZoomTracker } from "./pointer";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

describe("ordered pointer commands", () => {
  test("movement is coalesced and flushed before a click", async () => {
    const sent: PointerCommand[] = [];
    const q = new PointerQueue(async (cmd) => { sent.push(cmd); }, () => {});
    q.move(10, 4); q.move(5, -2); q.click("double");
    await tick();
    expect(sent).toEqual([{ kind: "move", dx: 15, dy: 2 }, { kind: "double" }]);
    q.dispose();
  });
  test("movement after a click cannot overtake it; only one request runs", async () => {
    const sent: PointerCommand[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let running = 0, peak = 0;
    const q = new PointerQueue(async (cmd) => {
      peak = Math.max(peak, ++running); sent.push(cmd);
      if (sent.length === 1) await gate;
      running--;
    }, () => {});
    q.click("left"); q.move(2, 3); q.click("right"); q.move(-1, 4);
    release(); await tick();
    expect(sent).toEqual([{ kind: "left" }, { kind: "move", dx: 2, dy: 3 }, { kind: "right" }, { kind: "move", dx: -1, dy: 4 }]);
    expect(peak).toBe(1); q.dispose();
  });
  test("a failed click is never replayed and pending input is cleared", async () => {
    const sent: PointerCommand[] = [], errors: unknown[] = [];
    const q = new PointerQueue(async (cmd) => { sent.push(cmd); throw new Error("timeout"); }, (e) => errors.push(e));
    q.click("double"); q.click("left"); await tick();
    expect(sent).toEqual([{ kind: "double" }]); expect(errors).toHaveLength(1); q.dispose();
  });
  test("leaving aborts in-flight input and discards unsent movement", async () => {
    const sent: PointerCommand[] = []; let signal!: AbortSignal;
    const q = new PointerQueue(async (cmd, s) => { sent.push(cmd); signal = s; await new Promise<void>((r) => s.addEventListener("abort", () => r())); }, () => {});
    q.click("left"); q.move(10, 20); q.dispose(); await tick();
    expect(signal.aborted).toBe(true); expect(sent).toEqual([{ kind: "left" }]);
  });
  test("movement stays finite and bounded", async () => {
    const sent: PointerCommand[] = [];
    const q = new PointerQueue(async (cmd) => { sent.push(cmd); }, () => {});
    q.move(NaN, 10); q.move(3000, -3000); q.move(100, -100); q.click("right"); await tick();
    expect(sent[0]).toEqual({ kind: "move", dx: 2048, dy: -2048 }); q.dispose();
  });
});

describe("cursor speed", () => {
  test("the slider runs from half speed to three times, in quarter steps", () => {
    expect(sensitivityAt(0)).toBe(0.5);
    expect(sensitivityAt(1)).toBe(3);
    expect(sensitivityAt(0.2)).toBe(1);
    expect(sensitivityAt(-4)).toBe(0.5);
    expect(clampSensitivity(1.3)).toBe(1.25);
    expect(clampSensitivity(NaN)).toBe(1);
  });
});

describe("pinch to zoom", () => {
  test("spreading zooms in and pinching zooms out, one step per 1.25x", () => {
    const zoom = new ZoomTracker();
    expect(zoom.update(1.1)).toBe(0);
    expect(zoom.update(1.2)).toBe(1);
    zoom.reset();
    expect(zoom.update(0.79)).toBe(-1);
    expect(zoom.update(1)).toBe(0);
    expect(zoom.update(0)).toBe(0);
  });
});

describe("two and three fingers", () => {
  test("two fingers scroll or zoom, never both in one touch", () => {
    const two = new TwoFingers();
    expect(two.moved(0, 5)).toBe(false);
    expect(two.spread(1.05)).toBe(false);
    expect(two.moved(0, 20)).toBe(true);
    expect(two.spread(1.6)).toBe(false);
    two.reset();
    expect(two.spread(0.8)).toBe(true);
    expect(two.moved(0, 80)).toBe(false);
  });
  test("three fingers swipe up, left or right; short or downward swipes do nothing", () => {
    expect(swipeDirection(0, -60)).toBe("swipeup");
    expect(swipeDirection(-60, 10)).toBe("swipeleft");
    expect(swipeDirection(60, -10)).toBe("swiperight");
    expect(swipeDirection(0, 60)).toBeNull();
    expect(swipeDirection(20, -20)).toBeNull();
  });
  test("scrolling is coalesced, kept apart from cursor movement and in order", async () => {
    const sent: PointerCommand[] = [];
    const q = new PointerQueue(async (cmd) => { sent.push(cmd); }, () => {});
    q.move(4, 4); q.scroll(0, -10); q.scroll(0, -6); q.click("swipeup");
    await tick();
    expect(sent).toEqual([{ kind: "move", dx: 4, dy: 4 }, { kind: "scroll", dx: 0, dy: -16 }, { kind: "swipeup" }]);
    q.dispose();
  });
});

describe("typing", () => {
  test("typed and deleted characters become deletions followed by new text", () => {
    expect(textEdit("", "h")).toEqual({ backspaces: 0, text: "h" });
    expect(textEdit("hello", "hell")).toEqual({ backspaces: 1, text: "" });
    expect(textEdit("teh", "the")).toEqual({ backspaces: 2, text: "he" });
    expect(textEdit("a😀", "a")).toEqual({ backspaces: 1, text: "" });
  });
  test("typing stays in order and waiting edits fold together", async () => {
    const sent: PointerCommand[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const q = new PointerQueue(async (cmd) => { sent.push(cmd); if (sent.length === 1) await gate; }, () => {});
    q.type(0, "h"); q.type(0, "i"); q.type(0, "!"); q.type(1, ""); q.type(3, "x"); q.click("left");
    release(); await tick();
    expect(sent).toEqual([
      { kind: "type", backspaces: 0, text: "h" },
      { kind: "type", backspaces: 2, text: "x" },
      { kind: "left" },
    ]);
    q.dispose();
  });
  test("failed typing is never sent again", async () => {
    const sent: PointerCommand[] = [];
    const q = new PointerQueue(async (cmd) => { sent.push(cmd); throw new Error("timeout"); }, () => {});
    q.type(0, "secret"); await tick(); q.move(1, 1); await tick();
    expect(sent.filter((c) => c.kind === "type")).toHaveLength(1);
    q.dispose();
  });
});
