import { useEffect, useRef, useState } from "react";
import { AppState, FlatList, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { discoveryAvailable, startDiscovery } from "@/lib/discovery";
import { SCAN_MS, updateNearby, type NearbyMac } from "@/lib/discoveryRules";
import { readable } from "@/lib/layout";
import type { Pairing } from "@/lib/mac";
import { space } from "@/lib/theme";
import { PairForm } from "./PairForm";
import { UnlockSetup } from "./UnlockSetup";
import { Text } from "./ui/Text";

let scanCounter = 0;
type State = "intro" | "scanning" | "done" | "failed" | "denied" | "unavailable";
export function PairSetup({ current, onPaired, onCancel }: { current: Pairing | null; onPaired: (pairing: Pairing) => void; onCancel?: () => void }) {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<State>("intro");
  const [mode, setMode] = useState<"discovery" | "manual" | "selected">("discovery");
  const [devices, setDevices] = useState<NearbyMac[]>([]);
  const [selected, setSelected] = useState<NearbyMac>();
  const revision = useRef(0);
  const stop = useRef<() => void>(() => {});
  function cancelScan() { revision.current++; stop.current(); stop.current = () => {}; }
  useEffect(() => {
    const sub = AppState.addEventListener("change", (value) => {
      if (value !== "active") { revision.current++; stop.current(); setState((v) => v === "scanning" ? "done" : v); }
    });
    return () => { revision.current++; stop.current(); sub.remove(); };
  }, []);
  async function scan() {
    cancelScan();
    if (!discoveryAvailable) { setDevices([]); setState("unavailable"); return; }
    const id = ++revision.current;
    const token = String(++scanCounter);
    const controller = new AbortController();
    let cleanup = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    stop.current = () => { controller.abort(); cleanup(); if (timer) clearTimeout(timer); };
    setDevices([]); setState("scanning");
    try {
      cleanup = await startDiscovery(token, (event) => {
        if (revision.current !== id) return;
        if (event.kind === "error") { cancelScan(); setState(event.reason === "denied" ? "denied" : "failed"); return; }
        setDevices((list) => updateNearby(list, token, event));
      }, controller.signal);
      if (revision.current !== id) { cleanup(); return; }
      timer = setTimeout(() => { if (revision.current === id) { cancelScan(); setState("done"); } }, SCAN_MS);
    } catch (error) {
      if (revision.current !== id) return;
      cancelScan();
      setState(error instanceof Error && (error.message === "denied" || (error as Error & { code?: string }).code === "denied") ? "denied" : "failed");
    }
  }
  const manual = () => { cancelScan(); setMode("manual"); };
  const back = () => { setSelected(undefined); setMode("discovery"); setState("intro"); };
  const contentContainerStyle = { ...readable, flexGrow: 1, paddingTop: insets.top + space.group, paddingBottom: insets.bottom + space.margin, paddingHorizontal: space.margin };
  if (mode !== "discovery") return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={contentContainerStyle}>
    <View className="flex-1 justify-center gap-group">
      <PairForm key={mode === "selected" ? selected?.id : "manual"} current={current} selected={mode === "selected" ? selected : undefined} onPaired={onPaired} onCancel={back} cancelLabel="Back to nearby Macs" />
      {current ? <UnlockSetup pairing={current} /> : null}
    </View>
  </ScrollView>;
  const message = state === "intro" ? "Find Macs running Mac Remote on your Wi-Fi or phone hotspot. We’ll ask for local network access only if your phone needs it."
    : state === "scanning" ? "Looking for Macs on your network…"
    : state === "denied" ? "Local network access is not allowed. Enable it in your phone's app settings to find or connect to your Mac."
    : state === "unavailable" ? "Nearby discovery isn't available in this version of the app. You can enter the Mac's address and code manually."
    : state === "failed" ? "Couldn't look for Macs. Check your network, or enter the address and code manually."
    : devices.length ? "Choose your Mac, then enter its code." : "No Macs found. Make sure the helper is running and your Mac is awake on the same network.";
  const action = (label: string, onPress: () => void, primary = false) => <Pressable accessibilityRole="button" onPress={onPress} className={primary ? "min-h-[52px] items-center justify-center rounded-control bg-primary active:opacity-80" : "min-h-[44px] items-center justify-center rounded-control active:bg-secondary"}><Text className={primary ? "text-[17px] font-semibold text-primary-foreground" : "text-[17px] text-foreground"}>{label}</Text></Pressable>;
  return <FlatList data={devices} keyExtractor={(d) => d.id} contentContainerStyle={contentContainerStyle} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<View className="gap-stack pb-group"><Text className="text-[28px] font-semibold leading-[34px] text-foreground">Find your Mac</Text><Text className="text-[15px] leading-[21px] text-muted-foreground">{message}</Text></View>}
    ListEmptyComponent={state === "scanning" ? <View accessibilityLabel="Looking for Macs" className="gap-item"><View className="min-h-[64px] rounded-control bg-muted" /><View className="min-h-[64px] rounded-control bg-muted" /></View> : undefined}
    ItemSeparatorComponent={() => <View className="h-[12px]" />}
    renderItem={({ item: device }) => <Pressable accessibilityRole="button" accessibilityLabel={`Connect to ${device.name} at ${device.host}`} onPress={() => { cancelScan(); setSelected(device); setMode("selected"); }} className="min-h-[64px] justify-center gap-stack rounded-control bg-card px-inset py-item active:bg-secondary"><Text className="text-[17px] font-semibold text-foreground">{device.name}</Text>{devices.filter((d) => d.name === device.name).length > 1 ? <Text className="text-[15px] text-muted-foreground">{device.host}</Text> : null}</Pressable>}
    ListFooterComponentStyle={{ flexGrow: 1, justifyContent: "flex-end" }}
    ListFooterComponent={<View className="gap-stack pt-group">
      {state !== "scanning" && state !== "unavailable" ? action(state === "intro" ? "Find my Mac" : "Try again", scan, true) : null}
      {(state === "done" && !devices.length) || state === "failed" || state === "denied" || state === "unavailable" ? action("Enter address manually", manual, state === "unavailable") : null}
      {action("Can't find your device?", manual)}
      {current ? action("Edit saved address", manual) : null}
      {onCancel ? action("Cancel", () => { cancelScan(); onCancel(); }) : null}
      {current ? <View className="pt-group"><UnlockSetup pairing={current} /></View> : null}
    </View>}
  />;
}
