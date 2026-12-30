import { SymbolView } from "expo-symbols";
import { router, useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Keyboard, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { GestureDetector, useCompetingGestures, useExclusiveGestures, useLongPressGesture, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SpeedSlider } from "@/components/SpeedSlider";
import { Text } from "@/components/ui/Text";
import { tick } from "@/lib/haptics";
import { getStatus, loadPairing, MacError, type MacFailure, type Pairing, loadSensitivity, saveSensitivity, sendAction, sendPointer } from "@/lib/mac";
import { DOUBLE_TAP_MS, HOLD_MS, PointerQueue, type PointerClick, recognizedClick, SENSITIVITY_DEFAULT, TAP_DISTANCE, textEdit, ZoomTracker } from "@/lib/pointer";
import { actionForKey } from "@/lib/remote";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";
import { useVolumeKeys } from "@/lib/volumeKeys";

const failures: Record<MacFailure, string> = {
  unreachable: "Mac not reachable",
  badcode: "The code no longer matches. Change Mac on the remote screen.",
  locked: "Locked out for 5 minutes",
  unsupported: "Install the updated Mac helper to use the touchpad.",
  denied: "Allow python3 in Accessibility on your Mac, then restart the helper.",
  control: "Your Mac could not move or click. Check the helper on your Mac.",
};

export default function TouchpadScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === "active");
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [name, setName] = useState("Your Mac");
  const [link, setLink] = useState<"connecting" | "ok" | MacFailure>("connecting");
  const [touching, setTouching] = useState(false);
  // False on an older Mac helper, which can move and click but not type or zoom.
  const [canType, setCanType] = useState(true);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const draftRef = useRef("");
  const [speed, setSpeed] = useState(SENSITIVITY_DEFAULT);
  const speedRef = useRef(SENSITIVITY_DEFAULT);
  const zoom = useRef(new ZoomTracker());
  const pinching = useRef(false);
  const queue = useRef<PointerQueue | null>(null);
  const checkRef = useRef<() => void>(() => {});
  const ready = focused && active && !!pairing;

  useEffect(() => {
    let alive = true;
    loadPairing().then((saved) => {
      if (!alive) return;
      setPairing(saved);
      if (!saved) setLink("badcode");
    });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    loadSensitivity().then((saved) => {
      if (!alive) return;
      speedRef.current = saved;
      setSpeed(saved);
    });
    // Closing the phone's keyboard also puts the typing field away.
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      alive = false;
      hidden.remove();
    };
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!ready || !pairing) return;
    let alive = true;
    let checking = false;
    const failed = (error: unknown) => {
      if (alive) setLink(error instanceof MacError ? error.kind : "unreachable");
    };
    const sender = new PointerQueue(
      (command, signal) => sendPointer(pairing, command, signal),
      failed,
      () => { if (alive) setLink("ok"); },
    );
    queue.current = sender;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const status = await getStatus(pairing);
        if (alive) {
          setName(status.name);
          setCanType(!!status.keyboard);
          setLink(!status.pointer ? "unsupported" : status.keys === false ? "denied" : "ok");
        }
      } catch (error) { failed(error); }
      finally { checking = false; }
    };
    checkRef.current = () => { setLink("connecting"); void check(); };
    void check();
    const timer = setInterval(check, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
      sender.dispose();
      queue.current = null;
      checkRef.current = () => {};
    };
  }, [ready, pairing]);

  useVolumeKeys(ready, (key) => {
    if (pairing) void sendAction(pairing, actionForKey(key)).catch((error) => setLink(error instanceof MacError ? error.kind : "unreachable"));
  });

  const enabled = ready && link === "ok";
  function click(kind: PointerClick | "zoomin" | "zoomout") {
    if (!enabled) return;
    tick();
    queue.current?.click(kind);
  }
  function changeSpeed(next: number) {
    speedRef.current = next;
    setSpeed(next);
    saveSensitivity(next);
  }
  function setText(next: string) {
    draftRef.current = next;
    setDraft(next);
  }
  function typed(next: string) {
    const edit = textEdit(draftRef.current, next);
    setText(next);
    if (enabled) queue.current?.type(edit.backspaces, edit.text);
  }
  function toggleKeyboard() {
    if (typing) Keyboard.dismiss();
    setText("");
    setTyping(!typing);
  }
  const pan = usePanGesture({
    enabled, runOnJS: true, minDistance: TAP_DISTANCE, maxPointers: 1,
    onBegin: () => setTouching(true),
    onUpdate: (e) => { if (!pinching.current) queue.current?.move(e.changeX * speedRef.current, e.changeY * speedRef.current); },
    onFinalize: () => setTouching(false),
  });
  const single = useTapGesture({
    enabled, runOnJS: true, maxDistance: TAP_DISTANCE, maxDuration: HOLD_MS - 1,
    onDeactivate: (e) => { if (recognizedClick("left", e.canceled)) click("left"); },
  });
  const double = useTapGesture({
    enabled, runOnJS: true, numberOfTaps: 2, maxDelay: DOUBLE_TAP_MS,
    maxDistance: TAP_DISTANCE, maxDuration: HOLD_MS - 1,
    onDeactivate: (e) => { if (recognizedClick("double", e.canceled)) click("double"); },
  });
  const hold = useLongPressGesture({
    enabled, runOnJS: true, minDuration: HOLD_MS, maxDistance: TAP_DISTANCE,
    onActivate: () => { if (!pinching.current) click("right"); },
  });
  const pinch = usePinchGesture({
    enabled: enabled && canType, runOnJS: true,
    onActivate: () => { pinching.current = true; zoom.current.reset(); },
    onUpdate: (e) => {
      const steps = zoom.current.update(e.scaleChange);
      for (let i = 0; i < Math.abs(steps); i++) click(steps > 0 ? "zoomin" : "zoomout");
    },
    onFinalize: () => { pinching.current = false; },
  });
  const taps = useExclusiveGestures(double, single);
  const touch = useCompetingGestures(pan, hold, taps);
  const gesture = useSimultaneousGestures(pinch, touch);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1 bg-background" style={{ flex: 1, paddingTop: insets.top + space.inset, paddingBottom: insets.bottom + space.margin, paddingHorizontal: space.margin }}>
      <View className="flex-row items-center gap-item">
        <Pressable accessibilityRole="button" accessibilityLabel="Back to remote" onPress={() => router.canGoBack() ? router.back() : router.replace("/")} className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary">
          <SymbolView {...symbolProps("chevron.left", { android: "arrow_back" })} size={24} tintColor={colors.foreground} />
        </Pressable>
        <Text className="flex-1 text-[22px] font-semibold text-foreground">Touchpad</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={typing ? "Hide keyboard" : "Type on your Mac"}
          accessibilityState={{ disabled: !enabled || !canType, selected: typing }}
          disabled={!enabled || !canType}
          onPress={toggleKeyboard}
          className={typing ? "min-h-[44px] min-w-[44px] items-center justify-center rounded-control bg-secondary" : "min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"}
          style={{ opacity: enabled && canType ? 1 : 0.4 }}
        >
          <SymbolView {...symbolProps("keyboard")} size={24} tintColor={typing ? colors.primary : colors.foreground} />
        </Pressable>
      </View>
      <View className="flex-row items-center gap-item py-item">
        <View className={link === "ok" ? "h-[8px] w-[8px] rounded-full bg-primary" : "h-[8px] w-[8px] rounded-full bg-muted-foreground"} />
        <Text className="flex-1 text-[15px] text-muted-foreground">{link === "ok" ? (canType ? name : "Update the Mac helper to type and zoom") : link === "connecting" ? "Connecting" : failures[link]}</Text>
        {link !== "ok" && link !== "connecting" ? (
          <Pressable accessibilityRole="button" onPress={() => checkRef.current()} className="min-h-[44px] justify-center rounded-control bg-secondary px-item active:opacity-70">
            <Text className="text-[15px] text-foreground">Retry</Text>
          </Pressable>
        ) : null}
      </View>
      {typing ? (
        <TextInput
          testID="mac-keyboard"
          autoFocus
          value={draft}
          onChangeText={typed}
          onKeyPress={(e) => {
            // Backspace on an empty field still deletes on the Mac.
            if (e.nativeEvent.key === "Backspace" && draftRef.current === "" && enabled) queue.current?.type(1, "");
          }}
          onSubmitEditing={() => {
            if (enabled) queue.current?.type(0, "\n");
            setText("");
          }}
          submitBehavior="submit"
          blurOnSubmit={false}
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          returnKeyType="send"
          accessibilityLabel="Text to type on your Mac"
          placeholder="Type here, it appears on your Mac"
          placeholderTextColor={colors.mutedForeground}
          className="mb-item min-h-[44px] rounded-control bg-card px-inset text-[17px] text-foreground"
        />
      ) : null}
      <GestureDetector gesture={gesture}>
        <View testID="touch-surface" accessible accessibilityLabel="Mac touchpad" accessibilityHint="Slide to move. Tap to click. Double tap to double click. Hold to right click. Pinch to zoom." className={touching ? "flex-1 items-center justify-center rounded-card bg-secondary" : "flex-1 items-center justify-center rounded-card bg-card"}>
          <SymbolView {...symbolProps("cursorarrow", { android: "arrow_selector_tool" })} size={40} tintColor={colors.mutedForeground} />
          <Text className="mt-item text-[17px] text-muted-foreground">Slide to move</Text>
        </View>
      </GestureDetector>
      {typing ? null : (
        <>
          <Text className="py-item text-center text-[13px] text-muted-foreground">Tap to click · Double tap · Hold to right-click · Pinch to zoom</Text>
          <SpeedSlider value={speed} onChange={changeSpeed} />
        </>
      )}
    </KeyboardAvoidingView>
  );
}