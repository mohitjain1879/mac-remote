/**
 * Files another app shared to this one (Android's Share list). MainActivity turns the share into
 * an app link (`plugins/receive-shared-files.js`); this reads it and holds the files until the
 * main screen sends them. No UI and no react-native in here.
 */
export type SharedFile = { uri: string; name: string; size: number | null };

const HOST = "mac-remote-share";

/**
 * The files named by a share link, or null when the link is not a share at all.
 * Only content addresses are accepted, and never this app's own, so a crafted link
 * cannot make the app send its private files.
 */
export function parseShareLink(link: string, ownPackage?: string): { id: string; files: SharedFile[] } | null {
  const at = link.indexOf(HOST);
  const query = link.indexOf("?", at);
  if (at < 0) return null;
  const params = new Map<string, string>();
  if (query >= 0) {
    for (const part of link.slice(query + 1).split("#")[0]!.split("&")) {
      const eq = part.indexOf("=");
      if (eq > 0) params.set(part.slice(0, eq), part.slice(eq + 1));
    }
  }
  const id = params.get("id") ?? "";
  let items: unknown;
  try { items = JSON.parse(decodeURIComponent(params.get("items") ?? "[]")); }
  catch { return { id, files: [] }; }
  if (!Array.isArray(items)) return { id, files: [] };
  const files: SharedFile[] = [];
  for (const item of items as { uri?: unknown; name?: unknown; size?: unknown }[]) {
    if (!item || typeof item.uri !== "string") continue;
    const authority = /^content:\/\/([^/]+)\/./.exec(item.uri)?.[1];
    if (!authority) continue;
    if (ownPackage && authority.split("@").pop()!.startsWith(ownPackage)) continue;
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : "file";
    const size = typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0 ? item.size : null;
    files.push({ uri: item.uri, name, size });
  }
  return { id, files };
}

type Share = { files: SharedFile[] };

const waiting: Share[] = [];
const seen = new Set<string>();
const listeners = new Set<() => void>();

/** Hands a share to the main screen. The same share (same id) is only ever taken once. */
export function offerShare(id: string, files: SharedFile[]) {
  if (id && seen.has(id)) return;
  if (id) seen.add(id);
  waiting.push({ files });
  for (const listener of listeners) listener();
}

/** The oldest share not yet sent, removed from the list; null when there is none. */
export function takeShare(): Share | null {
  return waiting.shift() ?? null;
}

export function subscribeShares(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
