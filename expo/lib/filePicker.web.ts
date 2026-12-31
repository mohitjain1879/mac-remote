import type { DropFile } from "./fileDrop";
import type { SharedFile } from "./sharedFiles";

export type PickedFile = DropFile & {
  upload: (url: string, headers: Record<string, string>, onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<number>;
};

/** Quick view: the browser's file chooser and a plain request with progress. */
export function pickFiles(): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.style.display = "none";
    const done = (files: PickedFile[]) => { input.remove(); resolve(files); };
    input.addEventListener("cancel", () => done([]));
    input.addEventListener("change", () => done(Array.from(input.files ?? []).map((file) => ({
      name: file.name,
      size: file.size,
      upload: (url, headers, onProgress, signal) => new Promise<number>((sent, failed) => {
        const request = new XMLHttpRequest();
        request.open("POST", url);
        for (const [key, value] of Object.entries(headers)) request.setRequestHeader(key, value);
        request.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total); };
        request.onload = () => sent(request.status);
        request.onerror = request.onabort = request.ontimeout = () => failed(new Error("upload failed"));
        signal.addEventListener("abort", () => request.abort());
        request.send(file);
      }),
    }))));
    document.body.appendChild(input);
    input.click();
  });
}

/** Quick view has no Share list, so nothing reaches this; it only keeps the same shape as the phone. */
export function sharedFile(shared: SharedFile): PickedFile {
  return { name: shared.name, size: shared.size, upload: () => Promise.reject(new Error("sharing needs the phone app")) };
}
