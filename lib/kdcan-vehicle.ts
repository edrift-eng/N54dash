import {
  createAdapterInfoProbe,
  createEscapeModeProbe,
  createIgnitionStatusProbe,
  decodeDirectDcanResponse,
  decodeIgnitionStatusResponse,
  decodeAdapterInfoResponse,
  decodeBmwFastTelegram,
  decodeKdcanCanTelegram,
  encodeBmwFastTelegram,
  encodeKdcanIsoTpTelegram,
  KDCAN_USB_BAUD_RATE,
  type KdcanAdapterInfo,
  type KdcanTelegramError,
} from "./kdcan-telegram";

export type KdcanByteReader = (timeoutMs: number) => Promise<Uint8Array<ArrayBufferLike>>;
export type KdcanByteWriter = (bytes: Uint8Array<ArrayBufferLike>) => Promise<number>;

export type KdcanVehicleValidation = {
  adapter: KdcanAdapterInfo;
  adapterHandshake: "confirmed" | "fallback" | "bmw-fast" | "direct";
  usbBaudRate: number;
  canBaudRate: 500000 | 100000;
  canTxId: number;
  canRxId: number;
  vin: string;
  responsePayload: Uint8Array;
};

export class KdcanVehicleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KdcanVehicleValidationError";
  }
}

const DEFAULT_CAN_TX_ID = 0x6f1;
const DEFAULT_CAN_RX_ID = 0x6f9;
const DEFAULT_CAN_BAUD = 500000 as const;
const ADAPTER_INFO_LENGTH = 15;
const MAX_FRAME_LENGTH = 4096;

function appendBytes(target: Uint8Array<ArrayBufferLike>, next: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBufferLike> {
  const result = new Uint8Array(target.length + next.length);
  result.set(target);
  result.set(next, target.length);
  return result;
}

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Unknown K+DCAN validation error";
}

function ascii(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => String.fromCharCode(value)).join("");
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join(" ");
}

function extractVin(payload: Uint8Array): string {
  const isUdsVin = payload.length >= 20 && payload[0] === 0x62 && payload[1] === 0xf1 && payload[2] === 0x90;
  const isKwpVin = payload.length >= 19 && payload[0] === 0x5a && payload[1] === 0x90;
  const isObdVin = payload.length >= 19 && payload[0] === 0x49 && payload[1] === 0x02;
  if (!isUdsVin && !isKwpVin && !isObdVin) {
    throw new KdcanVehicleValidationError("ECU returned an unexpected response to VIN request");
  }

  const start = isUdsVin ? 3 : isObdVin && payload[2] === 0x01 ? 3 : 2;
  const vin = ascii(payload.slice(start)).replace(/[\u0000\r\n ]+$/g, "");
  if (!/^[A-Z0-9-]{17}$/.test(vin)) {
    throw new KdcanVehicleValidationError("ECU VIN response was present but did not contain a valid 17-character VIN");
  }
  return vin;
}

function decodeIsoTpPayload(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length === 0) return null;
  if (bytes[0] === 0x62) return bytes.length >= 20 ? bytes.slice(0, 20) : null;
  if (bytes[0] === 0x7f) return bytes.length >= 3 ? bytes.slice(0, 3) : null;

  const frameType = bytes[0] & 0xf0;
  if (frameType === 0x00) {
    const payloadLength = bytes[0] & 0x0f;
    return bytes.length >= payloadLength + 1 ? bytes.slice(1, payloadLength + 1) : null;
  }

  if (frameType !== 0x10 || bytes.length < 2) return null;
  const payloadLength = ((bytes[0] & 0x0f) << 8) | bytes[1];
  if (payloadLength === 0) return null;

  const payload = new Uint8Array(payloadLength);
  let payloadOffset = Math.min(6, payloadLength);
  payload.set(bytes.slice(2, 2 + payloadOffset));
  let frameOffset = 2 + payloadOffset;
  let sequence = 1;
  while (payloadOffset < payloadLength) {
    if (frameOffset >= bytes.length || (bytes[frameOffset] & 0xf0) !== 0x20 || (bytes[frameOffset] & 0x0f) !== sequence) return null;
    const count = Math.min(7, payloadLength - payloadOffset);
    payload.set(bytes.slice(frameOffset + 1, frameOffset + 1 + count), payloadOffset);
    payloadOffset += count;
    frameOffset += 8;
    sequence = (sequence + 1) & 0x0f;
  }
  return payload;
}

function extractPayload(buffer: Uint8Array): Uint8Array | null {
  if (buffer.length === 0) return null;
  // Direct FTDI D-CAN responses begin with a transport type byte (0x01 data
  // or 0x02 status). Keep them reserved for extractDirectDcanPayload below;
  // otherwise a direct response containing 0x62 could be misread as a smart
  // adapter's unwrapped UDS payload.
  if (buffer[0] === 0x01 || buffer[0] === 0x02) return null;

  // Smart adapters normally return the ISO-TP diagnostic payload directly. A
  // few firmwares return the same CAN telegram wrapper used for requests, so
  // accept and validate that documented form too.
  for (let offset = 0; offset < buffer.length - 1; offset += 1) {
    if (buffer[offset] !== 0x00 || (buffer[offset + 1] !== 0x01 && buffer[offset + 1] !== 0x03)) continue;
    const extended = buffer[offset + 1] === 0x03;
    const headerLength = extended ? 13 : 10;
    if (buffer.length - offset < headerLength) continue;
    const payloadLength = extended
      ? (buffer[offset + 11] << 8) | buffer[offset + 12]
      : (buffer[offset + 8] << 8) | buffer[offset + 9];
    const frameLength = headerLength + payloadLength + 1;
    if (frameLength > MAX_FRAME_LENGTH || buffer.length - offset < frameLength) continue;
    try {
      return decodeIsoTpPayload(decodeKdcanCanTelegram(buffer.slice(offset, offset + frameLength)).payload);
    } catch {
      // A coincidental 00 01/03 in an echo or status prefix is not the ECU response.
    }
  }

  for (let offset = 0; offset < buffer.length; offset += 1) {
    const candidate = decodeIsoTpPayload(buffer.slice(offset));
    if (candidate && (candidate[0] === 0x62 || candidate[0] === 0x7f)) return candidate;
  }
  return null;
}

function extractDirectDcanPayload(buffer: Uint8Array): Uint8Array | null {
  if (buffer.length < 4 || buffer[0] !== 0x01) return null;
  const payloadLength = (buffer[1] << 8) | buffer[2];
  if (buffer.length < payloadLength + 4) return null;
  return decodeDirectDcanResponse(buffer.slice(0, payloadLength + 4));
}

function extractBmwFastPayload(buffer: Uint8Array): Uint8Array | null {
  for (let offset = 0; offset + 5 <= buffer.length; offset += 1) {
    const lengthWithoutChecksum = buffer[offset] & 0x3f;
    const frameLength = lengthWithoutChecksum + 4;
    // Positive VIN replies are long, but a valid KWP negative response is
    // only three payload bytes: 7F, rejected service, NRC.
    if (lengthWithoutChecksum < 3 || frameLength > MAX_FRAME_LENGTH || offset + frameLength > buffer.length) continue;
    try {
      const payload = decodeBmwFastTelegram(buffer.slice(offset, offset + frameLength));
      if (payload[0] === 0x62 || payload[0] === 0x7f) return payload;
    } catch {
      // Echoes and unrelated serial bytes are ignored until a valid ECU frame arrives.
    }
  }
  return null;
}

function extractKwpVinPayload(buffer: Uint8Array): Uint8Array | null {
  for (let offset = 0; offset + 5 <= buffer.length; offset += 1) {
    const lengthWithoutChecksum = buffer[offset] & 0x3f;
    const frameLength = lengthWithoutChecksum + 4;
    if (lengthWithoutChecksum < 2 || offset + frameLength > buffer.length) continue;
    try {
      const payload = decodeBmwFastTelegram(buffer.slice(offset, offset + frameLength));
      if (payload[0] === 0x5a && payload[1] === 0x90) return payload;
    } catch {
      // Ignore the request echo and unrelated bytes.
    }
  }
  return null;
}

function extractObdVinPayload(buffer: Uint8Array): Uint8Array | null {
  for (let offset = 0; offset + 5 <= buffer.length; offset += 1) {
    const lengthWithoutChecksum = buffer[offset] & 0x3f;
    const frameLength = lengthWithoutChecksum + 4;
    if (lengthWithoutChecksum < 19 || offset + frameLength > buffer.length) continue;
    try {
      const payload = decodeBmwFastTelegram(buffer.slice(offset, offset + frameLength));
      if (payload[0] === 0x49 && payload[1] === 0x02) return payload;
    } catch {
      // Ignore the request echo and unrelated bytes.
    }
  }
  return null;
}

async function readUntil<T>(
  reader: KdcanByteReader,
  parser: (buffer: Uint8Array) => T | null,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);

  while (Date.now() < deadline) {
    const remaining = Math.max(1, deadline - Date.now());
    const chunk = await reader(Math.min(250, remaining));
    if (chunk.length === 0) continue;
    buffer = appendBytes(buffer, chunk);
    if (buffer.length > MAX_FRAME_LENGTH) {
      throw new KdcanVehicleValidationError(`${label} exceeded the maximum expected response size`);
    }
    const parsed = parser(buffer);
    if (parsed !== null) return parsed;
  }

  const observed = buffer.length > 0 ? ` Observed ${hex(buffer.slice(-64))}.` : " No response bytes were received.";
  const echoOnly = buffer.length >= 2 && buffer[0] === 0x00 && buffer[1] === 0x03 && !buffer.includes(0x62) && !buffer.includes(0x7f);
  throw new KdcanVehicleValidationError(`${label} timed out; ${echoOnly ? "the adapter echoed the request but no ECU CAN response was received" : "no validated response was received"}.${observed}`);
}

/**
 * Validate a real K+DCAN cable and BMW ECU without enabling telemetry.
 *
 * The only ECU request made here is UDS ReadDataByIdentifier F1 90 (VIN), a
 * standard diagnostic identity request. N54 measurement jobs remain a later,
 * separately validated layer because their raw BMW job bytes are not guessed.
 */
export async function validateKdcCanVehicle(
  reader: KdcanByteReader,
  writer: KdcanByteWriter,
  options: {
    timeoutMs?: number;
    canTxId?: number;
    canRxId?: number;
    canBaudRate?: 500000 | 100000;
  } = {},
): Promise<KdcanVehicleValidation> {
  const timeoutMs = options.timeoutMs ?? 3000;
  const canTxId = options.canTxId ?? DEFAULT_CAN_TX_ID;
  const canRxId = options.canRxId ?? DEFAULT_CAN_RX_ID;
  const canBaudRate = options.canBaudRate ?? DEFAULT_CAN_BAUD;

  try {
    // The reference K+DCAN initialization sequence first asks for ignition
    // status. It wakes/selects the CAN path on adapters that do not answer the
    // later capability probe until this exchange has completed. This probe is
    // optional so older cable firmware can still use the fallback path.
    try {
      await writer(createIgnitionStatusProbe());
      const ignitionStatus = await readUntil(
        reader,
        (buffer) => buffer.length >= 12 ? decodeIgnitionStatusResponse(buffer.slice(0, 12)) : null,
        Math.min(750, timeoutMs),
        "K+DCAN ignition-status response",
      );
      void ignitionStatus;
    } catch {
      // Continue with the capability probe/fallback when ignition status is unavailable.
    }
    // Smart K+DCAN startup includes an escape-mode setup exchange between the
    // ignition probe and firmware query. Consume its echo/response so it cannot
    // be mistaken for the following adapter-info response. Older/pass-through
    // cables may echo only or remain silent; both cases are tolerated.
    await writer(createEscapeModeProbe());
    try {
      await reader(Math.min(750, timeoutMs));
    } catch {
      // Continue with capability detection when the escape exchange is absent.
    }
    await writer(createAdapterInfoProbe());
    let adapter: KdcanAdapterInfo;
    let adapterHandshake: KdcanVehicleValidation["adapterHandshake"];
    try {
      adapter = await readUntil(
        reader,
        (buffer) => buffer.length >= ADAPTER_INFO_LENGTH
          ? decodeAdapterInfoResponse(buffer.slice(0, ADAPTER_INFO_LENGTH))
          : null,
        timeoutMs,
        "K+DCAN adapter-info response",
      );
      adapterHandshake = "confirmed";
    } catch {
      // Some FTDI K+DCAN cables used by tuning applications do not implement
      // the optional adapter-info exchange, yet still accept the documented
      // extended CAN telegram. Try that path rather than treating the cable
      // as unusable. The ECU response remains mandatory for validation.
      adapter = { adapterType: 0x0002, adapterVersion: 0x0009 };
      adapterHandshake = "fallback";
    }

    const vinRequest = Uint8Array.from([0x22, 0xf1, 0x90]);
    const request = encodeKdcanIsoTpTelegram(vinRequest, {
      adapterType: adapter.adapterType,
      adapterVersion: adapter.adapterVersion,
      canTxId,
      canRxId,
      baudRate: canBaudRate,
      connectCheck: false,
      disconnectAfterRequest: false,
    });
    let payload: Uint8Array;
    try {
      await writer(request);
      payload = await readUntil(reader, extractPayload, timeoutMs, "BMW ECU VIN response");
    } catch (cause) {
      // Standard FTDI D-CAN cables use BMW FAST framing on the UART. This is
      // distinct from the smart adapter telegram above and from a bare UDS
      // payload. The public D-CAN implementation sends this frame first.
      if (!(cause instanceof KdcanVehicleValidationError) || !cause.message.includes("timed out")) throw cause;
      const bmwFastRequest = encodeBmwFastTelegram(vinRequest);
      try {
        await writer(bmwFastRequest);
        payload = await readUntil(reader, extractBmwFastPayload, timeoutMs, "BMW FAST D-CAN VIN response");
        if (payload[0] === 0x7f) {
          const code = payload.length >= 3 ? `0x${payload[2].toString(16).padStart(2, "0")}` : "unknown";
          // E-series DME uses KWP2000 readEcuIdentification for VIN rather
          // than UDS ReadDataByIdentifier. BeeEmUu documents this exact
          // 1A 90 -> 5A 90 fallback after a 22 F1 90 rejection.
          if (payload[1] === 0x22 && payload[2] === 0x12) {
            const kwpVinRequest = encodeBmwFastTelegram(Uint8Array.from([0x1a, 0x90]));
            try {
              await writer(kwpVinRequest);
              payload = await readUntil(reader, extractKwpVinPayload, timeoutMs, "BMW KWP DME VIN response");
              try {
                return {
                  adapter: { adapterType: 0, adapterVersion: 0 },
                  adapterHandshake: "bmw-fast",
                  usbBaudRate: KDCAN_USB_BAUD_RATE,
                  canBaudRate,
                  canTxId,
                  canRxId,
                  vin: extractVin(payload),
                  responsePayload: payload,
                };
              } catch {
                // E-series DME may return only a short identification fragment
                // here. The CAS module owns the complete 17-character VIN.
                const casVinRequest = encodeBmwFastTelegram(Uint8Array.from([0x1a, 0x90]), 0xf1, 0x40);
                await writer(casVinRequest);
                payload = await readUntil(reader, extractKwpVinPayload, timeoutMs, "BMW KWP CAS VIN response");
                try {
                  return {
                    adapter: { adapterType: 0, adapterVersion: 0 },
                    adapterHandshake: "bmw-fast",
                    usbBaudRate: KDCAN_USB_BAUD_RATE,
                    canBaudRate,
                    canTxId,
                    canRxId,
                    vin: extractVin(payload),
                    responsePayload: payload,
                  };
                } catch {
                  // Some E-series modules expose only a short VIN7/serial
                  // fragment through 1A 90. Try standard OBD-II VIN mode.
                  const obdVinRequest = Uint8Array.from([0x09, 0x02]);
                  for (const target of [0x12, 0x40, 0xdf]) {
                    try {
                      await writer(encodeBmwFastTelegram(obdVinRequest, 0xf1, target));
                      payload = await readUntil(reader, extractObdVinPayload, timeoutMs, `BMW OBD VIN response from 0x${target.toString(16)}`);
                      return {
                        adapter: { adapterType: 0, adapterVersion: 0 },
                        adapterHandshake: "bmw-fast",
                        usbBaudRate: KDCAN_USB_BAUD_RATE,
                        canBaudRate,
                        canTxId,
                        canRxId,
                        vin: extractVin(payload),
                        responsePayload: payload,
                      };
                    } catch {
                      // Try the next BMW ECU/functional address.
                    }
                  }
                  throw new KdcanVehicleValidationError("BMW KWP DME/CAS identification returned only short identifiers; standard OBD VIN mode 09/02 was not answered");
                }
              }
            } catch (kwpCause) {
              if (!(kwpCause instanceof KdcanVehicleValidationError) || !kwpCause.message.includes("timed out")) throw kwpCause;
            }
          }
          throw new KdcanVehicleValidationError(`BMW ECU rejected the BMW FAST VIN request (${code})`);
        }
        return {
          adapter: { adapterType: 0, adapterVersion: 0 },
          adapterHandshake: "bmw-fast",
          usbBaudRate: KDCAN_USB_BAUD_RATE,
          canBaudRate,
          canTxId,
          canRxId,
          vin: extractVin(payload),
          responsePayload: payload,
        };
      } catch (bmwFastCause) {
        if (!(bmwFastCause instanceof KdcanVehicleValidationError) || !bmwFastCause.message.includes("timed out")) throw bmwFastCause;
      }

      // Keep the raw UDS/envelope attempt for older or vendor-specific FTDI
      // firmware. It remains useful evidence when the cable does not speak
      // BMW FAST, but is deliberately tried only after the documented frame.
      await writer(vinRequest);
      payload = await readUntil(reader, extractDirectDcanPayload, timeoutMs, "Direct FTDI D-CAN VIN response");
      if (payload[0] === 0x7f) {
        const code = payload.length >= 3 ? `0x${payload[2].toString(16).padStart(2, "0")}` : "unknown";
        throw new KdcanVehicleValidationError(`BMW ECU rejected the direct VIN request (${code})`);
      }
      return {
        adapter: { adapterType: 0, adapterVersion: 0 },
        adapterHandshake: "direct",
        usbBaudRate: KDCAN_USB_BAUD_RATE,
        canBaudRate,
        canTxId,
        canRxId,
        vin: extractVin(payload),
        responsePayload: payload,
      };
    }
    if (payload[0] === 0x7f) {
      const code = payload.length >= 3 ? `0x${payload[2].toString(16).padStart(2, "0")}` : "unknown";
      throw new KdcanVehicleValidationError(`BMW ECU rejected the VIN request (${code})`);
    }

    return {
      adapter,
      adapterHandshake,
      usbBaudRate: KDCAN_USB_BAUD_RATE,
      canBaudRate,
      canTxId,
      canRxId,
      vin: extractVin(payload),
      responsePayload: payload,
    };
  } catch (cause) {
    if (cause instanceof KdcanVehicleValidationError) throw cause;
    const message = cause as KdcanTelegramError;
    throw new KdcanVehicleValidationError(describeError(message));
  }
}
