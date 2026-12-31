import { HOLD_MS, TAP_DISTANCE } from "./pointer";

export const SELECT_HOLD_MS = 400;
export type TouchMode = "idle" | "pending" | "ready" | "armed" | "move" | "drag" | "canceled";

/**
 * A touch chooses cursor movement or selection once. A right-click needs the hold to be seen
 * while the finger is still down ("armed"), so a release that is merely reported late stays a tap.
 */
export class SelectionTouch {
  mode: TouchMode = "idle";
  private began = 0;
  private x = 0;
  private y = 0;

  begin(now: number) {
    this.mode = "pending";
    this.began = now;
    this.x = this.y = 0;
  }

  ready(now: number, supported: boolean) {
    if (supported && this.mode === "pending" && now - this.began >= SELECT_HOLD_MS) this.mode = "ready";
  }

  arm(now: number) {
    if ((this.mode === "pending" || this.mode === "ready") && now - this.began >= HOLD_MS) this.mode = "armed";
  }

  update(x: number, y: number, now: number, supported: boolean) {
    if (this.mode === "idle" || this.mode === "canceled") return null;
    const start = this.mode === "pending" || this.mode === "ready" || this.mode === "armed";
    if (start && Math.hypot(x, y) < TAP_DISTANCE) return null;
    if (start) this.mode = supported && now - this.began >= SELECT_HOLD_MS ? "drag" : "move";
    const delta = { mode: this.mode, start: start && this.mode === "drag", dx: x - this.x, dy: y - this.y };
    this.x = x; this.y = y;
    return delta;
  }

  end(now: number, canceled: boolean): "tap" | "right" | "release" | null {
    const mode = this.mode;
    this.mode = "idle";
    if (mode === "drag") return "release";
    if (canceled || mode === "move" || mode === "idle" || mode === "canceled") return null;
    return mode === "armed" && now - this.began >= HOLD_MS ? "right" : "tap";
  }

  cancel() {
    const release = this.mode === "drag";
    this.mode = "canceled";
    return release;
  }
}
