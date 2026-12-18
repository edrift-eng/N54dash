import { decodeBmwFastTelegram, encodeBmwFastTelegram } from "./kdcan-telegram";

export type BmwDtc = {
  module: string;
  code: string;
  status: number;
  description: string;
};

export type BmwDtcScanResult = {
  module: string;
  supported: boolean;
  responsePayload?: Uint8Array;
  dtcs: BmwDtc[];
  message: string;
};

/** UDS/KWP report-DTC-by-status-mask request. The DME target is 0x12. */
export function createDmeDtcReadRequest(): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x19, 0x02, 0xff]), 0xf1, 0x12);
}

/** UDS clearDiagnosticInformation request. Not exposed in the UI yet. */
export function createDmeDtcClearRequest(): Uint8Array {
  return encodeBmwFastTelegram(Uint8Array.from([0x14, 0xff, 0xff, 0xff]), 0xf1, 0x12);
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, "0").toUpperCase();
}

function descriptionFor(code: string): string {
  return `BMW DME fault ${code}`;
}

/**
 * Parse a positive UDS 0x59 response. The normal layout is:
 * 59 02 status-availability [DTC-hi DTC-mid DTC-lo status]...
 * Some E-series responses omit the availability byte, so both alignments
 * are accepted without inventing a fault when the payload is incomplete.
 */
export function parseDmeDtcResponse(payload: Uint8Array): BmwDtcScanResult {
  if (payload.length >= 3 && payload[0] === 0x7f) {
    return { module: "DME", supported: false, dtcs: [], responsePayload: payload, message: `DME rejected DTC read (NRC 0x${hex(payload[2], 2)})` };
  }
  if (payload.length < 2 || payload[0] !== 0x59 || payload[1] !== 0x02) {
    return { module: "DME", supported: false, dtcs: [], responsePayload: payload, message: "DME returned an unrecognised DTC response" };
  }

  const candidates = [3, 2].filter((offset) => (payload.length - offset) >= 4 && (payload.length - offset) % 4 === 0);
  const offset = candidates[0] ?? 3;
  const dtcs: BmwDtc[] = [];
  for (let index = offset; index + 3 < payload.length; index += 4) {
    const raw = (payload[index] << 16) | (payload[index + 1] << 8) | payload[index + 2];
    const status = payload[index + 3];
    if (raw === 0) continue;
    const code = `0x${hex(raw, 6)}`;
    dtcs.push({ module: "DME", code, status, description: descriptionFor(code) });
  }
  return {
    module: "DME",
    supported: true,
    responsePayload: payload,
    dtcs,
    message: dtcs.length ? `${dtcs.length} DME fault(s) reported` : "DME reported no stored faults",
  };
}

export function parseBmwFastDtcFrame(frame: Uint8Array): BmwDtcScanResult | null {
  try {
    return parseDmeDtcResponse(decodeBmwFastTelegram(frame));
  } catch {
    return null;
  }
}
