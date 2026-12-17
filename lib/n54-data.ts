export type UnitSystem = "metric" | "imperial";
export type GaugeMode = "analog" | "digital";
export type ParameterKey =
  | "rpm"
  | "speed"
  | "boost"
  | "coolant"
  | "iat"
  | "oil"
  | "throttle"
  | "afr"
  | "stft"
  | "ltft";

export type TelemetrySnapshot = Record<ParameterKey, number>;

export type GaugeConfig = {
  id: string;
  parameter: ParameterKey;
  label: string;
  mode: GaugeMode;
  accent: string;
};

export const PARAMETER_META: Record<ParameterKey, { label: string; unit: string; min: number; max: number; precision: number; note: string }> = {
  rpm: { label: "RPM", unit: "rpm", min: 0, max: 8000, precision: 0, note: "engine speed" },
  speed: { label: "Speed", unit: "km/h", min: 0, max: 260, precision: 0, note: "vehicle speed" },
  boost: { label: "N54 Boost", unit: "psi", min: -15, max: 24, precision: 1, note: "BMW-specific derived boost" },
  coolant: { label: "Coolant", unit: "°C", min: 60, max: 125, precision: 0, note: "engine coolant" },
  iat: { label: "IAT", unit: "°C", min: 0, max: 90, precision: 0, note: "intake air temperature" },
  oil: { label: "Oil Temp", unit: "°C", min: 60, max: 150, precision: 0, note: "engine oil" },
  throttle: { label: "Throttle", unit: "%", min: 0, max: 100, precision: 0, note: "throttle position" },
  afr: { label: "AFR", unit: ":1", min: 8, max: 22, precision: 1, note: "air / fuel ratio" },
  stft: { label: "STFT", unit: "%", min: -25, max: 25, precision: 1, note: "short-term fuel trim" },
  ltft: { label: "LTFT", unit: "%", min: -25, max: 25, precision: 1, note: "long-term fuel trim" },
};

export const DEMO_TELEMETRY: TelemetrySnapshot = {
  rpm: 2860,
  speed: 72,
  boost: 8.6,
  coolant: 94,
  iat: 38,
  oil: 103,
  throttle: 43,
  afr: 14.7,
  stft: 1.2,
  ltft: -0.8,
};

export const PRESETS: Record<string, { label: string; caption: string; gauges: GaugeConfig[] }> = {
  street: {
    label: "Street",
    caption: "Daily drive",
    gauges: [
      { id: "hero", parameter: "boost", label: "N54 Boost", mode: "analog", accent: "#B9F227" },
      { id: "rpm", parameter: "rpm", label: "RPM", mode: "digital", accent: "#F7F4ED" },
      { id: "afr", parameter: "afr", label: "AFR", mode: "digital", accent: "#FFB547" },
    ],
  },
  track: {
    label: "Track",
    caption: "Fast feedback",
    gauges: [
      { id: "hero", parameter: "rpm", label: "RPM", mode: "analog", accent: "#FF5C5C" },
      { id: "rpm", parameter: "boost", label: "N54 Boost", mode: "digital", accent: "#B9F227" },
      { id: "afr", parameter: "throttle", label: "Throttle", mode: "digital", accent: "#F7F4ED" },
    ],
  },
  diagnostics: {
    label: "Diagnostics",
    caption: "Health check",
    gauges: [
      { id: "hero", parameter: "coolant", label: "Coolant", mode: "analog", accent: "#FFB547" },
      { id: "rpm", parameter: "iat", label: "IAT", mode: "digital", accent: "#F7F4ED" },
      { id: "afr", parameter: "stft", label: "STFT", mode: "digital", accent: "#B9F227" },
    ],
  },
};

export const DEFAULT_GAUGES = PRESETS.street.gauges;

export function displayValue(parameter: ParameterKey, rawValue: number, units: UnitSystem) {
  if (units === "imperial") {
    if (parameter === "speed") return rawValue * 0.621371;
    if (parameter === "coolant" || parameter === "iat" || parameter === "oil") return (rawValue * 9) / 5 + 32;
    if (parameter === "boost") return rawValue;
  }
  return rawValue;
}

export function displayUnit(parameter: ParameterKey, units: UnitSystem) {
  if (parameter === "speed") return units === "imperial" ? "mph" : "km/h";
  if (parameter === "coolant" || parameter === "iat" || parameter === "oil") return units === "imperial" ? "°F" : "°C";
  return PARAMETER_META[parameter].unit;
}

export function formatTelemetry(parameter: ParameterKey, value: number, units: UnitSystem) {
  if (!Number.isFinite(value)) return "—";
  const decimals = PARAMETER_META[parameter].precision;
  return displayValue(parameter, value, units).toFixed(decimals);
}

export function toCsv(rows: Array<{ time: string; snapshot: TelemetrySnapshot }>, units: UnitSystem) {
  const header = ["time", "rpm", "speed", "boost_n54", "coolant", "iat", "oil", "throttle", "afr", "stft", "ltft"].join(",");
  const lines = rows.map(({ time, snapshot }) => [
    time,
    formatTelemetry("rpm", snapshot.rpm, units),
    formatTelemetry("speed", snapshot.speed, units),
    formatTelemetry("boost", snapshot.boost, units),
    formatTelemetry("coolant", snapshot.coolant, units),
    formatTelemetry("iat", snapshot.iat, units),
    formatTelemetry("oil", snapshot.oil, units),
    formatTelemetry("throttle", snapshot.throttle, units),
    formatTelemetry("afr", snapshot.afr, units),
    formatTelemetry("stft", snapshot.stft, units),
    formatTelemetry("ltft", snapshot.ltft, units),
  ].join(","));
  return [header, ...lines].join("\n");
}
