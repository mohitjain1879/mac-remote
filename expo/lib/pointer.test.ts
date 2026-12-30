import { describe, expect, test } from "bun:test";
import { PointerQueue, type PointerCommand } from "./pointer";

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
