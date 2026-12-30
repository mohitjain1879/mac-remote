import { useEffect, useRef } from "react";
import { DeviceEventEmitter, Platform } from "react-native";

import { HOLD_REPEAT_MS, type VolumeKey } from "./remote";

/**
 * Calls `onKey` when the phone's own volume button is pressed while the app is open (Android).
 * The presses arrive from MainActivity, which `plugins/phone-volume-keys.js` patches.
 */
export function useVolumeKeys(enabled: boolean, onKey: (key: VolumeKey) => void) {
  const handler = useRef(onKey);
  handler.current = onKey;

  useEffect(() => {
    if (!enabled || Platform.OS !== "android") return;
    let lastAt = 0;
    const subscription = DeviceEventEmitter.addListener("macRemoteVolumeKey", (key: unknown) => {
      if (key !== "up" && key !== "down") return;
      // A held button repeats about 20 times a second; the Mac cannot keep up with that.
      const now = Date.now();
      if (now - lastAt < HOLD_REPEAT_MS) return;
      lastAt = now;
      handler.current(key);
    });
    return () => subscription.remove();
  }, [enabled]);
}
