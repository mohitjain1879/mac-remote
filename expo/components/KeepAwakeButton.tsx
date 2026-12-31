import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable } from "react-native";

import { getStatus, MacError, type Pairing, setKeepAwake } from "@/lib/mac";
import { keepAwakeAction } from "@/lib/remote";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import { useToast } from "./ui/Toast";

type Props = {
  pairing: Pairing | null;
  active?: boolean;
  onChange: (active: boolean | undefined) => void;
};

/** Mac-owned state; no timer, stored preference, or automatic toggle retry. */
export function KeepAwakeButton({ pairing, active, onChange }: Props) {
  const colors = useThemeColors();
  const toast = useToast();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<boolean | null>(null);
  const shown = intent ?? (active === true);

  async function press() {
    if (!pairing || pending.current) return;
    const action = keepAwakeAction(active);
    if (!action) {
      toast.show({ message: "Update the Mac helper to use keep-awake", duration: 4000 });
      return;
    }
    pending.current = true;
    setBusy(true);
    setIntent(action === "keep-awake/on");
    try {
      const next = await setKeepAwake(pairing, action);
      onChange(next.keepAwake);
      toast.show({ message: next.keepAwake ? "Mac and screen will stay awake" : "Keep-awake off", duration: 3000 });
    } catch (error) {
      // A lost response may still mean the Mac accepted the command. Read, don't repeat it.
      try { onChange((await getStatus(pairing)).keepAwake); }
      catch { onChange(undefined); }
      toast.show({ message: error instanceof MacError && error.kind === "unsupported"
        ? "Update the Mac helper to use keep-awake"
        : "Could not confirm keep-awake. Check your Mac", duration: 4000 });
    } finally {
      setIntent(null);
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Keep Mac awake"
      accessibilityHint="Keeps the Mac and its screen awake until switched off"
      accessibilityState={{ checked: shown, busy, disabled: !pairing || busy }}
      aria-checked={shown}
      testID="keep-awake-toggle"
      disabled={!pairing || busy}
      onPress={press}
      className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
    >
      {busy ? <ActivityIndicator color={shown ? colors.primary : colors.mutedForeground} /> : (
        <SymbolView {...symbolProps("cup.and.saucer", { android: "local_cafe" })} size={24} tintColor={shown ? colors.primary : colors.mutedForeground} />
      )}
    </Pressable>
  );
}
