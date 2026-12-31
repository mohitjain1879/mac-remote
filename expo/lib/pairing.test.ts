import { expect, test } from "bun:test";
import { authenticatedPairing } from "./pairing";
test("a rejected code produces no pairing to save", async () => {
  await expect(authenticatedPairing("http://192.168.1.20:8765", "1234", async () => { throw new Error("badcode"); })).rejects.toThrow("badcode");
});
test("discovery and manual entry pair only with authenticated Mac status", async () => {
  let checked: unknown;
  const result = await authenticatedPairing("http://192.168.43.20:9012", "2468", async (candidate) => { checked = candidate; return { name: "MacBook" }; });
  expect(checked).toEqual({ base: "http://192.168.43.20:9012", code: "2468" });
  expect(result).toEqual({ base: "http://192.168.43.20:9012", code: "2468", name: "MacBook" });
});

test("canceling setup cannot replace the saved connection with a late reply", async () => {
  const { PairingAttempt } = await import("./pairing");
  const attempt = new PairingAttempt();
  let answer!: (value: { name: string }) => void;
  const pending = attempt.connect("http://192.168.1.20:8765", "1234", () => new Promise((resolve) => { answer = resolve; }));
  attempt.cancel(); answer({ name: "Mac" });
  expect(await pending).toBeNull();
});
