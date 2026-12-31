import { File } from "expo-file-system";

import type { DropFile } from "./fileDrop";

export type PickedFile = DropFile & {
  /** Streams the file as the request body and resolves with the HTTP status. */
  upload: (url: string, headers: Record<string, string>, onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<number>;
};

/** The phone's own file picker: any type, several at once. Empty when the person backs out. */
export async function pickFiles(): Promise<PickedFile[]> {
  const picked = await File.pickFileAsync({ multipleFiles: true, mimeTypes: "*/*" });
  if (picked.canceled) return [];
  return picked.result.map((file) => {
    let size: number | null = null;
    try { size = typeof file.size === "number" && file.size >= 0 ? file.size : null; } catch {}
    return {
      name: file.name || "file",
      size,
      upload: async (url, headers, onProgress, signal) => {
        const result = await file.upload(url, {
          headers, signal,
          onProgress: (p) => onProgress(p.totalBytes > 0 ? p.bytesSent / p.totalBytes : 0),
        });
        return result.status;
      },
    };
  });
}
