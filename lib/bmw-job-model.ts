import type { ParameterKey, TelemetrySnapshot } from "./n54-data";

export type BmwJobResult = {
  name: string;
  unit?: string;
  description: string;
  parameter?: ParameterKey;
  role?: "actual" | "requested";
};

export type BmwJobDefinition = {
  ecu: string;
  sgbd: string;
  name: string;
  argumentSets?: { first: string[]; normal: string[] };
  results: BmwJobResult[];
  source: "sample-reference";
};

const STATUS_ARGUMENTS = [
  "IUBAT", "ITKUM", "CTSCD_tClntLin", "ITKRS", "ILMKG", "ILMMG", "SLMMG",
  "ITUMG", "IPLAD", "SPLAD", "ITLAL", "IPUMG", "IPRDR", "SPRDR", "ITAVO",
  "ITAVP1", "IPDIP", "IDSLRE", "IREAN", "EGT_st", "ISRBF", "ISOED", "ISBLS",
  "IFPWG", "IVKMH", "IAFZG",
];

/**
 * Named job/result metadata observed in the user-provided Deep OBD Sample.zip.
 * This is intentionally metadata only: no ECU binaries, proprietary request
 * bytes, or EdiabasLib implementation code are bundled here.
 */
export const N54_REFERENCE_JOBS: BmwJobDefinition[] = [
  {
    ecu: "DME",
    sgbd: "d_motor",
    name: "STATUS_MESSWERTBLOCK_LESEN",
    argumentSets: {
      first: ["JA", ...STATUS_ARGUMENTS],
      normal: ["NEIN", ...STATUS_ARGUMENTS],
    },
    results: [
      { name: "STAT_UBATT_WERT", unit: "V", description: "battery voltage" },
      { name: "STAT_CTSCD_tClntLin_WERT", unit: "°C", description: "coolant temperature", parameter: "coolant" },
      { name: "STAT_LADELUFTTEMPERATUR_WERT", unit: "°C", description: "intake-air temperature", parameter: "iat" },
      { name: "STAT_LADEDRUCK_WERT", unit: "mbar", description: "actual BMW charge pressure", parameter: "boost", role: "actual" },
      { name: "STAT_LADEDRUCK_SOLL_WERT", unit: "mbar", description: "requested BMW charge pressure", role: "requested" },
      { name: "STAT_GESCHWINDIGKEIT_WERT", unit: "km/h", description: "vehicle speed", parameter: "speed" },
      { name: "STAT_FAHRERWUNSCH_PEDAL_WERT", unit: "%", description: "driver pedal position", parameter: "throttle" },
    ],
    source: "sample-reference",
  },
  {
    ecu: "DME",
    sgbd: "d_motor",
    name: "OELSENSOR_LESEN",
    results: [{ name: "OEL_TEMP_WERT", unit: "°C", description: "engine oil temperature", parameter: "oil" }],
    source: "sample-reference",
  },
];

export type N54ResultValues = Record<string, number | string | undefined>;

export type N54MappedValues = {
  telemetry: Partial<TelemetrySnapshot>;
  boostActualMbar?: number;
  boostRequestedMbar?: number;
};

const PSI_PER_MBAR = 0.0145037738;
const DEFAULT_AMBIENT_MBAR = 1013.25;

function asFiniteNumber(value: number | string | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Convert the BMW sample's absolute mbar charge-pressure result to gauge psi. */
export function mbarAbsoluteToGaugePsi(mbar: number, ambientMbar = DEFAULT_AMBIENT_MBAR): number {
  return (mbar - ambientMbar) * PSI_PER_MBAR;
}

/**
 * Map named BMW result values into the app's telemetry model. Actual boost is
 * deliberately sourced from STAT_LADEDRUCK_WERT, never from generic MAP.
 */
export function mapN54JobResults(values: N54ResultValues, ambientMbar = DEFAULT_AMBIENT_MBAR): N54MappedValues {
  const telemetry: Partial<TelemetrySnapshot> = {};
  const coolant = asFiniteNumber(values.STAT_CTSCD_tClntLin_WERT);
  const iat = asFiniteNumber(values.STAT_LADELUFTTEMPERATUR_WERT);
  const speed = asFiniteNumber(values.STAT_GESCHWINDIGKEIT_WERT);
  const throttle = asFiniteNumber(values.STAT_FAHRERWUNSCH_PEDAL_WERT);
  const oil = asFiniteNumber(values.OEL_TEMP_WERT);
  const actual = asFiniteNumber(values.STAT_LADEDRUCK_WERT);
  const requested = asFiniteNumber(values.STAT_LADEDRUCK_SOLL_WERT);
  if (coolant !== undefined) telemetry.coolant = coolant;
  if (iat !== undefined) telemetry.iat = iat;
  if (speed !== undefined) telemetry.speed = speed;
  if (throttle !== undefined) telemetry.throttle = throttle;
  if (oil !== undefined) telemetry.oil = oil;
  if (actual !== undefined) telemetry.boost = mbarAbsoluteToGaugePsi(actual, ambientMbar);
  return { telemetry, boostActualMbar: actual, boostRequestedMbar: requested };
}

export type ModuleScanDefinition = {
  code: string;
  label: string;
  sgbd: string | null;
  source: "sample-reference" | "app-target";
};

/** Confirmed sample entries plus explicit product targets awaiting ECU-file mapping. */
export const BMW_MODULE_SCAN_TARGETS: ModuleScanDefinition[] = [
  { code: "DME", label: "Engine controller", sgbd: "d_motor", source: "sample-reference" },
  { code: "DSC", label: "Dynamic stability control", sgbd: "d_dsc", source: "sample-reference" },
  { code: "ACSM", label: "Crash safety module", sgbd: "d_sim", source: "sample-reference" },
  { code: "EGS", label: "Transmission controller", sgbd: null, source: "app-target" },
  { code: "FRM", label: "Footwell module", sgbd: null, source: "app-target" },
  { code: "EPS", label: "Electric power steering", sgbd: null, source: "app-target" },
];

export type ModuleScanRequest = ModuleScanDefinition & { action: "read_errors" | "requires_ecu_file" };

export function buildModuleScanPlan(_protocol: "d-can" | "bmw-fast" | "ds2", targets = BMW_MODULE_SCAN_TARGETS): ModuleScanRequest[] {
  return targets.map((target) => ({
    ...target,
    action: target.sgbd ? ("read_errors" as const) : ("requires_ecu_file" as const),
  }));
}

export type NormalizedDtc = {
  module: string;
  code: string;
  description: string;
  details: Record<string, string>;
};

export function normalizeBmwDtc(input: { ecuName?: string; code?: string; text?: string; details?: Record<string, string> }): NormalizedDtc | null {
  const module = input.ecuName?.trim();
  const code = input.code?.trim();
  if (!module || !code) return null;
  return {
    module,
    code,
    description: input.text?.trim() || "BMW fault record",
    details: { ...(input.details ?? {}) },
  };
}
