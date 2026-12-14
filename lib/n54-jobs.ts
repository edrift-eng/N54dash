import type { ParameterKey, TelemetrySnapshot } from "./n54-data";

export type N54SignalDefinition = {
  parameter: ParameterKey;
  source: string;
  resultName?: string;
  unit: string;
  description: string;
};

/**
 * The names are intentionally explicit: BMW-specific boost is not substituted
 * with generic OBD-II MAP. Raw offsets and job IDs must come from licensed ECU
 * data/configuration or captured, validated N54 fixtures before enabling reads.
 */
export const N54_SIGNAL_DEFINITIONS: N54SignalDefinition[] = [
  { parameter: "rpm", source: "DME engine-speed job", unit: "rpm", description: "engine speed" },
  { parameter: "speed", source: "d_motor / STATUS_MESSWERTBLOCK_LESEN", resultName: "STAT_GESCHWINDIGKEIT_WERT", unit: "km/h", description: "vehicle speed" },
  { parameter: "boost", source: "d_motor / STATUS_MESSWERTBLOCK_LESEN", resultName: "STAT_LADEDRUCK_WERT", unit: "psi", description: "BMW-specific actual boost, not generic MAP" },
  { parameter: "coolant", source: "d_motor / STATUS_MESSWERTBLOCK_LESEN", resultName: "STAT_CTSCD_tClntLin_WERT", unit: "°C", description: "engine coolant" },
  { parameter: "iat", source: "d_motor / STATUS_MESSWERTBLOCK_LESEN", resultName: "STAT_LADELUFTTEMPERATUR_WERT", unit: "°C", description: "intake air temperature" },
  { parameter: "oil", source: "d_motor / OELSENSOR_LESEN", resultName: "OEL_TEMP_WERT", unit: "°C", description: "engine oil" },
  { parameter: "throttle", source: "d_motor / STATUS_MESSWERTBLOCK_LESEN", resultName: "STAT_FAHRERWUNSCH_PEDAL_WERT", unit: "%", description: "throttle/pedal position" },
  { parameter: "afr", source: "DME lambda/AFR job", unit: ":1", description: "air/fuel ratio" },
  { parameter: "stft", source: "DME short-term-trim job", unit: "%", description: "short-term fuel trim" },
  { parameter: "ltft", source: "DME long-term-trim job", unit: "%", description: "long-term fuel trim" },
];

export function mergeValidatedTelemetry(base: TelemetrySnapshot, update: Partial<TelemetrySnapshot>): TelemetrySnapshot {
  return { ...base, ...update };
}

export function isCompleteTelemetry(value: Partial<TelemetrySnapshot>): value is TelemetrySnapshot {
  return N54_SIGNAL_DEFINITIONS.every(({ parameter }) => typeof value[parameter] === "number" && Number.isFinite(value[parameter]));
}
