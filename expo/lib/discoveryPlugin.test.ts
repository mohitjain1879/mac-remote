import { expect, test } from "bun:test";
import { createRequire } from "node:module";
const { registerPackage } = createRequire(import.meta.url)("../plugins/mac-discovery.js");
test("Android generation registers the discovery bridge only once", () => {
  const template = "PackageList(this).packages.apply {\n // packages\n}";
  const patched = registerPackage(template);
  expect(patched.match(/add\(MacRemoteDiscoveryPackage\(\)\)/g)?.length).toBe(1);
  expect(registerPackage(patched)).toBe(patched);
});
test("an unknown Android application template cannot silently omit discovery", () => {
  expect(() => registerPackage("different application")).toThrow("unexpected shape");
});
