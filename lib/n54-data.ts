export type UnitSystem = "metric" | "imperial";
export type GaugeMode = "analog" | "digital";
import { BMW_PARAMETER_META, type BMWParameterKey } from "./bmw-custom-pids";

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
export type GaugeParameterKey = ParameterKey | BMWParameterKey;

export type TelemetrySnapshot = Record<ParameterKey, number> & Partial<Record<BMWParameterKey, number>>;

export type GaugeConfig = {
  id: string;
  parameter: GaugeParameterKey;
  label: string;
  mode: GaugeMode;
  accent: string;
};

export const PARAMETER_META: Record<GaugeParameterKey, { label: string; unit: string; min: number; max: number; precision: number; note: string }> = {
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
  ...BMW_PARAMETER_META,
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

export function displayValue(parameter: GaugeParameterKey, rawValue: number, units: UnitSystem) {
  if (units === "imperial") {
    if (parameter === "speed") return rawValue * 0.621371;
    if (["coolant", "iat", "oil", "oilTempDme", "oilTempAlt", "coolantDme", "engineTemp", "iatDme", "catalystTemp", "exhaustGasTemp", "batteryTemp", "atfTemp", "ambientTemp"].includes(parameter)) return (rawValue * 9) / 5 + 32;
    if (["boostPressureAbs", "boostSetpoint", "manifoldPressure", "barometricPressure"].includes(parameter)) return rawValue * 0.145038;
    if (["fuelRailPressure", "lowSideFuelPressure", "oilPressure"].includes(parameter)) return rawValue * 14.5038;
    if (parameter === "boost") return rawValue;
  }
  return rawValue;
}

export function displayUnit(parameter: GaugeParameterKey, units: UnitSystem) {
  if (parameter === "speed") return units === "imperial" ? "mph" : "km/h";
  if (["coolant", "iat", "oil", "oilTempDme", "oilTempAlt", "coolantDme", "engineTemp", "iatDme", "catalystTemp", "exhaustGasTemp", "batteryTemp", "atfTemp", "ambientTemp"].includes(parameter)) return units === "imperial" ? "°F" : "°C";
  if (["boostPressureAbs", "boostSetpoint", "manifoldPressure", "barometricPressure"].includes(parameter)) return units === "imperial" ? "psi" : "kPa";
  if (["fuelRailPressure", "lowSideFuelPressure", "oilPressure"].includes(parameter)) return units === "imperial" ? "psi" : "bar";
  return PARAMETER_META[parameter].unit;
}

export function formatTelemetry(parameter: GaugeParameterKey, value: number | undefined, units: UnitSystem) {
  if (!Number.isFinite(value)) return "—";
  const decimals = PARAMETER_META[parameter].precision;
  return displayValue(parameter, value as number, units).toFixed(decimals);
}

export function toCsv(rows: Array<{ time: string; snapshot: TelemetrySnapshot }>, units: UnitSystem) {
  const parameters = Object.keys(PARAMETER_META) as GaugeParameterKey[];
  const header = ["time", ...parameters].join(",");
  const lines = rows.map(({ time, snapshot }) => [
    time,
    ...parameters.map((parameter) => formatTelemetry(parameter, snapshot[parameter], units)),
  ].join(","));
  return [header, ...lines].join("\n");
}
