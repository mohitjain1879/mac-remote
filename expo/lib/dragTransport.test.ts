import { describe, expect, test } from "bun:test";
import { createDragTransport } from "./dragTransport";
import { PointerQueue, type PointerCommand } from "./pointer";
const ticket = "a".repeat(32);

describe("single-use drag transport", () => {
  test("start obtains a ticket and all drag traffic uses it, not the phone's local ID", async () => {
    const calls: { path: string; body?: object }[] = [];
    const send = createDragTransport(async (path, _, body) => { calls.push({ path, body }); return { session: ticket }; }, async () => {});
    await send({ kind: "drag-start", session: "local", seq: 1 });
    await send({ kind: "drag-move", session: "local", seq: 2, dx: 7, dy: 3 });
    await send({ kind: "drag-end", session: "local", seq: 3 });
    expect(calls).toEqual([
      { path: "pointer/drag-session", body: undefined },
      { path: "pointer/drag-start", body: { session: ticket, seq: 1 } },
      { path: "pointer/drag-move", body: { session: ticket, seq: 2, dx: 7, dy: 3 } },
      { path: "pointer/drag-end", body: { session: ticket, seq: 3 } },
    ]);
  });
  test("leaving while ticket delivery is delayed invalidates it without pressing down", async () => {
    const calls: string[] = []; let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const send = createDragTransport(async (path) => { calls.push(path); if (path.endsWith("session")) await gate; return { session: ticket }; }, async () => {});
    const start = send({ kind: "drag-start", session: "local", seq: 1 });
    await send({ kind: "drag-end", session: "local", seq: 2 }); release(); await start;
    expect(calls).toEqual(["pointer/drag-session", "pointer/drag-end"]);
  });
  test("a lost mouse-down acknowledgement still releases the known ticket, with no replay", async () => {
    const calls: { path: string; body?: object }[] = [];
    const send = createDragTransport(async (path, _, body) => {
      calls.push({ path, body }); if (path.endsWith("drag-start")) throw Error("timeout"); return { session: ticket };
    }, async () => {});
    const q = new PointerQueue((c,s) => send(c,s), () => {}); q.startDrag(); q.drag(10, 1);
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.map((c) => c.path)).toEqual(["pointer/drag-session", "pointer/drag-start", "pointer/drag-end"]);
    expect(calls[2].body).toMatchObject({ session: ticket }); q.dispose();
  });
  test("canceled input after ticket arrival sends end instead of start", async () => {
    const paths: string[] = []; const controller = new AbortController();
    const send = createDragTransport(async (path) => { paths.push(path); controller.abort(); return { session: ticket }; }, async () => {});
    await send({ kind: "drag-start", session: "local", seq: 1 }, controller.signal);
    expect(paths).toEqual(["pointer/drag-session", "pointer/drag-end"]);
  });
  test("ordinary commands are unchanged and invalid tickets cannot press the mouse", async () => {
    const commands: PointerCommand[] = []; const paths: string[] = [];
    const send = createDragTransport(async (path) => { paths.push(path); return { session: "bad" }; }, async (c) => { commands.push(c); });
    await send({ kind: "left" }); expect(commands).toEqual([{ kind: "left" }]);
    await expect(send({ kind: "drag-start", session: "local", seq: 1 })).rejects.toThrow();
    expect(paths).toEqual(["pointer/drag-session"]);
  });
});
