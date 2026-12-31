import { expect, test } from "bun:test";
import { nearbyMac, discoveredBase, updateNearby } from "./discoveryRules";
const mac = { id: "mac._macremote._tcp", name: "Mac", host: "192.168.1.20", port: 8765 };
test("a discovered Mac supplies its resolved address and actual port", () => {
  expect(discoveredBase({ ...mac, port: 9012 })).toBe("http://192.168.1.20:9012");
});
test("discovery deduplicates and refreshes an address", () => {
  expect(updateNearby([mac], "a", { scan: "a", kind: "found", device: { ...mac, host: "192.168.43.20" } })).toEqual([{ ...mac, host: "192.168.43.20" }]);
});
test("late callbacks from an earlier scan cannot change the list", () => {
  expect(updateNearby([mac], "b", { scan: "a", kind: "lost", id: mac.id })).toEqual([mac]);
});
test("lost services leave the list", () => {
  expect(updateNearby([mac], "a", { scan: "a", kind: "lost", id: mac.id })).toEqual([]);
});
test("malformed service records cannot become addresses", () => {
  for (const value of [null, {}, { ...mac, port: 0 }, { ...mac, port: 65536 }, { ...mac, host: "evil.com/path" }, { ...mac, host: "192.168.1.999" }, { ...mac, host: "127.0.0.1" }]) expect(nearbyMac(value)).toBeNull();
});
