import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { hmacSha256Hex, sha256, toHex } from "./hmac";

describe("unlock proof", () => {
  test("SHA-256 matches the published vectors, across block boundaries", () => {
    const text = (s: string) => new TextEncoder().encode(s);
    expect(toHex(sha256(text("")))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(toHex(sha256(text("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(toHex(sha256(text("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")))).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });
  test("HMAC matches RFC 4231 test case 2", () => {
    expect(hmacSha256Hex("4a656665", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });
  test("the proof for a 32-byte key and a nonce is what the Mac computes", () => {
    const key = "ab".repeat(32);
    const nonce = "0123456789abcdef0123456789abcdef";
    expect(hmacSha256Hex(key, nonce)).toBe(createHmac("sha256", Buffer.from(key, "hex")).update(nonce).digest("hex"));
  });
});
