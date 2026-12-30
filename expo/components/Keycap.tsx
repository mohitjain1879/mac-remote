import { type SFSymbol, SymbolView } from "expo-symbols";
import type { AndroidSymbol } from "expo-symbols";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { tick } from "@/lib/haptics";
import { tempo } from "@/lib/motion";
import { symbolProps } from "@/lib/symbols";
import { radius, useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

import { Text } from "./ui/Text";

type KeycapProps = {
  /** The legend under the symbol, as printed on a key. */
  legend: string;
  symbol: SFSymbol;
  android: AndroidSymbol;
  onPress: () => void;
  /** Read out by the screen reader: what the key does. */
  accessibilityLabel: string;
  /** Shows the key's small light, as on Caps Lock: undefined for a key without one. */
  lit?: boolean;
  /** A fixed least height; without it the key fills the row it sits in. */
  height?: number;
  className?: string;
  disabled?: boolean;
};

const SPRING = { dampingRatio: 1, duration: tempo.press };

/** One key from the Mac's keyboard: black cap, white legend, dips when pressed. */
export function Keycap({ legend, symbol, android, onPress, accessibilityLabel, lit, height, className, disabled = false }: KeycapProps) {
  const colors = useThemeColors();
  const pressed = useSharedValue(0);
  const dip = useAnimatedStyle(() => ({
    flex: 1,
    transform: [{ scale: 1 - pressed.value * 0.04 }],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, ...(lit === undefined ? {} : { selected: lit }) }}
      disabled={disabled}
      onPressIn={() => {
        pressed.value = withSpring(1, SPRING);
        tick();
      }}
      onPressOut={() => {
        pressed.value = withSpring(0, SPRING);
      }}
      onPress={onPress}
      className={cn("flex-1", disabled && "opacity-40", className)}
      style={height === undefined ? undefined : { minHeight: height }}
    >
      <Animated.View style={dip}>
        <View
          className="flex-1 justify-between border border-border bg-card p-inset"
          style={{ borderRadius: radius.card }}
        >
          <View className="flex-row items-start justify-between">
            <SymbolView {...symbolProps(symbol, { android })} size={34} tintColor={colors.foreground} />
            {lit === undefined ? undefined : (
              <View
                className={cn("rounded-full", lit ? "bg-primary" : "bg-secondary")}
                style={{ width: 8, height: 8, marginTop: 4, marginRight: 2 }}
              />
            )}
          </View>
          <Text numberOfLines={1} className="text-[13px] font-medium text-muted-foreground">{legend}</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}
