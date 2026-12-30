import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Action, MacStatus } from "./remote";

export type Pairing = { base: string; code: string; name?: string };

/** Why a request to the Mac failed: it could not be reached, the code is wrong, or it locked this phone out. */
export type MacFailure = "unreachable" | "badcode" | "locked";

export class MacError extends Error {
  constructor(public kind: MacFailure) {
    super(kind);
  }
}

const KEY = "mac-remote:pairing";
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

async function request(pairing: Pairing, path: string, method: "GET" | "POST"): Promise<MacStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${pairing.base}/${path}`, {
      method,
      headers: { "X-Pair-Code": pairing.code },
      signal: controller.signal,
    });
  } catch {
    throw new MacError("unreachable");
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401) throw new MacError("badcode");
  if (response.status === 429) throw new MacError("locked");
  if (!response.ok) throw new MacError("unreachable");
  try {
    return (await response.json()) as MacStatus;
  } catch {
    throw new MacError("unreachable");
  }
}

export const getStatus = (pairing: Pairing) => request(pairing, "status", "GET");
export const sendAction = (pairing: Pairing, action: Action) => request(pairing, action, "POST");
