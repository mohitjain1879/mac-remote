import { DeviceEventEmitter, PermissionsAndroid, Platform, TurboModuleRegistry } from "react-native";
import type { DiscoveryEvent } from "./discoveryRules";

type Bridge = { start(scan: string): Promise<void>; stop(scan: string): void; needsPermission(): Promise<boolean> };
const bridge = Platform.OS === "android" ? TurboModuleRegistry.get("MacRemoteDiscovery") as Bridge | null : null;
export const discoveryAvailable = !!bridge;
export async function startDiscovery(scan: string, onEvent: (event: DiscoveryEvent) => void, signal?: AbortSignal): Promise<() => void> {
  if (!bridge) throw new Error("unavailable");
  if (await bridge.needsPermission()) {
    const permission = "android.permission.ACCESS_LOCAL_NETWORK" as Parameters<typeof PermissionsAndroid.check>[0];
    if (!(await PermissionsAndroid.check(permission))) {
      const result = await PermissionsAndroid.request(permission);
      if (result !== PermissionsAndroid.RESULTS.GRANTED) throw new Error("denied");
    }
  }
  if (signal?.aborted) throw new Error("canceled");
  const listener = DeviceEventEmitter.addListener("macRemoteDiscovery", onEvent);
  try { await bridge.start(scan); } catch (error) { listener.remove(); bridge.stop(scan); throw error; }
  return () => { listener.remove(); bridge.stop(scan); };
}
