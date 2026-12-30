import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Action, MacStatus } from "./remote";
import { clampSensitivity, type PointerCommand, SENSITIVITY_DEFAULT } from "./pointer";

export type Pairing = { base: string; code: string; name?: string };

/** Why a request to the Mac failed: it could not be reached, the code is wrong, or it locked this phone out. */
export type MacFailure = "unreachable" | "badcode" | "locked" | "unsupported" | "denied" | "control";

export class MacError extends Error {
  constructor(public kind: MacFailure) {
    super(kind);
  }
}

const KEY = "mac-remote:pairing";
const SPEED_KEY = "mac-remote:cursor-speed";
const TIMEOUT_MS = 3000;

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

async function request<T>(pairing: Pairing, path: string, method: "GET" | "POST", body?: object, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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

export async function sendPointer(pairing: Pairing, command: PointerCommand, signal?: AbortSignal): Promise<void> {
  const path = command.kind === "type" ? "keyboard/type" : `pointer/${command.kind}`;
  const body = command.kind === "move" || command.kind === "scroll"
    ? { dx: command.dx, dy: command.dy }
    : command.kind === "type"
      ? { backspaces: command.backspaces, text: command.text }
      : undefined;
  await request(pairing, path, "POST", body, signal);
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
