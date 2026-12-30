import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Keycap } from "@/components/Keycap";
import { LevelMeter } from "@/components/LevelMeter";
import { PairForm } from "@/components/PairForm";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { getStatus, loadPairing, MacError, type MacFailure, type Pairing, savePairing, sendAction } from "@/lib/mac";
import { type Action, actionForKey, type MacStatus, predict } from "@/lib/remote";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useVolumeKeys } from "@/lib/volumeKeys";

const POLL_MS = 3000;

type Link = "connecting" | "ok" | MacFailure;

const linkText: Record<Link, string> = {
  connecting: "Connecting",
  ok: "Connected",
  unreachable: "Mac not reachable",
  badcode: "The code no longer matches",
  locked: "Locked out for 5 minutes",
};

export default function RemoteScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const [loaded, setLoaded] = useState(false);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<MacStatus | null>(null);
  const [link, setLink] = useState<Link>("connecting");
  // Only the newest request's answer is shown, so quick taps never make the level jump backwards.
  const latest = useRef(0);

  useEffect(() => {
    loadPairing().then((saved) => {
      setPairing(saved);
      setLoaded(true);
    });
  }, []);

  const run = useCallback(async (target: Pairing, action?: Action) => {
    const id = ++latest.current;
    try {
      const next = action ? await sendAction(target, action) : await getStatus(target);
      if (id !== latest.current) return;
      setStatus(next);
      setLink("ok");
    } catch (error) {
      if (id !== latest.current) return;
      setLink(error instanceof MacError ? error.kind : "unreachable");
    }
  }, []);

  // Keep the levels fresh while the app is open: the Mac's own keys change them too.
  useEffect(() => {
    if (!pairing || editing) return;
    run(pairing);
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (!timer) timer = setInterval(() => run(pairing), POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };
    if (AppState.currentState === "active") start();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        run(pairing);
        start();
      } else stop();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [pairing, editing, run]);

  function press(action: Action) {
    if (!pairing) return;
    if (status) setStatus(predict(status, action));
    run(pairing, action);
  }

  // The phone's own volume buttons work the Mac's volume while the remote is showing.
  useVolumeKeys(!!pairing && !editing, (key) => press(actionForKey(key)));

  function retry() {
    if (!pairing) return;
    setLink("connecting");
    run(pairing);
  }

  const showForm = loaded && (!pairing || editing);
  const problem = link !== "ok" && link !== "connecting";
  const volume = status?.volume ?? null;
  const muted = status?.muted ?? false;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="bg-background"
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          ...readable,
          flexGrow: 1,
          paddingTop: insets.top + space.inset,
          paddingBottom: insets.bottom + space.margin,
          paddingHorizontal: space.margin,
        }}
      >
        {showForm ? (
          <View className="flex-1 justify-center">
            <PairForm
              current={pairing}
              onCancel={pairing ? () => setEditing(false) : undefined}
              onPaired={(next) => {
                savePairing(next);
                setStatus(null);
                setLink("connecting");
                setPairing(next);
                setEditing(false);
              }}
            />
          </View>
        ) : (
          <>
            <View className="min-h-[44px] flex-row items-center gap-item">
              <View
                className={cn(
                  "rounded-full",
                  link === "ok" ? "bg-primary" : problem ? "bg-destructive" : "bg-muted-foreground",
                )}
                style={{ width: 10, height: 10 }}
              />
              <View className="flex-1">
                <Text numberOfLines={1} className="text-[17px] font-semibold text-foreground">
                  {status?.name ?? pairing?.name ?? "Your Mac"}
                </Text>
                <Text numberOfLines={1} className={cn("text-[13px]", problem ? "text-destructive" : "text-muted-foreground")}>
                  {linkText[link]}
                </Text>
              </View>
              {problem ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={retry}
                  className="min-h-[44px] items-center justify-center rounded-control bg-secondary px-inset active:opacity-70"
                >
                  <Text className="text-[15px] font-semibold text-foreground">Retry</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Change Mac"
                onPress={() => setEditing(true)}
                className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
              >
                <SymbolView {...symbolProps("gearshape")} size={24} tintColor={colors.mutedForeground} />
              </Pressable>
            </View>

            <View className="flex-1 justify-center py-group">
              <Text className="text-[15px] font-medium text-muted-foreground">{muted ? "Volume, muted" : "Volume"}</Text>
              <View className="flex-row items-baseline">
                <Text
                  className={cn("font-semibold", muted || volume === null ? "text-muted-foreground" : "text-foreground")}
                  style={{ fontSize: 120, lineHeight: 140, letterSpacing: -4, fontVariant: ["tabular-nums"] }}
                >
                  {volume === null ? "–" : volume}
                </Text>
                <Text className="pl-stack text-[28px] font-medium text-muted-foreground">%</Text>
              </View>
            </View>

            <View className="gap-group">
              <View className="gap-item">
                <LevelMeter level={volume} dimmed={muted || link !== "ok"} accessibilityLabel="Volume level" />
                <View className="flex-row gap-item pt-inline">
                  <Keycap
                    legend="Down"
                    symbol="speaker.wave.1"
                    android="volume_down"
                    accessibilityLabel="Volume down"
                    onPress={() => press("volume/down")}
                    height={132}
                  />
                  <Keycap
                    legend="Mute"
                    symbol="speaker.slash"
                    android="volume_off"
                    accessibilityLabel={muted ? "Unmute" : "Mute"}
                    lit={muted}
                    onPress={() => press("volume/mute")}
                    height={132}
                  />
                  <Keycap
                    legend="Up"
                    symbol="speaker.wave.3"
                    android="volume_up"
                    accessibilityLabel="Volume up"
                    onPress={() => press("volume/up")}
                    height={132}
                  />
                </View>
              </View>

              <View className="gap-item">
                <Text className="text-[15px] font-medium text-muted-foreground">Brightness</Text>
                {status && status.brightness !== null ? (
                  <LevelMeter level={status.brightness} dimmed={link !== "ok"} accessibilityLabel="Brightness level" />
                ) : null}
                <View className="flex-row gap-item pt-inline">
                  <Keycap
                    legend="Dimmer"
                    symbol="sun.min"
                    android="brightness_low"
                    accessibilityLabel="Brightness down"
                    onPress={() => press("brightness/down")}
                    height={104}
                  />
                  <Keycap
                    legend="Brighter"
                    symbol="sun.max"
                    android="brightness_high"
                    accessibilityLabel="Brightness up"
                    onPress={() => press("brightness/up")}
                    height={104}
                  />
                </View>
              </View>

              <View className="gap-item">
                <Text className="text-[15px] font-medium text-muted-foreground">Media</Text>
                {status?.keys === false ? (
                  <Text className="text-[13px] text-muted-foreground">
                    Your Mac is asking to allow these keys. On the Mac, open System Settings, Privacy & Security,
                    Accessibility and switch on python3.
                  </Text>
                ) : null}
                <View className="flex-row gap-item pt-inline">
                  <Keycap
                    legend="Rewind"
                    symbol="backward"
                    android="fast_rewind"
                    accessibilityLabel="Rewind"
                    onPress={() => press("media/rewind")}
                    height={104}
                  />
                  <Keycap
                    legend="Play / Pause"
                    symbol="playpause"
                    android="play_pause"
                    accessibilityLabel="Play or pause"
                    onPress={() => press("media/playpause")}
                    height={104}
                  />
                  <Keycap
                    legend="Forward"
                    symbol="forward"
                    android="fast_forward"
                    accessibilityLabel="Forward"
                    onPress={() => press("media/forward")}
                    height={104}
                  />
                </View>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
