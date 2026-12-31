/** Untrusted Bonjour announcements are candidates, never authenticated pairings. */
export type NearbyMac = { id: string; name: string; host: string; port: number };
export type DiscoveryEvent = { scan: string; kind: "found" | "lost" | "error"; device?: unknown; id?: string; reason?: string };
export const SCAN_MS = 10000;
export function nearbyMac(value: unknown): NearbyMac | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !v.id || v.id.length > 300 ||
      typeof v.name !== "string" || !v.name || v.name.length > 150 ||
      typeof v.host !== "string" || !/^\d{1,3}(\.\d{1,3}){3}$/.test(v.host) ||
      v.host.split(".").some((part) => Number(part) > 255) ||
      v.host === "0.0.0.0" || v.host.startsWith("127.") ||
      typeof v.port !== "number" || !Number.isInteger(v.port) || v.port < 1 || v.port > 65535) return null;
  return { id: v.id, name: v.name.replace(/[\u0000-\u001f\u007f]/g, "").trim() || "Mac", host: v.host, port: v.port };
}
export function discoveredBase(device: NearbyMac) { return `http://${device.host}:${device.port}`; }
export function updateNearby(devices: NearbyMac[], scan: string, event: DiscoveryEvent): NearbyMac[] {
  if (event.scan !== scan) return devices;
  if (event.kind === "lost") return devices.filter((d) => d.id !== event.id);
  if (event.kind !== "found") return devices;
  const device = nearbyMac(event.device);
  if (!device) return devices;
  return [...devices.filter((d) => d.id !== device.id), device].sort((a, b) => a.name.localeCompare(b.name));
}
