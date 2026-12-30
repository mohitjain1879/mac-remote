import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import type { Pairing } from "@/lib/mac";
import { useThemeColors } from "@/lib/theme";
import { setUpUnlock } from "@/lib/unlock";

import { Text } from "./ui/Text";

type Outcome = Awaited<ReturnType<typeof setUpUnlock>>;

export function setupMessage(outcome: Outcome): string {
  switch (outcome) {
    case "ready": return "Fingerprint unlock is ready. Tap the lock icon when your Mac is locked.";
    case "closed": return "Your Mac isn't waiting for a phone. In Terminal on the Mac run the command above, then tap this again within two minutes.";
    case "nofingerprint": return "This phone has no fingerprint to use. Add one in the phone's settings, and make sure this is the latest Mac Remote app.";
    case "cancelled": return "Fingerprint not confirmed. Try again.";
    case "unsupported": return "Update the Mac helper first.";
    case "badcode": return "The code no longer matches. Connect again first.";
    case "locked": return "Locked out for 5 minutes.";
    default: return "Mac not reachable. Check both are on the same Wi-Fi and the Mac is awake.";
  }
}

/** Registers this phone with the Mac for fingerprint unlock; shown in Settings for a connected Mac. */
export function UnlockSetup({ pairing }: { pairing: Pairing }) {
  const colors = useThemeColors();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function setUp() {
    if (busy) return;
    setBusy(true);
    setOutcome(await setUpUnlock(pairing));
    setBusy(false);
  }

  return (
    <View className="gap-stack border-t border-border pt-group">
      <Text className="text-[17px] font-semibold text-foreground">Fingerprint unlock</Text>
      <Text className="text-[15px] leading-[21px] text-muted-foreground">
        Unlock your Mac with this phone's fingerprint. First, in Terminal on the Mac, run:
      </Text>
      <Text selectable className="text-[15px] leading-[21px] text-foreground">bash mac-app/install.sh --unlock</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy }}
        onPress={setUp}
        className="min-h-[52px] flex-row items-center justify-center gap-stack rounded-control bg-secondary active:opacity-70"
      >
        {busy ? <ActivityIndicator color={colors.foreground} /> : null}
        <Text className="text-[17px] font-semibold text-foreground">Set up fingerprint unlock</Text>
      </Pressable>
      {outcome ? (
        <Text
          accessibilityLiveRegion="polite"
          className={outcome === "ready" ? "text-[13px] leading-[18px] text-foreground" : "text-[13px] leading-[18px] text-destructive"}
        >
          {setupMessage(outcome)}
        </Text>
      ) : null}
    </View>
  );
}
