import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Pressable } from "react-native";

import type { Pairing } from "@/lib/mac";
import type { MacStatus } from "@/lib/remote";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";
import { type UnlockOutcome, wakeOrUnlock } from "@/lib/unlock";

import { useToast } from "./ui/Toast";

const SETUP = "Set up fingerprint unlock in Settings";

/** What the person reads after a tap, short enough for two lines; `locked` is whether the Mac was showing its lock screen. */
export function wakeMessage(outcome: UnlockOutcome, locked: boolean): string {
  switch (outcome) {
    case "unlocked": return "Mac unlocked";
    case "woke": return locked ? `Screen woken. ${SETUP}` : "Mac screen woken";
    case "nokey":
    case "notsetup": return `Screen woken. ${SETUP}`;
    case "nofingerprint": return "Screen woken. This phone has no fingerprint set up";
    case "cancelled": return "Fingerprint not confirmed. Mac still locked";
    case "refused": return "Your Mac refused this phone. Set it up again in Settings";
    case "control": return "Your Mac woke but stayed locked";
    case "denied": return "Allow python3 in Accessibility on your Mac";
    case "unsupported": return "Update the Mac helper to wake your Mac";
    case "badcode": return "The code no longer matches";
    case "locked": return "Locked out for 5 minutes";
    default: return "Mac not reachable. It may be fully asleep";
  }
}

type WakeButtonProps = {
  pairing: Pairing | null;
  status: Pick<MacStatus, "locked" | "unlock"> | null;
  /** Called after each try, so the screen can read the Mac's state again. */
  onDone?: () => void;
};

/** One icon that lights the Mac's screen up and, when the Mac is locked, unlocks it after the phone's fingerprint check. */
export function WakeButton({ pairing, status, onDone }: WakeButtonProps) {
  const colors = useThemeColors();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const locked = status?.locked === true;

  async function press() {
    if (!pairing || busy) return;
    setBusy(true);
    const outcome = await wakeOrUnlock(pairing, status);
    setBusy(false);
    toast.show({ message: wakeMessage(outcome, locked), duration: 5000 });
    onDone?.();
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={locked ? "Unlock your Mac" : "Wake your Mac"}
      accessibilityState={{ busy }}
      testID="wake-button"
      onPress={press}
      className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
    >
      {busy ? (
        <ActivityIndicator color={colors.mutedForeground} />
      ) : (
        <SymbolView
          {...symbolProps(locked ? "lock" : "power")}
          size={24}
          tintColor={locked ? colors.primary : colors.mutedForeground}
        />
      )}
    </Pressable>
  );
}
