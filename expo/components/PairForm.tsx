import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View, type TextInputInstance } from "react-native";

import { getStatus, MacError, type Pairing } from "@/lib/mac";
import { PairingAttempt } from "@/lib/pairing";
import { discoveredBase, type NearbyMac } from "@/lib/discoveryRules";
import { normalizeAddress, normalizeCode } from "@/lib/remote";
import { useThemeColors } from "@/lib/theme";

import { Input } from "./ui/Input";
import { Text } from "./ui/Text";

type PairFormProps = {
  /** The pairing being changed, when there is one. */
  current: Pairing | null;
  selected?: NearbyMac;
  cancelLabel?: string;
  onPaired: (pairing: Pairing) => void;
  onCancel?: () => void;
};

/** Address and code of the Mac helper; checks them against the Mac before saving. */
export function PairForm({ current, selected, cancelLabel = "Cancel", onPaired, onCancel }: PairFormProps) {
  const colors = useThemeColors();
  const [address, setAddress] = useState(selected ? discoveredBase(selected) : current ? current.base.replace(/^http:\/\//, "").replace(/:8765$/, "") : "");
  const [code, setCode] = useState(selected ? "" : current?.code ?? "");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = useRef(new PairingAttempt());
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; attempt.current.cancel(); }; }, []);
  const codeField = useRef<TextInputInstance>(null);

  async function connect() {
    if (busyRef.current) return;
    const base = normalizeAddress(address);
    const digits = normalizeCode(code);
    setAddressError(base ? null : "Enter the address the Mac showed, like 192.168.1.20");
    setCodeError(digits ? null : "The code is 4 digits");
    if (!base || !digits) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const next = await attempt.current.connect(base, digits, getStatus);
      if (next && alive.current) onPaired(next);
    } catch (error) {
      if (!alive.current) return;
      const kind = error instanceof MacError ? error.kind : "unreachable";
      if (kind === "badcode") setCodeError("That code doesn't match the one on the Mac");
      else if (kind === "locked") setCodeError("Too many wrong codes. Try again in 5 minutes");
      else setAddressError("No Mac answered at that address. Check both are on the same Wi-Fi and the Mac is awake");
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return (
    <View className="gap-group">
      <View className="gap-stack">
        <Text className="text-[28px] font-semibold leading-[34px] text-foreground">{selected ? selected.name : "Connect to your Mac"}</Text>
        <Text className="text-[15px] leading-[21px] text-muted-foreground">
          {selected ? "Enter the four-digit code shown on this Mac to connect." : "Set up the helper on your Mac first. It shows an address and a code to type here."}
        </Text>
      </View>

      <View className="gap-inset">
        {!selected ? <View className="gap-stack">
          <Text className="text-[13px] font-medium text-muted-foreground">Address</Text>
          <Input
            value={address}
            onChangeText={setAddress}
            placeholder="192.168.1.20"
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="next"
            onSubmitEditing={() => codeField.current?.focus()}
            accessibilityLabel="Mac address"
            className="min-h-[52px] text-[17px]"
          />
          {addressError ? <Text className="text-[13px] leading-[18px] text-destructive">{addressError}</Text> : null}
        </View> : null}
        {selected && addressError ? <Text className="text-[13px] leading-[18px] text-destructive">{addressError}</Text> : null}
        <View className="gap-stack">
          <Text className="text-[13px] font-medium text-muted-foreground">Code</Text>
          <Input
            ref={codeField}
            value={code}
            onChangeText={setCode}
            placeholder="4 digits"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="number-pad"
            maxLength={5}
            returnKeyType="done"
            onSubmitEditing={connect}
            accessibilityLabel="Pairing code"
            className="min-h-[52px] text-[17px]"
            style={{ fontVariant: ["tabular-nums"], letterSpacing: 2 }}
          />
          {codeError ? <Text className="text-[13px] leading-[18px] text-destructive">{codeError}</Text> : null}
        </View>
      </View>

      <View className="gap-stack">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy }}
          onPress={connect}
          className="min-h-[52px] flex-row items-center justify-center gap-stack rounded-control bg-primary active:opacity-80"
        >
          {busy ? <ActivityIndicator color={colors.primaryForeground} /> : null}
          <Text className="text-[17px] font-semibold text-primary-foreground">{busy ? "Connecting" : "Connect"}</Text>
        </Pressable>
        {onCancel ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => { attempt.current.cancel(); onCancel(); }}
            className="min-h-[44px] items-center justify-center rounded-control active:bg-secondary"
          >
            <Text className="text-[17px] text-foreground">{cancelLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
