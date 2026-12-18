import { decodeBmwFastTelegram, encodeBmwFastTelegram } from "./kdcan-telegram";
import { findBmwFaultCatalogEntry, type BmwFaultSeverity } from "./bmw-fault-catalog";

export type BmwDtc = {
  module: string;
  code: string;
  status: number;
  description: string;
  resolution: string;
  system?: string;
  severity?: BmwFaultSeverity;
};

export type BmwDtcModule = {
  id: string;
  label: string;
  target: number;
  addressConfidence: "confirmed" | "candidate";
};

export type BmwDtcScanResult = {
  module: string;
  label: string;
  target: number;
  supported: boolean;
  responsePayload?: Uint8Array;
  dtcs: BmwDtc[];
  message: string;
};

/**
 * E8x/E9x BN2000 module targets from the supplied 2008 E88 N54 reference.
 * These are intentionally limited to likely/automatic-equipment modules so a
 * scan does not spend a long time probing unrelated optional equipment.
 */
export const BMW_DTC_MODULES: BmwDtcModule[] = [
  { id: "JBBF", label: "Junction box/gateway", target: 0x00, addressConfidence: "confirmed" },
  { id: "ACSM", label: "Airbag/crash safety", target: 0x01, addressConfidence: "confirmed" },
  { id: "SZL", label: "Steering column switch cluster", target: 0x02, addressConfidence: "confirmed" },
  { id: "DME", label: "Engine controller", target: 0x12, addressConfidence: "confirmed" },
  { id: "EKP", label: "Electric fuel pump", target: 0x17, addressConfidence: "confirmed" },
  { id: "EGS", label: "Automatic transmission", target: 0x18, addressConfidence: "confirmed" },
  { id: "CVM", label: "Convertible top", target: 0x24, addressConfidence: "candidate" },
  { id: "DSC", label: "Stability control/ABS", target: 0x29, addressConfidence: "confirmed" },
  { id: "CAS", label: "Car access/immobiliser", target: 0x40, addressConfidence: "confirmed" },
  { id: "FZD", label: "Roof function centre", target: 0x56, addressConfidence: "candidate" },
  { id: "KOMBI", label: "Instrument cluster", target: 0x60, addressConfidence: "confirmed" },
  { id: "FRM", label: "Footwell module", target: 0x72, addressConfidence: "confirmed" },
  { id: "IHKA", label: "Automatic climate control", target: 0x78, addressConfidence: "candidate" },
];

/** BMW KWP2000/BMW FAST read-all-faults request for E8x/E9x BN2000. */
export function createBmwDtcReadRequest(target: number): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x18, 0x02, 0xff, 0xff]), 0xf1, target);
}

export function createDmeDtcReadRequest(): Uint8Array {
  return createBmwDtcReadRequest(0x12);
}

/** BMW KWP2000 clear-all-faults request. The positive response is 54 FF FF. */
export function createBmwDtcClearRequest(target: number): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x14, 0xff, 0xff]), 0xf1, target);
}

export function createDmeDtcClearRequest(): Uint8Array {
  return createBmwDtcClearRequest(0x12);
}

/** BMW KWP2000 ECU identification request recommended before probing. */
export function createBmwIdentifyRequest(target: number): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x1a, 0x80]), 0xf1, target);
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, "0").toUpperCase();
}

function catalogEntryFor(module: string, code: string) {
  return findBmwFaultCatalogEntry(module, code);
}

function descriptionFor(module: string, code: string): string {
  return catalogEntryFor(module, code)?.description ?? `BMW ${module} fault ${code}; the module-specific text is not yet decoded in the app.`;
}

function resolutionFor(module: string): string {
  const moduleChecks: Record<string, string> = {
    DME: "Check the engine harness, power/grounds, related sensor or actuator, and read freeze-frame data with a BMW-capable tool before clearing.",
    FRM: "Check battery voltage, FRM power/grounds, door/window/light wiring and water intrusion around the footwell before attempting module repair or replacement.",
    KOMBI: "Check battery voltage, terminal connections and the instrument-cluster power/CAN wiring; confirm the fault with a BMW-capable scan tool.",
    DSC: "Check battery voltage, wheel-speed sensors, ABS wiring and hydraulic-unit connections; do not drive until safety-related faults are assessed.",
    ACSM: "Treat airbag/occupant-safety faults as safety-critical; inspect connectors and wiring only with the correct safety procedure and have the restraint system professionally diagnosed.",
  };
  return moduleChecks[module] ?? "Read the module's freeze-frame/details with ISTA or another BMW-capable tool, inspect power/grounds and CAN wiring, repair the underlying cause, then clear and rescan.";
}

/**
 * Parse the E-series KWP positive response:
 *   58 count [code-hi code-lo status] * count
 * A UDS 59 response is also accepted for compatibility with newer modules.
 */
export function parseBmwDtcResponse(payload: Uint8Array, module: BmwDtcModule): BmwDtcScanResult {
  if (payload.length >= 3 && payload[0] === 0x7f) {
    return { module: module.id, label: module.label, target: module.target, supported: false, dtcs: [], responsePayload: payload, message: `${module.id} rejected DTC read (NRC 0x${hex(payload[2], 2)})` };
  }
  if (payload.length < 2 || (payload[0] !== 0x58 && payload[0] !== 0x59)) {
    return { module: module.id, label: module.label, target: module.target, supported: false, dtcs: [], responsePayload: payload, message: `${module.id} returned an unrecognised DTC response` };
  }

  const count = payload[0] === 0x58 ? payload[1] : undefined;
  const offset = payload[0] === 0x58 ? 2 : 3;
  const available = Math.floor((payload.length - offset) / 3);
  const recordCount = Math.min(count ?? available, available);
  const dtcs: BmwDtc[] = [];
  for (let index = 0; index < recordCount; index += 1) {
    const cursor = offset + index * 3;
    const raw = (payload[cursor] << 8) | payload[cursor + 1];
    const status = payload[cursor + 2];
    if (raw === 0) continue;
    const code = `0x${hex(raw, 4)}`;
    const catalogEntry = catalogEntryFor(module.id, code);
    dtcs.push({
      module: module.id,
      code,
      status,
      description: descriptionFor(module.id, code),
      resolution: catalogEntry?.resolution ?? resolutionFor(module.id),
      system: catalogEntry?.system,
      severity: catalogEntry?.severity,
    });
  }
  return {
    module: module.id,
    label: module.label,
    target: module.target,
    supported: true,
    responsePayload: payload,
    dtcs,
    message: dtcs.length ? `${dtcs.length} ${module.id} fault(s) reported` : `${module.id} reported no stored faults`,
  };
}

export function parseBmwFastDtcFrame(frame: Uint8Array, module: BmwDtcModule = BMW_DTC_MODULES[3]): BmwDtcScanResult | null {
  try {
    return parseBmwDtcResponse(decodeBmwFastTelegram(frame), module);
  } catch {
    return null;
  }
}

export function parseDmeDtcResponse(payload: Uint8Array): BmwDtcScanResult {
  return parseBmwDtcResponse(payload, BMW_DTC_MODULES[3]);
}
