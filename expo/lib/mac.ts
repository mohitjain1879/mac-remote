import AsyncStorage from "@react-native-async-storage/async-storage";

import { createDragTransport } from "./dragTransport";
import type { Action, MacStatus } from "./remote";
import { clampSensitivity, type PointerCommand, SENSITIVITY_DEFAULT } from "./pointer";

export type Pairing = { base: string; code: string; name?: string };

/** Why a request to the Mac failed: it could not be reached, the code is wrong, or it locked this phone out. */
export type MacFailure =
  | "unreachable" | "badcode" | "locked" | "unsupported" | "denied" | "control"
  /** Fingerprint unlock: not set up on the Mac, its two-minute setup window is closed, or the Mac refused this phone. */
  | "notsetup" | "closed" | "refused";

export class MacError extends Error {
  constructor(public kind: MacFailure) {
    super(kind);
  }
}

const KEY = "mac-remote:pairing";
const SPEED_KEY = "mac-remote:cursor-speed";
const TIMEOUT_MS = 3000;
/** Unlocking waits for the Mac to wake, type and confirm. */
const UNLOCK_TIMEOUT_MS = 15000;

export async function loadPairing(): Promise<Pairing | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Pairing) : null;
  } catch {
    return null;
  }
}

export async function savePairing(pairing: Pairing | null): Promise<void> {
  if (pairing) await AsyncStorage.setItem(KEY, JSON.stringify(pairing));
  else await AsyncStorage.removeItem(KEY);
}

async function request<T>(pairing: Pairing, path: string, method: "GET" | "POST", body?: object, signal?: AbortSignal, timeout = TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(() => controller.abort(), timeout);
  let response: Response;
  try {
    response = await fetch(`${pairing.base}/${path}`, {
      method,
      headers: { "X-Pair-Code": pairing.code, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new MacError("unreachable");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  if (response.status === 401) throw new MacError("badcode");
  if (response.status === 429) throw new MacError("locked");
  if (response.status === 404) throw new MacError("unsupported");
  if (response.status === 403) throw new MacError("denied");
  if (response.status === 500) throw new MacError("control");
  if (response.status === 409) throw new MacError(path.startsWith("pointer/drag-") ? "control" : "notsetup");
  if (response.status === 410) throw new MacError("closed");
  if (response.status === 422) throw new MacError("refused");
  if (!response.ok) throw new MacError("unreachable");
  try {
    return (await response.json()) as T;
  } catch {
    throw new MacError("unreachable");
  }
}

export const getStatus = (pairing: Pairing) => request<MacStatus>(pairing, "status", "GET");
export async function sendAction(pairing: Pairing, action: Action): Promise<MacStatus> {
  if (action === "media/fullscreen") {
    await request(pairing, action, "POST");
    return getStatus(pairing);
  }
  return request<MacStatus>(pairing, action, "POST");
}

/** A sender per touchpad lifetime; server-issued tickets prevent late starts after release/restart. */
export function createPointerSender(pairing: Pairing) {
  return createDragTransport(
    (path, method, body, signal) => request(pairing, path, method, body, signal),
    (command, signal) => sendPointer(pairing, command, signal),
  );
}

export async function sendPointer(pairing: Pairing, command: PointerCommand, signal?: AbortSignal): Promise<void> {
  const path = command.kind === "type" ? "keyboard/type" : `pointer/${command.kind}`;
  const body = command.kind === "move" || command.kind === "scroll"
    ? { dx: command.dx, dy: command.dy }
    : command.kind === "type"
      ? { backspaces: command.backspaces, text: command.text }
      : undefined;
  await request(pairing, path, "POST", body, signal);
}

/** Bytes the Mac can still take; the phone asks once so a file that cannot fit is never started. */
export async function fileSpace(pairing: Pairing): Promise<number> {
  const free = (await request<{ free?: unknown }>(pairing, "files/space", "GET")).free;
  return typeof free === "number" && free >= 0 ? free : Infinity;
}

/** Where one file goes and the headers that carry the pairing code and its name. */
export function fileUpload(pairing: Pairing, name: string) {
  return { url: `${pairing.base}/files/upload`, headers: { "X-Pair-Code": pairing.code, "X-File-Name": encodeURIComponent(name) } };
}

/** Lights the Mac's screen up. */
export async function wakeMac(pairing: Pairing): Promise<void> {
  await request(pairing, "wake", "POST");
}

/** A single-use value from the Mac that the phone signs to prove it holds the unlock key. */
export async function unlockChallenge(pairing: Pairing): Promise<string> {
  return (await request<{ nonce: string }>(pairing, "unlock/challenge", "GET")).nonce;
}

/** Never retried: each call is one attempt at the Mac's lock screen. */
export async function unlockMac(pairing: Pairing, nonce: string, proof: string): Promise<void> {
  await request(pairing, "unlock", "POST", { nonce, proof }, undefined, UNLOCK_TIMEOUT_MS);
}

export async function registerUnlock(pairing: Pairing, key: string): Promise<void> {
  await request(pairing, "unlock/register", "POST", { key });
}

/** The touchpad's cursor speed is kept on the phone. */
export async function loadSensitivity(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(SPEED_KEY);
    return raw ? clampSensitivity(Number(raw)) : SENSITIVITY_DEFAULT;
  } catch {
    return SENSITIVITY_DEFAULT;
  }
}

export function saveSensitivity(value: number) {
  AsyncStorage.setItem(SPEED_KEY, String(clampSensitivity(value))).catch(() => {});
}

/** One command per tap; the Mac maintains its assertion without a heartbeat. */
export function setKeepAwake(pairing: Pairing, action: "keep-awake/on" | "keep-awake/off") {
  return request<{ keepAwake: boolean }>(pairing, action, "POST");
}
