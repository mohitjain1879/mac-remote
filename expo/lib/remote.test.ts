import { describe, expect, test } from "bun:test";

import { keepAwakeAction, actionForKey, litSegments, normalizeAddress, normalizeCode, predict, type MacStatus } from "./remote";

const base: MacStatus = { name: "Mac", volume: 50, muted: false, brightness: 50 };

describe("volume keys", () => {
  test("each tap moves the volume 6%", () => {
    expect(predict(base, "volume/up").volume).toBe(56);
    expect(predict(base, "volume/down").volume).toBe(44);
  });
  test("volume stays between 0 and 100", () => {
    expect(predict({ ...base, volume: 98 }, "volume/up").volume).toBe(100);
    expect(predict({ ...base, volume: 3 }, "volume/down").volume).toBe(0);
  });
  test("mute toggles on and off without changing the level", () => {
    const muted = predict(base, "volume/mute");
    expect(muted).toMatchObject({ muted: true, volume: 50 });
    expect(predict(muted, "volume/mute").muted).toBe(false);
  });
  test("volume up un-mutes, volume down does not", () => {
    expect(predict({ ...base, muted: true }, "volume/up").muted).toBe(false);
    expect(predict({ ...base, muted: true }, "volume/down").muted).toBe(true);
  });
});

describe("brightness keys", () => {
  test("each tap moves one of sixteen steps", () => {
    expect(predict(base, "brightness/up").brightness).toBe(56);
    expect(predict({ ...base, brightness: 100 }, "brightness/up").brightness).toBe(100);
    expect(predict({ ...base, brightness: 0 }, "brightness/down").brightness).toBe(0);
  });
  test("an unknown level stays unknown", () => {
    expect(predict({ ...base, brightness: null }, "brightness/up").brightness).toBeNull();
  });
});

describe("pairing details", () => {
  test("an address gets the helper's port unless one is typed", () => {
    expect(normalizeAddress(" 192.168.1.20 ")).toBe("http://192.168.1.20:8765");
    expect(normalizeAddress("http://Mohits-MacBook.local:9000/")).toBe("http://mohits-macbook.local:9000");
  });
  test("nonsense is refused", () => {
    expect(normalizeAddress("")).toBeNull();
    expect(normalizeAddress("my mac!")).toBeNull();
    expect(normalizeAddress("192.168.1.20:99999")).toBeNull();
  });
  test("the code is four digits", () => {
    expect(normalizeCode("12 34")).toBe("1234");
    expect(normalizeCode("123")).toBeNull();
    expect(normalizeCode("12a4")).toBeNull();
  });
});

test("the meter lights at least one square above zero", () => {
  expect(litSegments(0)).toBe(0);
  expect(litSegments(1)).toBe(1);
  expect(litSegments(50)).toBe(8);
  expect(litSegments(100)).toBe(16);
});

test("the phone's volume buttons do the same as the on-screen volume keys", () => {
  expect(actionForKey("up")).toBe("volume/up");
  expect(actionForKey("down")).toBe("volume/down");
});

test("media keys leave the shown levels alone", () => {
  for (const action of ["media/rewind", "media/playpause", "media/forward", "media/fullscreen"] as const) {
    expect(predict(base, action)).toEqual(base);
  }
});

describe("bluetooth toggle", () => {
  test("a tap flips on to off and off to on", () => {
    expect(predict({ ...base, bluetooth: true }, "bluetooth/toggle").bluetooth).toBe(false);
    expect(predict({ ...base, bluetooth: false }, "bluetooth/toggle").bluetooth).toBe(true);
  });
  test("an unknown state stays unknown", () => {
    expect(predict({ ...base, bluetooth: null }, "bluetooth/toggle").bluetooth).toBeNull();
    expect(predict(base, "bluetooth/toggle").bluetooth).toBeUndefined();
  });
});

describe("keep-awake intent", () => {
  test("one tap explicitly enables an off Mac", () => {
    expect(keepAwakeAction(false)).toBe("keep-awake/on");
  });
  test("one tap explicitly disables an on Mac", () => {
    expect(keepAwakeAction(true)).toBe("keep-awake/off");
  });
  test("older helpers cannot pretend to enable keep-awake", () => {
    expect(keepAwakeAction(undefined)).toBeNull();
  });
});
