/** Sending files to the Mac: one at a time, in order, nothing queued for later. No UI in here. */
export type DropFile = { name: string; size: number | null };
export type DropFailure = "unreachable" | "badcode" | "space" | "folder" | "unsupported" | "failed" | "canceled";
export type DropOutcome = { sent: number; total: number; failed: { name: string; reason: DropFailure }[] };

/** Thrown by an upload that never got an answer from the Mac. */
export class DropError extends Error {
  constructor(public reason: DropFailure) { super(reason); }
}

export function failureForStatus(status: number): DropFailure | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 429) return "badcode";
  if (status === 403) return "folder";
  if (status === 404) return "unsupported";
  if (status === 507) return "space";
  return status === 0 ? "unreachable" : "failed";
}

// After these nothing else can arrive either, so the rest is not attempted.
const stops: DropFailure[] = ["unreachable", "badcode", "folder", "unsupported", "canceled"];

type Deps<T> = {
  /** Bytes the Mac can still take, read once before the first file. */
  free: () => Promise<number>;
  /** Resolves with the Mac's HTTP status; rejects when the Mac did not answer. */
  upload: (file: T, onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<number>;
  signal: AbortSignal;
  onProgress: (index: number, fraction: number) => void;
};

export async function sendFiles<T extends DropFile>(files: T[], { free, upload, signal, onProgress }: Deps<T>): Promise<DropOutcome> {
  const outcome: DropOutcome = { sent: 0, total: files.length, failed: [] };
  let stopped: DropFailure | null = null;
  let room = Infinity;
  try { room = await free(); }
  catch (error) { stopped = signal.aborted ? "canceled" : error instanceof DropError ? error.reason : "unreachable"; }

  for (let index = 0; index < files.length; index++) {
    const file = files[index]!;
    if (!stopped && signal.aborted) stopped = "canceled";
    if (stopped) { outcome.failed.push({ name: file.name, reason: stopped }); continue; }
    if (file.size !== null && file.size > room) { outcome.failed.push({ name: file.name, reason: "space" }); continue; }
    onProgress(index, 0);
    let reason: DropFailure | null;
    try {
      reason = failureForStatus(await upload(file, (fraction) => onProgress(index, Math.max(0, Math.min(1, fraction))), signal));
    } catch (error) {
      reason = signal.aborted ? "canceled" : error instanceof DropError ? error.reason : "unreachable";
    }
    if (!reason) {
      outcome.sent++;
      room -= file.size ?? 0;
      onProgress(index, 1);
      continue;
    }
    outcome.failed.push({ name: file.name, reason });
    if (stops.includes(reason)) stopped = reason;
  }
  return outcome;
}

const reasons: Record<DropFailure, string> = {
  unreachable: "Mac not reachable",
  badcode: "The code no longer matches",
  space: "Not enough space on the Mac",
  folder: "The Mac refused its Desktop folder. Allow python3 under Files and Folders",
  unsupported: "Update the Mac helper to send files",
  failed: "The Mac could not save it",
  canceled: "Canceled",
};

const count = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** One line for the person: how many arrived and, if not all, why. */
export function describeOutcome({ sent, total, failed }: DropOutcome): string {
  if (!failed.length) return `${count(sent)} sent to Desktop/remote-media`;
  const why = reasons[failed[0]!.reason];
  if (!sent) return total === 1 ? `Not sent. ${why}` : `No files sent. ${why}`;
  return `${sent} of ${total} files sent. ${why}`;
}

/** "2 of 5 · 40%" */
export function describeProgress(index: number, total: number, fraction: number): string {
  return `${index + 1} of ${total} · ${Math.round(fraction * 100)}%`;
}
