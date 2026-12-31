import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";

import type { DropFile } from "./fileDrop";
import type { SharedFile } from "./sharedFiles";

export type PickedFile = DropFile & {
  /** Streams the file as the request body and resolves with the HTTP status. */
  upload: (url: string, headers: Record<string, string>, onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<number>;
};

/** The phone's own file picker: any type, several at once. Empty when the person backs out. */
export async function pickFiles(): Promise<PickedFile[]> {
  // The document picker reports each file's real name; expo-file-system only sees the content
  // address ("image:35204"). Nothing is copied first, so a large video is read straight from where it is.
  const picked = await getDocumentAsync({ multiple: true, type: "*/*", copyToCacheDirectory: false });
  if (picked.canceled) return [];
  return picked.assets.map((asset) => fileAt(asset.uri, asset.name || "file", typeof asset.size === "number" && asset.size >= 0 ? asset.size : null));
}

/** A file another app shared to this one, read straight from where that app keeps it. */
export function sharedFile(shared: SharedFile): PickedFile {
  return fileAt(shared.uri, shared.name, shared.size);
}

function fileAt(uri: string, name: string, size: number | null): PickedFile {
  const file = new File(uri);
  return {
    name,
    size,
    upload: async (url, headers, onProgress, signal) => {
      const result = await file.upload(url, {
        headers, signal,
        onProgress: (p) => onProgress(p.totalBytes > 0 ? p.bytesSent / p.totalBytes : 0),
      });
      return result.status;
    },
  };
}
