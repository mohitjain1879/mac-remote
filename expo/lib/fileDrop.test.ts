import { describe, expect, test } from "bun:test";
import { describeOutcome, describeProgress, DropError, failureForStatus, sendFiles } from "./fileDrop";

const f = (name: string, size: number | null = 10) => ({ name, size });
const run = (files: ReturnType<typeof f>[], upload: (name: string, signal: AbortSignal) => Promise<number>, opts: { free?: () => Promise<number>; controller?: AbortController } = {}) => {
  const order: string[] = [];
  const controller = opts.controller ?? new AbortController();
  return sendFiles(files, {
    free: opts.free ?? (async () => 1e9), signal: controller.signal, onProgress: () => {},
    upload: (file, _p, signal) => { order.push(file.name); return upload(file.name, signal); },
  }).then((outcome) => ({ outcome, order }));
};

describe("sending files to the Mac", () => {
  test("files go one after another, in the order picked", async () => {
    let active = 0, most = 0;
    const { outcome, order } = await run([f("a"), f("b"), f("c")], async () => { most = Math.max(most, ++active); await Promise.resolve(); active--; return 200; });
    expect(order).toEqual(["a", "b", "c"]); expect(most).toBe(1);
    expect(outcome).toEqual({ sent: 3, total: 3, failed: [] });
    expect(describeOutcome(outcome)).toBe("3 files sent to Desktop/remote-media");
  });
  test("an unreachable Mac sends nothing and queues nothing", async () => {
    const { outcome, order } = await run([f("a"), f("b")], async () => 200, { free: async () => { throw new DropError("unreachable"); } });
    expect(order).toEqual([]); expect(outcome.sent).toBe(0);
    expect(outcome.failed.map((x) => x.reason)).toEqual(["unreachable", "unreachable"]);
    expect(describeOutcome(outcome)).toBe("No files sent. Mac not reachable");
  });
  test("the Mac dropping out mid-transfer stops the rest and names what did not arrive", async () => {
    const { outcome, order } = await run([f("a"), f("b"), f("c")], async (name) => { if (name === "b") throw new Error("network"); return 200; });
    expect(order).toEqual(["a", "b"]);
    expect(outcome.failed).toEqual([{ name: "b", reason: "unreachable" }, { name: "c", reason: "unreachable" }]);
    expect(describeOutcome(outcome)).toBe("1 of 3 files sent. Mac not reachable");
  });
  test("a file that does not fit is skipped; smaller ones still go", async () => {
    const { outcome, order } = await run([f("big", 500), f("small", 40), f("also", 70)], async () => 200, { free: async () => 100 });
    expect(order).toEqual(["small"]);
    expect(outcome.failed).toEqual([{ name: "big", reason: "space" }, { name: "also", reason: "space" }]);
    const full = await run([f("a", null), f("b")], async (name) => (name === "a" ? 507 : 200));
    expect(full.order).toEqual(["a", "b"]); expect(full.outcome.sent).toBe(1);
  });
  test("cancel stops the current file and sends no more", async () => {
    const controller = new AbortController();
    const { outcome, order } = await run([f("a"), f("b"), f("c")], async (name) => {
      if (name === "b") { controller.abort(); throw new Error("aborted"); }
      return 200;
    }, { controller });
    expect(order).toEqual(["a", "b"]);
    expect(outcome.failed.map((x) => x.reason)).toEqual(["canceled", "canceled"]);
    expect(describeOutcome(outcome)).toBe("1 of 3 files sent. Canceled");
  });
  test("answers from the Mac map to plain reasons", () => {
    expect([200, 401, 403, 404, 507, 500, 0].map(failureForStatus)).toEqual([null, "badcode", "folder", "unsupported", "space", "failed", "unreachable"]);
    expect(describeProgress(1, 5, 0.4)).toBe("2 of 5 · 40%");
    expect(describeOutcome({ sent: 1, total: 1, failed: [] })).toBe("1 file sent to Desktop/remote-media");
  });
});
