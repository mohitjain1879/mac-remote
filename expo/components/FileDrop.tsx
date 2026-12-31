import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { describeOutcome, describeProgress, DropError, sendFiles } from "@/lib/fileDrop";
import { pickFiles } from "@/lib/filePicker";
import { fileSpace, fileUpload, MacError, type Pairing } from "@/lib/mac";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import { Text } from "./ui/Text";
import { useToast } from "./ui/Toast";

export type DropProgress = { name: string; index: number; total: number; fraction: number };

/** Picks files and copies them to the Mac one at a time; nothing is kept for later if the Mac is away. */
export function useFileDrop(pairing: Pairing | null) {
  const toast = useToast();
  const [progress, setProgress] = useState<DropProgress | null>(null);
  const [picking, setPicking] = useState(false);
  const running = useRef<AbortController | null>(null);
  const busy = useRef(false);

  useEffect(() => () => running.current?.abort(), []);

  async function start() {
    if (!pairing || busy.current) return;
    busy.current = true;
    setPicking(true);
    try {
      const files = await pickFiles();
      if (!files.length) return;
      const controller = new AbortController();
      running.current = controller;
      setProgress({ name: files[0]!.name, index: 0, total: files.length, fraction: 0 });
      const outcome = await sendFiles(files, {
        signal: controller.signal,
        free: () => fileSpace(pairing).catch((error) => {
          // An older helper has no space check; the upload itself then says so.
          if (error instanceof MacError && error.kind === "unsupported") throw new DropError("unsupported");
          throw new DropError(error instanceof MacError && (error.kind === "badcode" || error.kind === "locked") ? "badcode" : "unreachable");
        }),
        upload: (file, onProgress, signal) => {
          const { url, headers } = fileUpload(pairing, file.name);
          return file.upload(url, headers, onProgress, signal);
        },
        onProgress: (index, fraction) => setProgress({ name: files[index]!.name, index, total: files.length, fraction }),
      });
      toast.show({ message: describeOutcome(outcome), duration: outcome.failed.length ? 6000 : 3000 });
    } catch {
      toast.show({ message: "Could not open the file picker", duration: 4000 });
    } finally {
      running.current = null;
      busy.current = false;
      setPicking(false);
      setProgress(null);
    }
  }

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
