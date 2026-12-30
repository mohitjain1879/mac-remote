/** Rules shared by touch gestures, the ordered sender, and their tests. */
export const TAP_DISTANCE = 6;
export const DOUBLE_TAP_MS = 280;
export const HOLD_MS = 500;
export const POINTER_INTERVAL_MS = 24;
const MAX_DELTA = 2048;
const MAX_QUEUE = 32;

const MAX_TEXT = 400;
const MAX_BACKSPACES = 256;

export type PointerClick = "left" | "double" | "right";
export type PointerZoom = "zoomin" | "zoomout";
export type PointerCommand =
  | { kind: "move"; dx: number; dy: number }
  | { kind: "type"; backspaces: number; text: string }
  | { kind: PointerClick | PointerZoom };

/** Cursor speed: finger movement is multiplied by this before it goes to the Mac. */
export const SENSITIVITY_MIN = 0.5;
export const SENSITIVITY_MAX = 3;
export const SENSITIVITY_STEP = 0.25;
export const SENSITIVITY_DEFAULT = 1;

/** Snaps any number to the nearest allowed cursor speed. */
export function clampSensitivity(value: number): number {
  if (!Number.isFinite(value)) return SENSITIVITY_DEFAULT;
  const snapped = Math.round(value / SENSITIVITY_STEP) * SENSITIVITY_STEP;
  return Math.max(SENSITIVITY_MIN, Math.min(SENSITIVITY_MAX, snapped));
}

/** The cursor speed at a point along the slider, 0 at the left end and 1 at the right. */
export function sensitivityAt(ratio: number): number {
  const bounded = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return clampSensitivity(SENSITIVITY_MIN + bounded * (SENSITIVITY_MAX - SENSITIVITY_MIN));
}

/** What the Mac must do to turn the phone field's old text into its new text: delete, then type. */
export function textEdit(previous: string, next: string): { backspaces: number; text: string } {
  const before = Array.from(previous);
  const after = Array.from(next);
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  return { backspaces: before.length - same, text: after.slice(same).join("") };
}

/** Each time the fingers spread or close by this ratio, the Mac zooms one step. */
export const ZOOM_STEP = 1.25;
const MAX_ZOOM_STEPS = 3;

/** Turns a pinch's running scale changes into whole zoom steps: positive in, negative out. */
export class ZoomTracker {
  private progress = 0;

  reset() {
    this.progress = 0;
  }

  update(scaleChange: number): number {
    if (!Number.isFinite(scaleChange) || scaleChange <= 0) return 0;
    this.progress += Math.log(scaleChange) / Math.log(ZOOM_STEP);
    const steps = Math.max(-MAX_ZOOM_STEPS, Math.min(MAX_ZOOM_STEPS, Math.trunc(this.progress)));
    this.progress -= Math.trunc(this.progress);
    return steps + 0; // never -0
  }
}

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

  click(kind: PointerClick | PointerZoom) {
    this.push([{ kind }]);
  }

  /** Typed text keeps its order; edits still waiting are folded together, never resent. */
  type(backspaces: number, text: string) {
    if (this.disposed || (!backspaces && !text)) return;
    const last = this.pending[this.pending.length - 1];
    if (last?.kind === "type") {
      const kept = Array.from(last.text);
      const merged = backspaces <= kept.length
        ? { backspaces: last.backspaces, text: kept.slice(0, kept.length - backspaces).join("") + text }
        : { backspaces: last.backspaces + backspaces - kept.length, text };
      if (merged.text.length <= MAX_TEXT && merged.backspaces <= MAX_BACKSPACES) {
        last.backspaces = merged.backspaces;
        last.text = merged.text;
        return;
      }
    }
    const chars = Array.from(text);
    const commands: PointerCommand[] = [];
    for (let i = 0; i < chars.length || !commands.length; i += MAX_TEXT / 2) {
      commands.push({
        kind: "type",
        backspaces: i ? 0 : Math.min(MAX_BACKSPACES, backspaces),
        text: chars.slice(i, i + MAX_TEXT / 2).join(""),
      });
    }
    this.push(commands);
  }

  private push(commands: PointerCommand[]) {
    if (this.disposed) return;
    if (this.pending.length + commands.length > MAX_QUEUE) {
      this.failed(new Error("The Mac is not keeping up"));
      return;
    }
    this.pending.push(...commands);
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