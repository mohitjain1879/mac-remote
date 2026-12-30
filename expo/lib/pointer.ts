/** Rules shared by touch gestures, the ordered sender, and their tests. */
export const TAP_DISTANCE = 6;
export const DOUBLE_TAP_MS = 280;
export const HOLD_MS = 500;
export const POINTER_INTERVAL_MS = 24;
const MAX_DELTA = 2048;
const MAX_QUEUE = 32;

export type PointerClick = "left" | "double" | "right";
export type PointerCommand = { kind: "move"; dx: number; dy: number } | { kind: PointerClick };

/** Only successful recognition sends a click; failed or cancelled gestures never do. */
export function recognizedClick(kind: PointerClick, canceled: boolean): PointerCommand | null {
  return canceled ? null : { kind };
}

/** One request at a time: coalesce movement, but never move it across a click. */
export class PointerQueue {
  private pending: PointerCommand[] = [];
  private running = false;
  private disposed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;

  constructor(
    private send: (command: PointerCommand, signal: AbortSignal) => Promise<void>,
    private failed: (error: unknown) => void,
    private sent: () => void = () => {},
  ) {}

  move(dx: number, dy: number) {
    if (this.disposed || !Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return;
    const last = this.pending[this.pending.length - 1];
    const clamp = (v: number) => Math.max(-MAX_DELTA, Math.min(MAX_DELTA, v));
    if (last?.kind === "move") {
      last.dx = clamp(last.dx + dx);
      last.dy = clamp(last.dy + dy);
    } else if (this.pending.length < MAX_QUEUE) {
      this.pending.push({ kind: "move", dx: clamp(dx), dy: clamp(dy) });
    }
    this.schedule();
  }

  click(kind: PointerClick) {
    if (this.disposed) return;
    if (this.pending.length >= MAX_QUEUE) {
      this.failed(new Error("The Mac is not keeping up"));
      return;
    }
    this.pending.push({ kind });
    clearTimeout(this.timer);
    this.timer = undefined;
    void this.drain();
  }

  private schedule() {
    if (this.running || this.timer || this.disposed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.drain();
    }, POINTER_INTERVAL_MS);
  }

  private async drain() {
    if (this.running || this.disposed) return;
    this.running = true;
    try {
      while (!this.disposed && this.pending.length) {
        const command = this.pending.shift()!;
        this.controller = new AbortController();
        await this.send(command, this.controller.signal);
        if (!this.disposed) this.sent();
      }
    } catch (error) {
      // A timed-out click may already have reached the Mac: never retry it.
      this.pending = [];
      if (!this.disposed) this.failed(error);
    } finally {
      this.running = false;
      this.controller = undefined;
    }
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.pending = [];
    this.controller?.abort();
  }
}