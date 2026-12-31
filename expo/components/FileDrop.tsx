import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { describeOutcome, describeProgress, DropError, sendFiles } from "@/lib/fileDrop";
import { pickFiles, sharedFile, type PickedFile } from "@/lib/filePicker";
import { fileSpace, fileUpload, MacError, type Pairing } from "@/lib/mac";
import { subscribeShares, takeShare } from "@/lib/sharedFiles";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import { Text } from "./ui/Text";
import { useToast } from "./ui/Toast";

export type DropProgress = { name: string; index: number; total: number; fraction: number };

/**
 * Copies files to the Mac one at a time; nothing is kept for later if the Mac is away.
 * The files come from the phone's picker (`start`) or from another app's Share list, which
 * are sent as soon as `ready` says this screen is showing and knows whether a Mac is paired.
 */
export function useFileDrop(pairing: Pairing | null, ready = true) {
  const toast = useToast();
  const [progress, setProgress] = useState<DropProgress | null>(null);
  const [picking, setPicking] = useState(false);
  const [shares, setShares] = useState(0);
  const running = useRef<AbortController | null>(null);
  const busy = useRef(false);

  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => subscribeShares(() => setShares((n) => n + 1)), []);

  async function send(mac: Pairing, files: PickedFile[]) {
    const controller = new AbortController();
    running.current = controller;
    setProgress({ name: files[0]!.name, index: 0, total: files.length, fraction: 0 });
    const outcome = await sendFiles(files, {
      signal: controller.signal,
      free: () => fileSpace(mac).catch((error) => {
        // An older helper has no space check; the upload itself then says so.
        if (error instanceof MacError && error.kind === "unsupported") throw new DropError("unsupported");
        throw new DropError(error instanceof MacError && (error.kind === "badcode" || error.kind === "locked") ? "badcode" : "unreachable");
      }),
      upload: (file, onProgress, signal) => {
        const { url, headers } = fileUpload(mac, file.name);
        return file.upload(url, headers, onProgress, signal);
      },
      onProgress: (index, fraction) => setProgress({ name: files[index]!.name, index, total: files.length, fraction }),
    });
    toast.show({ message: describeOutcome(outcome), duration: outcome.failed.length ? 6000 : 3000 });
  }

  async function run(mac: Pairing, files: () => Promise<PickedFile[]>, failed: string) {
    if (busy.current) return;
    busy.current = true;
    setPicking(true);
    try {
      const list = await files();
      if (list.length) await send(mac, list);
    } catch {
      toast.show({ message: failed, duration: 4000 });
    } finally {
      running.current = null;
      busy.current = false;
      setPicking(false);
      setProgress(null);
    }
  }

  function start() {
    if (pairing) void run(pairing, pickFiles, "Could not open the file picker");
  }

  // `shares` and `picking` are here so a share that arrives mid-transfer goes out right after it.
  useEffect(() => {
    if (!ready || picking || busy.current) return;
    const share = takeShare();
    if (!share) return;
    if (!share.files.length) toast.show({ message: "Nothing to send. Only files can be shared to the Mac", duration: 4000 });
    else if (!pairing) toast.show({ message: "Not sent. Connect to your Mac first, then share again", duration: 6000 });
    else void run(pairing, async () => share.files.map(sharedFile), "Could not read the shared files");
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pairing, picking, shares]);

  return { start, cancel: () => running.current?.abort(), progress, busy: picking };
}

type ButtonProps = { reachable: boolean; supported: boolean; busy: boolean; onPress: () => void };

export function FileDropButton({ reachable, supported, busy, onPress }: ButtonProps) {
  const colors = useThemeColors();
  const toast = useToast();
  const disabled = !reachable || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Send files to Mac"
      accessibilityHint={reachable ? "Copies files to the remote-media folder on the Mac's Desktop" : "Your Mac is not reachable"}
      accessibilityState={{ disabled, busy }}
      testID="file-drop"
      disabled={disabled}
      onPress={() => supported ? onPress() : toast.show({ message: "Update the Mac helper to send files", duration: 4000 })}
      className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
      style={{ opacity: reachable ? 1 : 0.4 }}
    >
      <SymbolView {...symbolProps("arrow.up.doc", { android: "upload_file" })} size={24} tintColor={busy ? colors.primary : colors.mutedForeground} />
    </Pressable>
  );
}

export function FileDropProgress({ progress, onCancel }: { progress: DropProgress; onCancel: () => void }) {
  const percent = Math.round(progress.fraction * 100);
  return (
    <View testID="file-drop-progress" className="flex-row items-center gap-item rounded-card bg-card p-inset">
      <View className="flex-1 gap-stack">
        <Text numberOfLines={1} className="text-[15px] font-semibold text-foreground">
          Sending {describeProgress(progress.index, progress.total, progress.fraction)}
        </Text>
        <Text numberOfLines={1} ellipsizeMode="middle" className="text-[13px] text-muted-foreground">{progress.name}</Text>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Sending files"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
          className="h-[4px] overflow-hidden rounded-full bg-secondary"
        >
          <View className="h-[4px] rounded-full bg-primary" style={{ width: `${percent}%` }} />
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel sending" onPress={onCancel} className="min-h-[44px] justify-center rounded-control bg-secondary px-item active:opacity-70">
        <Text className="text-[15px] text-foreground">Cancel</Text>
      </Pressable>
    </View>
  );
}
