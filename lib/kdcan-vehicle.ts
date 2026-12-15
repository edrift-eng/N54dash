import {
  createAdapterInfoProbe,
  decodeAdapterInfoResponse,
  decodeKdcanCanTelegram,
  encodeKdcanIsoTpTelegram,
  KDCAN_USB_BAUD_RATE,
  type KdcanAdapterInfo,
  type KdcanTelegramError,
} from "./kdcan-telegram";

export type KdcanByteReader = (timeoutMs: number) => Promise<Uint8Array<ArrayBufferLike>>;
export type KdcanByteWriter = (bytes: Uint8Array<ArrayBufferLike>) => Promise<number>;

export type KdcanVehicleValidation = {
  adapter: KdcanAdapterInfo;
  adapterHandshake: "confirmed" | "fallback";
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

function extractVin(payload: Uint8Array): string {
  if (payload.length < 20 || payload[0] !== 0x62 || payload[1] !== 0xf1 || payload[2] !== 0x90) {
    throw new KdcanVehicleValidationError("ECU returned an unexpected response to VIN request");
  }

  const vin = ascii(payload.slice(3)).replace(/[\u0000\r\n ]+$/g, "");
  if (!/^[A-Z0-9-]{17}$/.test(vin)) {
    throw new KdcanVehicleValidationError("ECU VIN response was present but did not contain a valid 17-character VIN");
  }
  return vin;
}

function extractPayload(buffer: Uint8Array): Uint8Array | null {
  if (buffer.length === 0) return null;

  // Smart adapters normally return the ISO-TP diagnostic payload directly. A
  // few firmwares return the same CAN telegram wrapper used for requests, so
  // accept and validate that documented form too.
  if (buffer[0] === 0x00 && (buffer[1] === 0x01 || buffer[1] === 0x03)) {
    if (buffer.length < 13) return null;
    const payloadLength = buffer[1] === 0x03
      ? (buffer[11] << 8) | buffer[12]
      : (buffer[8] << 8) | buffer[9];
    const payloadOffset = buffer[1] === 0x03 ? 13 : 10;
    const frameLength = payloadOffset + payloadLength + 1;
    if (frameLength > MAX_FRAME_LENGTH || buffer.length < frameLength) return null;
    return decodeKdcanCanTelegram(buffer.slice(0, frameLength)).payload;
  }

  if (buffer[0] === 0x62 || buffer[0] === 0x7f) return buffer;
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

  throw new KdcanVehicleValidationError(`${label} timed out; no validated response was received`);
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

    const request = encodeKdcanIsoTpTelegram(Uint8Array.from([0x22, 0xf1, 0x90]), {
      adapterType: adapter.adapterType,
      adapterVersion: adapter.adapterVersion,
      canTxId,
      canRxId,
      baudRate: canBaudRate,
      connectCheck: true,
      disconnectAfterRequest: false,
    });
    await writer(request);

    const payload = await readUntil(reader, extractPayload, timeoutMs, "BMW ECU VIN response");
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
