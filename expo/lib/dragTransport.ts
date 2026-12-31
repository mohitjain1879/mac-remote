import type { PointerCommand } from "./pointer";

type Request = (path: string, method: "GET" | "POST", body?: object, signal?: AbortSignal) => Promise<unknown>;
type Send = (command: PointerCommand, signal?: AbortSignal) => Promise<void>;

/** Mac-issued, single-use tickets make an end safe even if it overtakes a timed-out start. */
export function createDragTransport(request: Request, ordinary: Send): Send {
  const tickets = new Map<string, string>();
  const ended = new Set<string>();
  return async (command, signal) => {
    if (!("session" in command)) return ordinary(command, signal);
    const id = command.session;
    if (command.kind === "drag-end") {
      ended.add(id);
      if (ended.size > 64) ended.delete(ended.values().next().value!);
    }
    if (command.kind === "drag-start") {
      const result = await request("pointer/drag-session", "GET", undefined, signal);
      if (!result || typeof result !== "object" || !("session" in result) || typeof result.session !== "string" || !/^[0-9a-f]{32}$/.test(result.session)) {
        throw new Error("The Mac did not provide a drag session");
      }
      const session = result.session;
      tickets.set(id, session);
      if (ended.has(id) || signal?.aborted) {
        await request("pointer/drag-end", "POST", { session, seq: command.seq + 1 });
        tickets.delete(id);
        return;
      }
    }
    const session = tickets.get(id);
    if (!session) return; // No start was delivered, so no button can be held.
    await request(`pointer/${command.kind}`, "POST", {
      session, seq: command.seq,
      ...(command.kind === "drag-move" ? { dx: command.dx, dy: command.dy } : {}),
    }, signal);
    if (command.kind === "drag-end") tickets.delete(id);
  };
}
