import { useState } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { Text } from "@/components/ui/Text";
import { tick } from "@/lib/haptics";
import { clampSensitivity, SENSITIVITY_MAX, SENSITIVITY_MIN, SENSITIVITY_STEP, sensitivityAt } from "@/lib/pointer";

const THUMB = 24;

/** How fast the Mac's cursor follows the finger. Drag or tap anywhere along the track. */
export function SpeedSlider({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const [width, setWidth] = useState(0);
  const ratio = (value - SENSITIVITY_MIN) / (SENSITIVITY_MAX - SENSITIVITY_MIN);
  const label = `${value.toFixed(2).replace(/\.?0+$/, "")}×`;

  function set(next: number) {
    if (next === value) return;
    tick();
    onChange(next);
  }
  function at(x: number) {
    if (width > THUMB) set(sensitivityAt((x - THUMB / 2) / (width - THUMB)));
  }
  const drag = usePanGesture({ runOnJS: true, minDistance: 0, onBegin: (e) => at(e.x), onUpdate: (e) => at(e.x) });

  return (
    <View>
      <View className="flex-row items-center">
        <Text className="flex-1 text-[15px] font-medium text-muted-foreground">Cursor speed</Text>
        <Text className="text-[15px] font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>{label}</Text>
      </View>
      <GestureDetector gesture={drag}>
        <View
          testID="speed-slider"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Cursor speed"
          accessibilityValue={{ text: label }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) =>
            set(clampSensitivity(value + (e.nativeEvent.actionName === "increment" ? SENSITIVITY_STEP : -SENSITIVITY_STEP)))
          }
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          className="min-h-[44px] justify-center"
        >
          <View className="h-[6px] rounded-full bg-secondary" />
          <View className="absolute h-[6px] rounded-full bg-primary" style={{ left: 0, width: THUMB / 2 + ratio * Math.max(0, width - THUMB) }} />
          <View
            className="absolute rounded-full bg-foreground"
            style={{ width: THUMB, height: THUMB, left: ratio * Math.max(0, width - THUMB) }}
          />
        </View>
      </GestureDetector>
    </View>
  );
}
