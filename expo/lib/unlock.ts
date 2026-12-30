import { requireOptionalNativeModule } from "expo";

import { hmacSha256Hex, toHex } from "./hmac";
import { MacError, type MacFailure, type Pairing, registerUnlock, unlockChallenge, unlockMac, wakeMac } from "./mac";
import type { MacStatus } from "./remote";

// The key that proves this phone to the Mac. It is stored so that reading it needs the phone's fingerprint.
const KEY = "mac-remote.unlock-key";

// Both are native modules: an app installed before this feature (and Quick view) does not have them.
const hasModules = !!requireOptionalNativeModule("ExpoSecureStore") && !!requireOptionalNativeModule("ExpoCrypto");
const store = () => require("expo-secure-store") as typeof import("expo-secure-store");
const crypto = () => require("expo-crypto") as typeof import("expo-crypto");

/** "nofingerprint": this phone, or this install of the app, cannot ask for a fingerprint. "cancelled": the check did not pass. */
export type UnlockOutcome = "unlocked" | "woke" | "nokey" | "nofingerprint" | "cancelled" | MacFailure;

const failure = (error: unknown): MacFailure => (error instanceof MacError ? error.kind : "unreachable");

export function fingerprintAvailable(): boolean {
  try {
    return hasModules && store().canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

/** Creates this phone's key behind its fingerprint and hands it to the Mac while the Mac's setup window is open. */
export async function setUpUnlock(pairing: Pairing): Promise<"ready" | UnlockOutcome> {
  if (!fingerprintAvailable()) return "nofingerprint";
  const key = toHex(crypto().getRandomBytes(32));
  try {
    await store().setItemAsync(KEY, key, { requireAuthentication: true, authenticationPrompt: "Confirm it's you to set up Mac unlock" });
  } catch {
    return "cancelled";
  }
  try {
    await registerUnlock(pairing, key);
    return "ready";
  } catch (error) {
    await store().deleteItemAsync(KEY).catch(() => {});
    return failure(error);
  }
}

/** Wakes the Mac's screen; when it is locked and this phone is registered, asks for the fingerprint and unlocks it. */
export async function wakeOrUnlock(pairing: Pairing, status: Pick<MacStatus, "locked" | "unlock"> | null): Promise<UnlockOutcome> {
  try {
    await wakeMac(pairing);
    if (!status?.locked || !status.unlock) return "woke";
    if (!fingerprintAvailable()) return "nofingerprint";
    let key: string | null;
    try {
      key = await store().getItemAsync(KEY, { requireAuthentication: true, authenticationPrompt: "Unlock your Mac" });
    } catch {
      return "cancelled";
    }
    if (!key) return "nokey";
    const nonce = await unlockChallenge(pairing);
    await unlockMac(pairing, nonce, hmacSha256Hex(key, nonce));
    return "unlocked";
  } catch (error) {
    return failure(error);
  }
}
