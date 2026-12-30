import { View } from "react-native";

import { litSegments, SEGMENTS } from "@/lib/remote";
import { cn } from "@/lib/utils";

type LevelMeterProps = {
  /** 0-100, or null when the level is not known. */
  level: number | null;
  /** Drawn quieter: the sound is muted or the Mac is not answering. */
  dimmed?: boolean;
  accessibilityLabel: string;
};

/** Sixteen squares, like the Mac's own volume and brightness display. */
export function LevelMeter({ level, dimmed, accessibilityLabel }: LevelMeterProps) {
  const lit = level === null ? 0 : litSegments(level);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={level === null ? undefined : { min: 0, max: 100, now: level }}
      className="flex-row"
      style={{ gap: 3 }}
    >
      {Array.from({ length: SEGMENTS }, (_, index) => (
        <View
          key={index}
          className={cn("flex-1", index < lit ? (dimmed ? "bg-muted-foreground/60" : "bg-foreground") : "bg-secondary")}
          style={{ height: 10, borderRadius: 2 }}
        />
      ))}
    </View>
  );
}
