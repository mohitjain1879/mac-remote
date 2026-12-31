import { SymbolView } from "expo-symbols";
import { router, useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Keyboard, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { KeepAwakeButton } from "@/components/KeepAwakeButton";
import { SpeedSlider } from "@/components/SpeedSlider";
import { Text } from "@/components/ui/Text";
import { WakeButton } from "@/components/WakeButton";
import { impact, tick } from "@/lib/haptics";
import { getStatus, loadPairing, MacError, type MacFailure, type Pairing, loadSensitivity, saveSensitivity, sendAction, createPointerSender } from "@/lib/mac";
import { DOUBLE_TAP_MS, HOLD_MS, PointerQueue, type PointerClick, type PointerSwipe, type PointerZoom, SCROLL_SPEED, SENSITIVITY_DEFAULT, swipeDirection, TAP_DISTANCE, textEdit, TwoFingers, ZoomTracker } from "@/lib/pointer";
import { SELECT_HOLD_MS, SelectionTouch, type TouchMode } from "@/lib/selection";
import { actionForKey } from "@/lib/remote";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";
import { useVolumeKeys } from "@/lib/volumeKeys";

const MANY_FINGERS_MS = 350;
const SENT_MS = 1200;
// Touch timing uses a clock that only moves forward; the wall clock can jump mid-touch.
const clock = () => performance.now();
const sentLabels: Partial<Record<PointerClick | PointerZoom | PointerSwipe, string>> = { left: "Click sent", double: "Double-click sent", right: "Right-click sent" };

const failures: Record<MacFailure, string> = {
  unreachable: "Mac not reachable",
  badcode: "The code no longer matches. Change Mac on the remote screen.",
  locked: "Locked out for 5 minutes",
  unsupported: "Install the updated Mac helper to use the touchpad.",
  denied: "Allow python3 in Accessibility on your Mac, then restart the helper.",
  control: "Your Mac could not move or click. Check the helper on your Mac.",
  notsetup: "Fingerprint unlock is not set up.",
  closed: "Fingerprint unlock is not set up.",
  refused: "Your Mac refused this phone.",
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
  // False on an older Mac helper, which cannot scroll or take three-finger swipes.
  const [canScroll, setCanScroll] = useState(true);
  const [canDrag, setCanDrag] = useState(false);
  const [touchMode, setTouchMode] = useState<TouchMode>("idle");
  const selection = useRef(new SelectionTouch());
  const origin = useRef({ x: 0, y: 0 });
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // What the phone last sent, shown briefly so a wrong click can be told apart from a wrong gesture.
  const [sent, setSent] = useState<string | null>(null);
  const sentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTap = useRef(0);

  const [lockState, setLockState] = useState<{ locked?: boolean | null; unlock?: boolean } | null>(null);
  const [keepAwake, setKeepAwake] = useState<boolean | undefined>(undefined);
  const awakeRevision = useRef(0);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const draftRef = useRef("");
  const [speed, setSpeed] = useState(SENSITIVITY_DEFAULT);
  const speedRef = useRef(SENSITIVITY_DEFAULT);
  const zoom = useRef(new ZoomTracker());
  const pinching = useRef(false);
  const two = useRef(new TwoFingers());
  const swiped = useRef(false);
  // When several fingers last did something; a tap or hold right after is part of that, not a click.
  const many = useRef(0);
  const alone = () => !pinching.current && clock() - many.current > MANY_FINGERS_MS;
  const queue = useRef<PointerQueue | null>(null);
  const cancelTouch = () => {
    clearTimeout(holdTimer.current);
    if (selection.current.cancel()) queue.current?.endDrag();
    setTouchMode("idle");
    setTouching(false);
  };
  const manyFingers = () => { many.current = clock(); cancelTouch(); };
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
      if (alive) { cancelTouch(); setLink(error instanceof MacError ? error.kind : "unreachable"); }
    };
    const sender = new PointerQueue(
      createPointerSender(pairing),
      failed,
      () => { if (alive) setLink("ok"); },
    );
    queue.current = sender;
    const check = async () => {
      if (checking) return;
      checking = true;
      const revision = awakeRevision.current;
      try {
        const status = await getStatus(pairing);
        if (alive) {
          setName(status.name);
          if (revision === awakeRevision.current) setKeepAwake(status.keepAwake);
          setCanType(!!status.keyboard);
          setCanScroll(!!status.gestures);
          setCanDrag(!!status.drag);
          setLockState({ locked: status.locked, unlock: status.unlock });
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
      clearTimeout(holdTimer.current);
      clearTimeout(tapTimer.current);
      clearTimeout(sentTimer.current);
      tapTimer.current = undefined;
      selection.current.cancel();
      setTouchMode("idle");
      sender.dispose();
      queue.current = null;
      checkRef.current = () => {};
    };
  }, [ready, pairing]);

  useVolumeKeys(ready, (key) => {
    if (pairing) void sendAction(pairing, actionForKey(key)).catch((error) => setLink(error instanceof MacError ? error.kind : "unreachable"));
  });

  const enabled = ready && link === "ok";
  function click(kind: PointerClick | PointerZoom | PointerSwipe) {
    if (!enabled) return;
    tick();
    queue.current?.click(kind);
    const label = sentLabels[kind];
    if (!label) return;
    setSent(label);
    clearTimeout(sentTimer.current);
    sentTimer.current = setTimeout(() => setSent(null), SENT_MS);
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
  function tap() {
    const now = clock();
    if (tapTimer.current && now - lastTap.current <= DOUBLE_TAP_MS) {
      clearTimeout(tapTimer.current);
      tapTimer.current = undefined;
      click("double");
    } else {
      if (tapTimer.current) { clearTimeout(tapTimer.current); click("left"); }
      lastTap.current = now;
      tapTimer.current = setTimeout(() => { tapTimer.current = undefined; click("left"); }, DOUBLE_TAP_MS);
    }
  }
  const pan = usePanGesture({
    enabled, runOnJS: true, minDistance: 0, maxPointers: 1, shouldCancelWhenOutside: true,
    onTouchesDown: (e) => {
      if (e.numberOfTouches !== 1) { manyFingers(); return; }
      if (!alone()) return;
      const finger = e.allTouches[0];
      if (!finger) return;
      origin.current = { x: finger.x, y: finger.y };
      selection.current.begin(clock());
      setTouching(true);
      setTouchMode("pending");
      clearTimeout(holdTimer.current);
      setSent(null);
      holdTimer.current = setTimeout(() => {
        selection.current.ready(clock(), canDrag);
        setTouchMode(selection.current.mode);
        if (selection.current.mode === "ready") tick();
        // Checked while the finger is still down, so a slow release alone never right-clicks.
        holdTimer.current = setTimeout(() => {
          selection.current.arm(clock());
          setTouchMode(selection.current.mode);
          if (selection.current.mode === "armed") impact();
        }, HOLD_MS - SELECT_HOLD_MS);
      }, SELECT_HOLD_MS);
    },
    onTouchesMove: (e) => {
      if (e.numberOfTouches !== 1) { manyFingers(); return; }
      const finger = e.allTouches[0];
      if (!finger || !alone()) return;
      const result = selection.current.update(finger.x - origin.current.x, finger.y - origin.current.y, clock(), canDrag);
      if (!result) return;
      setTouchMode(selection.current.mode);
      if (result.start) { tick(); queue.current?.startDrag(); }
      if (result.mode === "drag") queue.current?.drag(result.dx * speedRef.current, result.dy * speedRef.current);
      else queue.current?.move(result.dx * speedRef.current, result.dy * speedRef.current);
    },
    onTouchesUp: () => {
      clearTimeout(holdTimer.current);
      const action = selection.current.end(clock(), !alone());
      if (action === "release") queue.current?.endDrag();
      else if (action === "right") click("right");
      else if (action === "tap") tap();
      setTouchMode("idle");
      setTouching(false);
    },
    onTouchesCancel: cancelTouch,
    onFinalize: () => {
      if (selection.current.mode !== "idle") cancelTouch();
    },
  });
  const pinch = usePinchGesture({
    enabled: enabled && canType, runOnJS: true,
    onActivate: (e) => { pinching.current = true; manyFingers(); zoom.current.reset(); two.current.spread(e.scale); },
    onUpdate: (e) => {
      manyFingers();
      // Two fingers sliding together scroll; only fingers that clearly spread or close zoom.
      if (swiped.current || !two.current.spread(e.scale)) return;
      const steps = zoom.current.update(e.scaleChange);
      for (let i = 0; i < Math.abs(steps); i++) click(steps > 0 ? "zoomin" : "zoomout");
    },
    onFinalize: () => { pinching.current = false; manyFingers(); two.current.reset(); },
  });
  const scroll = usePanGesture({
    enabled: enabled && canScroll, runOnJS: true, minDistance: TAP_DISTANCE, minPointers: 2, maxPointers: 2, averageTouches: true,
    onUpdate: (e) => {
      manyFingers();
      if (two.current.moved(e.translationX, e.translationY)) queue.current?.scroll(e.changeX * SCROLL_SPEED, e.changeY * SCROLL_SPEED);
    },
    onFinalize: () => two.current.reset(),
  });
  const swipe = usePanGesture({
    enabled: enabled && canScroll, runOnJS: true, minDistance: TAP_DISTANCE, minPointers: 3, maxPointers: 3,
    onActivate: () => { swiped.current = false; },
    onUpdate: (e) => {
      manyFingers();
      // One swipe per touch: lift the fingers to swipe again.
      const direction = swiped.current ? null : swipeDirection(e.translationX, e.translationY);
      if (!direction) return;
      swiped.current = true;
      click(direction);
    },
    onFinalize: () => { swiped.current = false; },
  });
  const gesture = useSimultaneousGestures(pinch, scroll, swipe, pan);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1 bg-background" style={{ flex: 1, paddingTop: insets.top + space.inset, paddingBottom: insets.bottom + space.margin, paddingHorizontal: space.margin }}>
      <View className="flex-row items-center gap-stack">
        <Pressable accessibilityRole="button" accessibilityLabel="Back to remote" onPress={() => router.canGoBack() ? router.back() : router.replace("/")} className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary">
          <SymbolView {...symbolProps("chevron.left", { android: "arrow_back" })} size={24} tintColor={colors.foreground} />
        </Pressable>
        <Text className="flex-1 text-[22px] font-semibold text-foreground">Touchpad</Text>
        <WakeButton pairing={pairing} status={lockState} onDone={() => checkRef.current()} />
        <KeepAwakeButton pairing={pairing} active={keepAwake} onChange={(next) => { awakeRevision.current++; setKeepAwake(next); }} />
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
        <Text className="flex-1 text-[15px] text-muted-foreground">{link === "ok" ? (!canType ? "Update the Mac helper to type and zoom" : !canScroll ? "Update the Mac helper to scroll and swipe" : !canDrag ? "Update the Mac helper to select text" : name) : link === "connecting" ? "Connecting" : failures[link]}</Text>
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
        <View testID="touch-surface" accessible accessibilityLabel="Mac touchpad" accessibilityHint="Slide to move. Tap to click. Double tap to double click. Hold then drag to select text. Hold still and release to right click. Slide two fingers to scroll. Pinch to zoom. Swipe three fingers up, left or right." className={touching ? "flex-1 items-center justify-center rounded-card bg-secondary" : "flex-1 items-center justify-center rounded-card bg-card"}>
          <SymbolView {...symbolProps("cursorarrow", { android: "arrow_selector_tool" })} size={40} tintColor={colors.mutedForeground} />
          <Text className="mt-item text-[17px] text-muted-foreground">{touchMode === "drag" ? "Selecting" : touchMode === "armed" ? "Release to right-click" : touchMode === "ready" ? "Ready to select" : sent ?? "Slide to move"}</Text>
        </View>
      </GestureDetector>
      {typing ? null : (
        <>
          <Text className="pt-item text-center text-[13px] text-muted-foreground">{canDrag ? "Tap / double tap · Hold then drag to select" : "Tap to click · Double tap to double-click"}</Text>
          <Text className="pb-item text-center text-[13px] text-muted-foreground">Hold still and release to right-click
          </Text>
          <Text className="pb-item text-center text-[13px] text-muted-foreground">Two fingers scroll / pinch · Three fingers swipe</Text>
          <SpeedSlider value={speed} onChange={changeSpeed} />
        </>
      )}
    </KeyboardAvoidingView>
  );
}