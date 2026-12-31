import { expect, test } from "bun:test";

import { offerShare, parseShareLink, subscribeShares, takeShare } from "./sharedFiles";

const link = (items: unknown, id = "7") => `myapp://mac-remote-share?id=${id}&items=${encodeURIComponent(JSON.stringify(items))}`;

test("a share link gives each file its address, phone name and size", () => {
  const shared = parseShareLink(link([
    { uri: "content://media/external/images/media/35204", name: "IMG_20261222_222035.jpg", size: 1234 },
    { uri: "content://com.whatsapp.provider.media/item/9", name: "नोट्स & plan.pdf", size: -1 },
  ]));
  expect(shared).toEqual({ id: "7", files: [
    { uri: "content://media/external/images/media/35204", name: "IMG_20261222_222035.jpg", size: 1234 },
    { uri: "content://com.whatsapp.provider.media/item/9", name: "नोट्स & plan.pdf", size: null },
  ] });
});

test("other links are not shares", () => {
  expect(parseShareLink("myapp://touchpad")).toBeNull();
  expect(parseShareLink("/")).toBeNull();
});

test("a share without files, or one that cannot be read, has no files", () => {
  expect(parseShareLink("myapp://mac-remote-share?id=1&items=%5B%5D")?.files).toEqual([]);
  expect(parseShareLink("myapp://mac-remote-share?id=1&items=%7Bnope")?.files).toEqual([]);
  expect(parseShareLink("myapp://mac-remote-share")?.files).toEqual([]);
});

test("only content addresses from other apps are accepted", () => {
  const shared = parseShareLink(link([
    { uri: "file:///data/data/app.macremote.x/files/secret", name: "a" },
    { uri: "content://app.macremote.x.FileSystemFileProvider/files/secret", name: "b" },
    { uri: "content://0@app.macremote.x.FileSystemFileProvider/files/secret", name: "c" },
    { uri: "https://example.com/x", name: "d" },
    { uri: 5, name: "e" },
    { uri: "content://media/external/file/1", name: "  " },
  ]), "app.macremote.x");
  expect(shared?.files).toEqual([{ uri: "content://media/external/file/1", name: "file", size: null }]);
});

test("a share is handed over once, in order, and the same share is not taken twice", () => {
  let calls = 0;
  const stop = subscribeShares(() => { calls++; });
  const a = [{ uri: "content://x/1", name: "a", size: 1 }];
  offerShare("s1", a);
  offerShare("s1", a);
  offerShare("s2", []);
  stop();
  expect(calls).toBe(2);
  expect(takeShare()).toEqual({ files: a });
  expect(takeShare()).toEqual({ files: [] });
  expect(takeShare()).toBeNull();
});
