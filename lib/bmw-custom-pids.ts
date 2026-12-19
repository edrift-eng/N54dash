import { decodeBmwFastTelegram, encodeBmwFastTelegram } from "./kdcan-telegram";
import type { LiveReader, LiveWriter } from "./bmw-live-telemetry";
import type { TelemetrySnapshot } from "./n54-data";

export type BMWParameterKey =
  | "boostPressureAbs" | "boostSetpoint" | "manifoldPressure" | "barometricPressure"
  | "oilTempDme" | "oilTempAlt" | "coolantDme" | "engineTemp" | "iatDme"
  | "engineLoad" | "engineLoadTarget" | "crankTorque" | "lambda" | "lambda2"
  | "ignitionCyl1" | "ignitionCyl2" | "ignitionCyl3" | "ignitionCyl4"
  | "fuelRailPressure" | "lowSideFuelPressure" | "oilPressure" | "oilLevel"
  | "catalystTemp" | "exhaustGasTemp" | "revLimiter" | "vehicleSpeedHighRes"
  | "batteryVoltage" | "batteryCurrent" | "batteryTemp" | "odometerDme" | "engineHours"
  | "atfTemp" | "shiftPosition" | "currentGear" | "wheelSpeedFl" | "wheelSpeedFr"
  | "wheelSpeedRl" | "wheelSpeedRr" | "ambientTemp";

export type BmwCustomMeta = { label: string; unit: string; min: number; max: number; precision: number; note: string };

export const BMW_PARAMETER_META: Record<BMWParameterKey, BmwCustomMeta> = {
  boostPressureAbs: { label: "Boost Absolute", unit: "kPa", min: 0, max: 400, precision: 1, note: "DME absolute charge pressure" },
  boostSetpoint: { label: "Boost Setpoint", unit: "kPa", min: 0, max: 300, precision: 1, note: "DME requested charge pressure" },
  manifoldPressure: { label: "Manifold Pressure", unit: "kPa", min: 0, max: 400, precision: 1, note: "BMW DME manifold pressure" },
  barometricPressure: { label: "Barometric Pressure", unit: "kPa", min: 70, max: 120, precision: 1, note: "Ambient barometric pressure" },
  oilTempDme: { label: "Oil Temp (DME)", unit: "°C", min: -40, max: 200, precision: 0, note: "DME oil temperature DID" },
  oilTempAlt: { label: "Oil Temp (Alt)", unit: "°C", min: -40, max: 200, precision: 0, note: "Alternate DME oil temperature DID" },
  coolantDme: { label: "Coolant (DME)", unit: "°C", min: -40, max: 200, precision: 0, note: "BMW DME coolant signal" },
  engineTemp: { label: "Engine Temp", unit: "°C", min: -40, max: 200, precision: 0, note: "BMW DME engine temperature" },
  iatDme: { label: "IAT (DME)", unit: "°C", min: -40, max: 150, precision: 0, note: "BMW DME intake-air signal" },
  engineLoad: { label: "Engine Load", unit: "%", min: 0, max: 200, precision: 1, note: "BMW calculated engine load" },
  engineLoadTarget: { label: "Load Target", unit: "%", min: 0, max: 300, precision: 1, note: "BMW requested engine load" },
  crankTorque: { label: "Crank Torque", unit: "Nm", min: 0, max: 1000, precision: 0, note: "DME modelled crank torque" },
  lambda: { label: "Lambda (DME)", unit: "λ", min: 0, max: 3, precision: 3, note: "BMW DME lambda" },
  lambda2: { label: "Lambda 2", unit: "λ", min: 0, max: 3, precision: 3, note: "BMW second lambda signal" },
  ignitionCyl1: { label: "Ignition Cyl 1", unit: "°", min: -100, max: 100, precision: 1, note: "Cylinder 1 ignition timing" },
  ignitionCyl2: { label: "Ignition Cyl 2", unit: "°", min: -100, max: 100, precision: 1, note: "Cylinder 2 ignition timing" },
  ignitionCyl3: { label: "Ignition Cyl 3", unit: "°", min: -100, max: 100, precision: 1, note: "Cylinder 3 ignition timing" },
  ignitionCyl4: { label: "Ignition Cyl 4", unit: "°", min: -100, max: 100, precision: 1, note: "Cylinder 4 ignition timing" },
  fuelRailPressure: { label: "Fuel Rail Pressure", unit: "bar", min: 0, max: 400, precision: 1, note: "High-pressure fuel rail" },
  lowSideFuelPressure: { label: "Low-Side Fuel", unit: "bar", min: 0, max: 20, precision: 2, note: "Low-pressure fuel supply" },
  oilPressure: { label: "Oil Pressure", unit: "bar", min: 0, max: 10, precision: 2, note: "DME oil pressure" },
  oilLevel: { label: "Oil Level", unit: "raw", min: 0, max: 255, precision: 0, note: "DME oil level raw signal" },
  catalystTemp: { label: "Catalyst Temp", unit: "°C", min: -40, max: 1200, precision: 0, note: "Calculated catalyst temperature" },
  exhaustGasTemp: { label: "Exhaust Gas Temp", unit: "°C", min: 0, max: 1200, precision: 0, note: "Calculated exhaust temperature" },
  revLimiter: { label: "Rev Limiter", unit: "rpm", min: 0, max: 10000, precision: 0, note: "DME rev limiter" },
  vehicleSpeedHighRes: { label: "Speed (DME)", unit: "km/h", min: 0, max: 300, precision: 1, note: "High-resolution DME speed" },
  batteryVoltage: { label: "Battery Voltage", unit: "V", min: 6, max: 22, precision: 2, note: "12V battery voltage" },
  batteryCurrent: { label: "Battery Current", unit: "A", min: -250, max: 250, precision: 1, note: "12V battery current" },
  batteryTemp: { label: "Battery Temp", unit: "°C", min: -50, max: 100, precision: 0, note: "Battery temperature" },
  odometerDme: { label: "Odometer (DME)", unit: "km", min: 0, max: 500000, precision: 0, note: "DME odometer" },
  engineHours: { label: "Engine Hours", unit: "h", min: 0, max: 100000, precision: 1, note: "DME operating hours" },
  atfTemp: { label: "ATF Temp", unit: "°C", min: -50, max: 200, precision: 0, note: "EGS transmission-fluid temperature" },
  shiftPosition: { label: "Shift Position", unit: "", min: 0, max: 4, precision: 0, note: "EGS shift position enum" },
  currentGear: { label: "Current Gear", unit: "", min: 0, max: 8, precision: 0, note: "Gear-module current gear" },
  wheelSpeedFl: { label: "Wheel Speed FL", unit: "km/h", min: -20, max: 300, precision: 1, note: "DSC front-left wheel speed" },
  wheelSpeedFr: { label: "Wheel Speed FR", unit: "km/h", min: -20, max: 300, precision: 1, note: "DSC front-right wheel speed" },
  wheelSpeedRl: { label: "Wheel Speed RL", unit: "km/h", min: -20, max: 300, precision: 1, note: "DSC rear-left wheel speed" },
  wheelSpeedRr: { label: "Wheel Speed RR", unit: "km/h", min: -20, max: 300, precision: 1, note: "DSC rear-right wheel speed" },
  ambientTemp: { label: "Ambient Temp", unit: "°C", min: -40, max: 90, precision: 0, note: "KOMBI ambient temperature" },
};

/** Convert BMW DME absolute charge pressure into the canonical gauge PSI field. */
export function mapBmwCustomSampleToTelemetry(sample: Partial<Record<BMWParameterKey, number>>, ambientKpa = 101.3): Partial<TelemetrySnapshot> {
  const telemetry: Partial<TelemetrySnapshot> = { ...sample };
  const oil = sample.oilTempDme ?? sample.oilTempAlt;
  if (Number.isFinite(oil)) telemetry.oil = oil;
  const absolute = sample.boostPressureAbs;
  const ambient = sample.barometricPressure ?? ambientKpa;
  if (Number.isFinite(absolute) && Number.isFinite(ambient)) {
    telemetry.boost = ((absolute as number) - (ambient as number)) * 0.1450377;
  } else if (Number.isFinite(sample.manifoldPressure) && Number.isFinite(ambient)) {
    telemetry.boost = ((sample.manifoldPressure as number) - (ambient as number)) * 0.1450377;
  }
  return telemetry;
}

type Signal = { key: BMWParameterKey; did: number; eax: number; bix: number; len: number; div?: number; mul?: number; add?: number; signed?: boolean };

export const BMW_CUSTOM_SIGNALS: Signal[] = [
  { key: "boostPressureAbs", did: 0x4205, eax: 0x12, bix: 0, len: 16, div: 128 },
  { key: "boostSetpoint", did: 0x4ab0, eax: 0x12, bix: 0, len: 16, div: 256 },
  { key: "manifoldPressure", did: 0x4a2d, eax: 0x12, bix: 0, len: 16, div: 128 },
  { key: "barometricPressure", did: 0x4201, eax: 0x12, bix: 0, len: 16, div: 256 },
  { key: "oilTempDme", did: 0x4408, eax: 0x12, bix: 0, len: 16, div: 10 },
  { key: "oilTempAlt", did: 0x57c3, eax: 0x12, bix: 0, len: 16, div: 10 },
  { key: "coolantDme", did: 0x411e, eax: 0x12, bix: 16, len: 8 },
  { key: "engineTemp", did: 0x4300, eax: 0x12, bix: 0, len: 8, mul: 0.75, add: -48 },
  { key: "iatDme", did: 0x580f, eax: 0x12, bix: 0, len: 8, mul: 0.75, add: -48 },
  { key: "engineLoad", did: 0x5813, eax: 0x12, bix: 0, len: 8, mul: 0.75 },
  { key: "engineLoadTarget", did: 0x480c, eax: 0x12, bix: 0, len: 16, div: 64 },
  { key: "crankTorque", did: 0x58ba, eax: 0x12, bix: 0, len: 16, div: 10 },
  { key: "lambda", did: 0x5889, eax: 0x12, bix: 0, len: 16, div: 65535, mul: 16 },
  { key: "lambda2", did: 0x582c, eax: 0x12, bix: 0, len: 16, div: 4096 },
  { key: "ignitionCyl1", did: 0x4a49, eax: 0x12, bix: 0, len: 16, div: 10, signed: true },
  { key: "ignitionCyl2", did: 0x4a4a, eax: 0x12, bix: 0, len: 16, div: 10, signed: true },
  { key: "ignitionCyl3", did: 0x4a4c, eax: 0x12, bix: 0, len: 16, div: 10, signed: true },
  { key: "ignitionCyl4", did: 0x4a4d, eax: 0x12, bix: 0, len: 16, div: 10, signed: true },
  { key: "fuelRailPressure", did: 0x56d7, eax: 0x12, bix: 0, len: 16, div: 50 },
  { key: "lowSideFuelPressure", did: 0x58f3, eax: 0x12, bix: 0, len: 16, div: 1000 },
  { key: "oilPressure", did: 0x586f, eax: 0x12, bix: 0, len: 16, div: 1000 },
  { key: "oilLevel", did: 0x442c, eax: 0x12, bix: 0, len: 8 },
  { key: "catalystTemp", did: 0x582f, eax: 0x12, bix: 0, len: 16, div: 10, add: -273.15 },
  { key: "exhaustGasTemp", did: 0x4c5b, eax: 0x12, bix: 16, len: 16, div: 10 },
  { key: "revLimiter", did: 0x4a2e, eax: 0x12, bix: 0, len: 16 },
  { key: "vehicleSpeedHighRes", did: 0x4ab1, eax: 0x12, bix: 0, len: 16, div: 100 },
  { key: "batteryVoltage", did: 0x402b, eax: 0x12, bix: 16, len: 16, div: 4000, add: 6 },
  { key: "batteryCurrent", did: 0x402b, eax: 0x12, bix: 32, len: 16, div: 12.5, add: -200 },
  { key: "batteryTemp", did: 0x402b, eax: 0x12, bix: 0, len: 16, div: 10, signed: true },
  { key: "odometerDme", did: 0x558e, eax: 0x12, bix: 0, len: 32 },
  { key: "engineHours", did: 0x558f, eax: 0x12, bix: 0, len: 32, div: 1 },
  { key: "atfTemp", did: 0xda25, eax: 0x18, bix: 0, len: 16, add: -48, signed: true },
  { key: "shiftPosition", did: 0xda2e, eax: 0x18, bix: 0, len: 8 },
  { key: "currentGear", did: 0xd031, eax: 0x63, bix: 0, len: 8 },
  { key: "wheelSpeedFl", did: 0xdbe4, eax: 0x29, bix: 0, len: 16, div: 100, signed: true },
  { key: "wheelSpeedFr", did: 0xdbe4, eax: 0x29, bix: 16, len: 16, div: 100, signed: true },
  { key: "wheelSpeedRl", did: 0xdbe4, eax: 0x29, bix: 32, len: 16, div: 100, signed: true },
  { key: "wheelSpeedRr", did: 0xdbe4, eax: 0x29, bix: 48, len: 16, div: 100, signed: true },
  { key: "ambientTemp", did: 0xd112, eax: 0x60, bix: 0, len: 8, div: 2, add: -40 },
];

function extractBits(data: Uint8Array, bix: number, len: number, signed = false): number {
  let raw = 0;
  for (let i = 0; i < len; i += 1) {
    const bit = bix + i;
    const byte = data[bit >> 3];
    if (byte === undefined) throw new Error("BMW DID response too short");
    raw = raw * 2 + ((byte >> (7 - (bit & 7))) & 1);
  }
  if (signed && raw >= 2 ** (len - 1)) raw -= 2 ** len;
  return raw;
}

function decodeSignal(signal: Signal, data: Uint8Array): number {
  const raw = extractBits(data, signal.bix, signal.len, signal.signed);
  return raw * (signal.mul ?? 1) / (signal.div ?? 1) + (signal.add ?? 0);
}

function responseForDid(buffer: Uint8Array, did: number): Uint8Array | null {
  for (let offset = 0; offset + 7 <= buffer.length; offset += 1) {
    const payloadLength = buffer[offset] & 0x3f;
    const frameLength = payloadLength + 4;
    if (payloadLength < 4 || offset + frameLength > buffer.length) continue;
    try {
      const payload = decodeBmwFastTelegram(buffer.slice(offset, offset + frameLength));
      if (payload[0] === 0x62 && payload[1] === (did >> 8) && payload[2] === (did & 0xff)) return payload.slice(3);
      if (payload[0] === 0x7f) throw new Error(`BMW DID ${did.toString(16)} rejected: ${payload[2]?.toString(16) ?? "unknown"}`);
    } catch (error) {
      if (error instanceof Error && error.message.includes("rejected")) throw error;
    }
  }
  return null;
}

async function readDid(reader: LiveReader, writer: LiveWriter, signal: Signal): Promise<Uint8Array> {
  const request = encodeBmwFastTelegram(Uint8Array.from([0x22, signal.did >> 8, signal.did & 0xff]), 0xf1, signal.eax);
  await writer(request);
  let buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  const deadline = Date.now() + 900;
  while (Date.now() < deadline) {
    const chunk = await reader(Math.min(150, Math.max(1, deadline - Date.now())));
    const combined = new Uint8Array(buffer.length + chunk.length);
    combined.set(buffer); combined.set(chunk, buffer.length); buffer = combined;
    const data = responseForDid(buffer, signal.did);
    if (data) return data;
  }
  throw new Error(`BMW DID ${signal.did.toString(16).padStart(4, "0")} timed out`);
}

export async function pollBmwCustomDids(
  reader: LiveReader,
  writer: LiveWriter,
  onSample: (sample: Partial<Record<BMWParameterKey, number>>) => void,
  onDiagnostic?: (message: string) => void,
): Promise<void> {
  const sample: Partial<Record<BMWParameterKey, number>> = {};
  for (const signal of BMW_CUSTOM_SIGNALS) {
    try {
      const data = await readDid(reader, writer, signal);
      const value = decodeSignal(signal, data);
      const meta = BMW_PARAMETER_META[signal.key];
      if (Number.isFinite(value) && value >= meta.min && value <= meta.max) sample[signal.key] = value;
      else onDiagnostic?.(`BMW DID ${signal.did.toString(16)} ${signal.key} rejected implausible value ${value}`);
    } catch (error) {
      onDiagnostic?.(`BMW DID ${signal.did.toString(16).padStart(4, "0")} ${signal.key} unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (Object.keys(sample).length) onSample(sample);
}
