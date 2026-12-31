import type { DiscoveryEvent } from "./discoveryRules";
export const discoveryAvailable = false;
export async function startDiscovery(_scan: string, _onEvent: (event: DiscoveryEvent) => void, _signal?: AbortSignal): Promise<() => void> {
  throw new Error("unavailable");
}
