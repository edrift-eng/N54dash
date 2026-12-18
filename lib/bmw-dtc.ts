import { decodeBmwFastTelegram, encodeBmwFastTelegram } from "./kdcan-telegram";

export type BmwDtc = {
  module: string;
  code: string;
  status: number;
  description: string;
};

export type BmwDtcModule = {
  id: string;
  label: string;
  target: number;
  addressConfidence: "confirmed" | "candidate";
};

export type BmwDtcScanResult = {
  module: string;
  target: number;
  supported: boolean;
  responsePayload?: Uint8Array;
  dtcs: BmwDtc[];
  message: string;
};

/**
 * BMW FAST target addresses used by the E-series diagnostic path. The first
 * five are present in the supplied BMW specifications/reference jobs. FRM,
 * EPS and ACSM are candidate addresses and remain explicitly labelled until
 * the vehicle answers them.
 */
export const BMW_DTC_MODULES: BmwDtcModule[] = [
  { id: "DME", label: "Engine controller", target: 0x12, addressConfidence: "confirmed" },
  { id: "DSC", label: "Dynamic stability control", target: 0x29, addressConfidence: "confirmed" },
  { id: "EGS", label: "Transmission controller", target: 0x18, addressConfidence: "confirmed" },
  { id: "KOMBI", label: "Instrument cluster", target: 0x60, addressConfidence: "confirmed" },
  { id: "GEAR", label: "Gear selector/module", target: 0x63, addressConfidence: "confirmed" },
  { id: "FRM", label: "Footwell module", target: 0x72, addressConfidence: "candidate" },
  { id: "EPS", label: "Electric power steering", target: 0x30, addressConfidence: "candidate" },
  { id: "ACSM", label: "Crash safety module", target: 0x56, addressConfidence: "candidate" },
];

/** UDS/KWP report-DTC-by-status-mask request. */
export function createBmwDtcReadRequest(target: number): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x19, 0x02, 0xff]), 0xf1, target);
}

export function createDmeDtcReadRequest(): Uint8Array {
  return createBmwDtcReadRequest(0x12);
}

/** UDS clearDiagnosticInformation request. Not exposed in the UI yet. */
export function createDmeDtcClearRequest(): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x14, 0xff, 0xff, 0xff]), 0xf1, 0x12);
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, "0").toUpperCase();
}

function descriptionFor(module: string, code: string): string {
  return `BMW ${module} fault ${code}`;
}

export function parseBmwDtcResponse(payload: Uint8Array, module: BmwDtcModule): BmwDtcScanResult {
  if (payload.length >= 3 && payload[0] === 0x7f) {
    return { module: module.id, target: module.target, supported: false, dtcs: [], responsePayload: payload, message: `${module.id} rejected DTC read (NRC 0x${hex(payload[2], 2)})` };
  }
  if (payload.length < 2 || payload[0] !== 0x59 || payload[1] !== 0x02) {
    return { module: module.id, target: module.target, supported: false, dtcs: [], responsePayload: payload, message: `${module.id} returned an unrecognised DTC response` };
  }

  const candidates = [3, 2].filter((offset) => (payload.length - offset) >= 4 && (payload.length - offset) % 4 === 0);
  const offset = candidates[0] ?? 3;
  const dtcs: BmwDtc[] = [];
  for (let index = offset; index + 3 < payload.length; index += 4) {
    const raw = (payload[index] << 16) | (payload[index + 1] << 8) | payload[index + 2];
    const status = payload[index + 3];
    if (raw === 0) continue;
    const code = `0x${hex(raw, 6)}`;
    dtcs.push({ module: module.id, code, status, description: descriptionFor(module.id, code) });
  }
  return {
    module: module.id,
    target: module.target,
    supported: true,
    responsePayload: payload,
    dtcs,
    message: dtcs.length ? `${dtcs.length} ${module.id} fault(s) reported` : `${module.id} reported no stored faults`,
  };
}

export function parseBmwFastDtcFrame(frame: Uint8Array, module: BmwDtcModule = BMW_DTC_MODULES[0]): BmwDtcScanResult | null {
  try {
    return parseBmwDtcResponse(decodeBmwFastTelegram(frame), module);
  } catch {
    return null;
  }
}

/** Backward-compatible DME parser for callers that already have a payload. */
export function parseDmeDtcResponse(payload: Uint8Array): BmwDtcScanResult {
  return parseBmwDtcResponse(payload, BMW_DTC_MODULES[0]);
}
