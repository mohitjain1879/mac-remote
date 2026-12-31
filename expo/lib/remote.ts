// Pure rules for talking to the Mac helper; no react-native imports, so `bun test` can run them.

export const DEFAULT_PORT = 8765;
/** Percent per tap, about one press of the Mac's own volume key. The helper uses the same step. */
export const VOLUME_STEP = 6;
/** Squares in a level meter, the same count as the Mac's own on-screen volume and brightness display. */
export const SEGMENTS = 16;

export type MacStatus = {
  name: string;
  /** 0-100, or null when the Mac's current sound output has no adjustable volume. */
  volume: number | null;
  muted: boolean;
  /** 0-100, or null when the helper cannot read the built-in screen's level. */
  brightness: number | null;
  /** False while the Mac still refuses key presses from the helper (Accessibility is off); missing on older helpers. */
  keys?: boolean | null;
  /** Present on helpers with mouse-event support. */
  pointer?: boolean;
  /** Real left-button dragging, with safe release. */
  drag?: boolean;
  /** Present on helpers that can type and zoom. */
  keyboard?: boolean;
  /** Present on helpers that can scroll and take three-finger swipes. */
  gestures?: boolean;
  /** Whether the Mac's Bluetooth is on; null when macOS will not say, missing on older helpers. */
  bluetooth?: boolean | null;
  /** Present on helpers that can receive files into Desktop/remote-media. */
  files?: boolean;
  /** Present on helpers that can wake the screen. */
  wake?: boolean;
  /** Whether the Mac is showing its lock screen; null when macOS will not say, missing on older helpers. */
  locked?: boolean | null;
  /** Whether a phone is registered on the Mac for fingerprint unlock. */
  unlock?: boolean;
  /** Whether Mac Remote is holding idle-system and display sleep prevention. Missing on older helpers. */
  keepAwake?: boolean;
};

/** The phone's own volume buttons. */
export type VolumeKey = "up" | "down";
/** While a phone volume button is held, the Mac moves one step at most this often. */
export const HOLD_REPEAT_MS = 150;

/** A phone volume button does the same as the matching key on screen. */
export function actionForKey(key: VolumeKey): Action {
  return key === "up" ? "volume/up" : "volume/down";
}

export type Action =
  | "volume/up"
  | "volume/down"
  | "volume/mute"
  | "brightness/up"
  | "brightness/down"
  // The helper presses the Mac's left arrow, space and right arrow keys for these.
  | "media/rewind"
  | "media/playpause"
  | "media/forward"
  | "media/fullscreen"
  | "bluetooth/toggle";

/** Turns what a person types ("192.168.1.20", "Mohits-MacBook.local:8765/") into the helper's base URL, or null. */
export function normalizeAddress(input: string): string | null {
  let text = input.trim().replace(/\s+/g, "");
  if (!text) return null;
  text = text.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const match = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(text);
  if (!match) return null;
  const port = match[2] ? Number(match[2]) : DEFAULT_PORT;
  if (port < 1 || port > 65535) return null;
  return `http://${match[1].toLowerCase()}:${port}`;
}

/** The pairing code is exactly four digits; spaces a person types between them are dropped. */
export function normalizeCode(input: string): string | null {
  const digits = input.replace(/\s+/g, "");
  return /^\d{4}$/.test(digits) ? digits : null;
}

/** What the phone shows the moment a key is tapped, before the Mac answers. */
export function predict(status: MacStatus, action: Action): MacStatus {
  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  switch (action) {
    case "volume/up":
      // Like the Mac's own key, turning the volume up also un-mutes.
      return status.volume === null ? status : { ...status, volume: clamp(status.volume + VOLUME_STEP), muted: false };
    case "volume/down":
      return status.volume === null ? status : { ...status, volume: clamp(status.volume - VOLUME_STEP) };
    case "volume/mute":
      return { ...status, muted: !status.muted };
    case "brightness/up":
      return status.brightness === null
        ? status
        : { ...status, brightness: clamp(Math.round(status.brightness + 100 / SEGMENTS)) };
    case "brightness/down":
      return status.brightness === null
        ? status
        : { ...status, brightness: clamp(Math.round(status.brightness - 100 / SEGMENTS)) };
    case "bluetooth/toggle":
      return typeof status.bluetooth === "boolean" ? { ...status, bluetooth: !status.bluetooth } : status;
    default:
      // Media keys change nothing the phone shows.
      return status;
  }
}

/** How many of the meter's squares are lit for a 0-100 level; any level above zero lights at least one. */
export function litSegments(level: number): number {
  if (level <= 0) return 0;
  return Math.max(1, Math.min(SEGMENTS, Math.round((level / 100) * SEGMENTS)));
}

/** Explicit, idempotent intent: unknown helpers cannot be enabled optimistically. */
export function keepAwakeAction(active: boolean | undefined): "keep-awake/on" | "keep-awake/off" | null {
  return typeof active === "boolean" ? (active ? "keep-awake/off" : "keep-awake/on") : null;
}
