import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";

import { displayUnit, formatTelemetry, PARAMETER_META, type GaugeConfig, type TelemetrySnapshot, type UnitSystem } from "@/lib/n54-data";

const COLORS = {
  panel: "#171A19",
  panelRaised: "#202522",
  track: "#3B403C",
  text: "#F7F4ED",
  muted: "#89918B",
  accent: "#B9F227",
  red: "#FF5C5C",
};

type N54GaugeProps = {
  config: GaugeConfig;
  telemetry: TelemetrySnapshot;
  units: UnitSystem;
  size?: number;
  onPress?: () => void;
};

function polarToCartesian(cx: number, cy: number, radius: number, angle: number) {
  const radians = ((angle - 90) * Math.PI) / 180;
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) };
}

function arcPath(cx: number, cy: number, radius: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return [`M ${start.x} ${start.y}`, `A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`].join(" ");
}

function GaugeNeedle({ size, progress, color }: { size: number; progress: number; color: string }) {
  const center = size / 2;
  const angle = -135 + Math.min(Math.max(progress, 0), 1) * 270;
  const end = polarToCartesian(center, center, size * 0.31, angle + 90);
  return (
    <>
      <Line x1={center} y1={center} x2={end.x} y2={end.y} stroke={color} strokeWidth={2.6} strokeLinecap="round" />
      <Circle cx={center} cy={center} r={4.6} fill={COLORS.panel} stroke={color} strokeWidth={2} />
    </>
  );
}

export function N54Gauge({ config, telemetry, units, size = 182, onPress }: N54GaugeProps) {
  const meta = PARAMETER_META[config.parameter];
  const value = telemetry[config.parameter];
  const progress = Number.isFinite(value) ? ((value as number) - meta.min) / (meta.max - meta.min) : 0;
  const shownValue = formatTelemetry(config.parameter, value, units);
  const unit = displayUnit(config.parameter, units);
  const isRedline = Number.isFinite(value) && config.parameter === "rpm" && (value as number) > 6500;
  const accent = isRedline ? COLORS.red : config.accent;

  if (config.mode === "digital") {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.digital, { borderColor: pressed ? accent : "#2D332F", opacity: pressed ? 0.86 : 1 }]}>
        <View style={styles.digitalTop}>
          <Text style={styles.eyebrow}>{config.label.toUpperCase()}</Text>
          <Text style={[styles.tapHint, { color: accent }]}>CONFIG</Text>
        </View>
        <View style={styles.digitalValueRow}>
          <Text style={[styles.digitalValue, { color: accent }]}>{shownValue}</Text>
          <Text style={styles.digitalUnit}>{unit}</Text>
        </View>
        <View style={styles.digitalTrack}>
          <View style={[styles.digitalTrackFill, { width: `${Math.min(Math.max(progress, 0.03), 1) * 100}%`, backgroundColor: accent }]} />
        </View>
        <Text style={styles.digitalNote}>{meta.note}</Text>
      </Pressable>
    );
  }

  const ticks = Array.from({ length: 9 }, (_, index) => index);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.analog, { width: size, height: size, opacity: pressed ? 0.87 : 1 }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Path d={arcPath(size / 2, size / 2, size * 0.39, -135, 135)} fill="none" stroke={COLORS.track} strokeWidth={8} strokeLinecap="round" />
        <Path d={arcPath(size / 2, size / 2, size * 0.39, -135, -135 + Math.max(0, Math.min(progress, 1)) * 270)} fill="none" stroke={accent} strokeWidth={8} strokeLinecap="round" />
        {ticks.map((tick) => {
          const angle = -135 + tick * 33.75;
          const outer = polarToCartesian(size / 2, size / 2, size * 0.44, angle + 90);
          const inner = polarToCartesian(size / 2, size / 2, size * 0.36, angle + 90);
          return <Line key={tick} x1={outer.x} y1={outer.y} x2={inner.x} y2={inner.y} stroke={tick > 7 ? COLORS.red : COLORS.muted} strokeWidth={tick % 2 === 0 ? 2 : 1} />;
        })}
        <GaugeNeedle size={size} progress={progress} color={accent} />
      </Svg>
      <View style={styles.analogCenter}>
        <Text style={styles.analogLabel}>{config.label.toUpperCase()}</Text>
        <Text style={[styles.analogValue, { color: accent }]}>{shownValue}</Text>
        <Text style={styles.analogUnit}>{unit}</Text>
      </View>
      <Text style={styles.analogConfig}>TAP TO CONFIGURE</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  analog: { borderRadius: 999, backgroundColor: COLORS.panel, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#2D332F", overflow: "hidden" },
  analogCenter: { position: "absolute", top: "36%", alignItems: "center" },
  analogLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.3 },
  analogValue: { fontSize: 34, lineHeight: 38, fontWeight: "900", fontVariant: ["tabular-nums"] },
  analogUnit: { color: COLORS.text, fontSize: 11, fontWeight: "700", letterSpacing: 0.8 },
  analogConfig: { position: "absolute", bottom: 19, color: COLORS.muted, fontSize: 8, fontWeight: "800", letterSpacing: 1 },
  digital: { backgroundColor: COLORS.panelRaised, borderRadius: 16, borderWidth: 1, padding: 14, minHeight: 118, justifyContent: "space-between", flex: 1 },
  digitalTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  eyebrow: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  tapHint: { fontSize: 8, fontWeight: "900", letterSpacing: 0.7 },
  digitalValueRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 7 },
  digitalValue: { fontSize: 32, lineHeight: 36, fontWeight: "900", fontVariant: ["tabular-nums"] },
  digitalUnit: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  digitalTrack: { height: 4, backgroundColor: COLORS.track, borderRadius: 4, overflow: "hidden", marginTop: 5 },
  digitalTrackFill: { height: "100%", borderRadius: 4 },
  digitalNote: { color: COLORS.muted, fontSize: 10, marginTop: 7 },
});
