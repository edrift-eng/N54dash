export const KDCAN_USB_BAUD_RATE = 115200;
export const KDCAN_CAN_500K_CODE = 0x01;
export const KDCAN_CAN_100K_CODE = 0x09;
export const KDCAN_PROTOCOL_ISOTP = 0x02;
export const KDCAN_PROTOCOL_TP20 = 0x01;
export const KDCAN_FLAG_NO_ECHO = 0x01;
export const KDCAN_FLAG_CAN_ERROR = 0x02;
export const KDCAN_FLAG_CONNECT_CHECK = 0x04;
export const KDCAN_FLAG_DISCONNECT = 0x08;

export type KdcanCanConfig = {
  adapterType: number;
  adapterVersion: number;
  canTxId: number;
  canRxId: number;
  baudRate?: 500000 | 100000;
  connectCheck?: boolean;
  disconnectAfterRequest?: boolean;
};

export type KdcanCanTelegram = {
  raw: Uint8Array;
  telegramType: 0x01 | 0x03;
  protocol: number;
  baudCode: number;
  flags: number;
  canTxId: number | null;
  canRxId: number | null;
  payload: Uint8Array;
};

export type KdcanAdapterInfo = {
  adapterType: number;
  adapterVersion: number;
};

export class KdcanTelegramError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KdcanTelegramError";
  }
}

/** The adapter telegram checksum is the low byte of the additive byte sum. */
export function kdcanChecksum(bytes: Uint8Array, endExclusive = bytes.length, start = 0): number {
  let sum = 0;
  for (let index = start; index < endExclusive; index += 1) sum = (sum + bytes[index]) & 0xff;
  return sum;
}

function canBaudCode(baudRate: 500000 | 100000): number {
  return baudRate === 500000 ? KDCAN_CAN_500K_CODE : KDCAN_CAN_100K_CODE;
}

/**
 * Build a smart K+DCAN adapter telegram for an ISO-TP payload.
 *
 * The USB UART remains at 115200 8N1. The adapter telegram selects the
 * vehicle-side CAN bus and performs ISO-TP using the supplied CAN IDs; the
 * payload is the unsegmented diagnostic request (for example 22 F1 90).
 * Firmware versions >= 0x0009 use the extended 0x03 layout. Older versions
 * use the 0x01 layout. This codec does not guess adapter type/version: those
 * must come from the validated adapter-info handshake.
 */
export function encodeKdcanIsoTpTelegram(payload: Uint8Array, config: KdcanCanConfig): Uint8Array {
  if (config.adapterType < 0x0002) throw new KdcanTelegramError("Adapter does not support smart CAN telegrams");
  if (config.adapterVersion < 0x0009) throw new KdcanTelegramError("ISO-TP requires adapter firmware version 0x0009 or newer");
  if (config.canTxId < 0 || config.canRxId < 0 || config.canTxId > 0x7ff || config.canRxId > 0x7ff) {
    throw new KdcanTelegramError("ISO-TP requires valid 11-bit CAN TX/RX identifiers");
  }
  if (payload.length > 0xffff) throw new KdcanTelegramError("CAN payload is too large");

  const telegram = new Uint8Array(payload.length + 14);
  telegram[0] = 0x00;
  telegram[1] = 0x03;
  telegram[2] = KDCAN_PROTOCOL_ISOTP;
  telegram[3] = canBaudCode(config.baudRate ?? 500000);
  telegram[4] = KDCAN_FLAG_NO_ECHO | KDCAN_FLAG_CAN_ERROR |
    (config.connectCheck ? KDCAN_FLAG_CONNECT_CHECK : 0) |
    (config.disconnectAfterRequest ? KDCAN_FLAG_DISCONNECT : 0);
  telegram[5] = 0x00;
  telegram[6] = 0x00;
  telegram[7] = (config.canTxId >> 8) & 0xff;
  telegram[8] = config.canTxId & 0xff;
  telegram[9] = (config.canRxId >> 8) & 0xff;
  telegram[10] = config.canRxId & 0xff;
  telegram[11] = (payload.length >> 8) & 0xff;
  telegram[12] = payload.length & 0xff;
  telegram.set(payload, 13);
  telegram[telegram.length - 1] = kdcanChecksum(telegram, telegram.length - 1);
  return telegram;
}

export function decodeKdcanCanTelegram(bytes: Uint8Array): KdcanCanTelegram {
  if (bytes.length < 12) throw new KdcanTelegramError("K+DCAN CAN telegram is incomplete");
  if (bytes[0] !== 0x00 || (bytes[1] !== 0x01 && bytes[1] !== 0x03)) throw new KdcanTelegramError("K+DCAN CAN telegram type is invalid");
  if (kdcanChecksum(bytes, bytes.length - 1) !== bytes[bytes.length - 1]) throw new KdcanTelegramError("K+DCAN CAN telegram checksum mismatch");

  const extended = bytes[1] === 0x03;
  const lengthOffset = extended ? 11 : 8;
  const payloadOffset = extended ? 13 : 10;
  if (bytes.length < payloadOffset + 1) throw new KdcanTelegramError("K+DCAN CAN payload header is incomplete");
  const payloadLength = (bytes[lengthOffset] << 8) | bytes[lengthOffset + 1];
  if (payloadOffset + payloadLength + 1 !== bytes.length) throw new KdcanTelegramError("K+DCAN CAN payload length is invalid");

  return {
    raw: bytes,
    telegramType: bytes[1] as 0x01 | 0x03,
    protocol: bytes[2],
    baudCode: bytes[3],
    flags: bytes[4],
    canTxId: extended ? ((bytes[7] << 8) | bytes[8]) : null,
    canRxId: extended ? ((bytes[9] << 8) | bytes[10]) : null,
    payload: bytes.slice(payloadOffset, payloadOffset + payloadLength),
  };
}

/** Decode the raw FTDI D-CAN ISO-TP response envelope used by INPA-compatible cables. */
export function decodeDirectDcanResponse(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4) throw new KdcanTelegramError("Direct D-CAN response is incomplete");
  if (bytes[0] !== 0x01) throw new KdcanTelegramError(`Direct D-CAN returned status telegram 0x${bytes[0].toString(16).padStart(2, "0")}`);
  const payloadLength = (bytes[1] << 8) | bytes[2];
  if (bytes.length !== payloadLength + 4) throw new KdcanTelegramError("Direct D-CAN response length is invalid");
  if (kdcanChecksum(bytes, bytes.length - 1) !== bytes[bytes.length - 1]) {
    throw new KdcanTelegramError("Direct D-CAN response checksum mismatch");
  }
  return bytes.slice(3, 3 + payloadLength);
}

/**
 * Build a BMW FAST telegram for a serial D-CAN transport.
 *
 * The first byte is 0x80 | diagnostic payload length for payloads up to 63
 * bytes. The two address bytes are followed by the diagnostic payload and an
 * additive checksum over all preceding bytes. For the N54 DME, the default
 * ECU target is 0x12 and the tester/source address is 0xf1; 0xf1 is not a
 * valid substitute for the ECU target.
 */
export function encodeBmwFastTelegram(payload: Uint8Array, sourceAddress = 0xf1, targetAddress = 0x12): Uint8Array {
  if (payload.length > 0x3f) throw new KdcanTelegramError("BMW FAST telegram payload is too large");
  const telegram = new Uint8Array(payload.length + 4);
  telegram[0] = 0x80 | payload.length;
  telegram[1] = targetAddress;
  telegram[2] = sourceAddress;
  telegram.set(payload, 3);
  telegram[telegram.length - 1] = kdcanChecksum(telegram, telegram.length - 1);
  return telegram;
}

/** Decode a complete BMW FAST telegram and return its diagnostic payload. */
export function decodeBmwFastTelegram(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 5) throw new KdcanTelegramError("BMW FAST telegram is incomplete");
  const lengthWithoutChecksum = bytes[0] & 0x3f;
  if (lengthWithoutChecksum === 0 || lengthWithoutChecksum + 4 !== bytes.length) {
    throw new KdcanTelegramError("BMW FAST telegram length is invalid");
  }
  if (kdcanChecksum(bytes, bytes.length - 1) !== bytes[bytes.length - 1]) {
    throw new KdcanTelegramError("BMW FAST telegram checksum mismatch");
  }
  return bytes.slice(3, 3 + lengthWithoutChecksum);
}

/** Adapter-info probe used to learn the type/version before CAN telegrams. */
export function createAdapterInfoProbe(): Uint8Array {
  const probe = Uint8Array.from([0x82, 0xf1, 0xf1, 0xfd, 0xfd, 0x00]);
  probe[probe.length - 1] = kdcanChecksum(probe, probe.length - 1);
  return probe;
}

/** Optional ignition/status probe used to wake and select the adapter CAN path. */
export function createIgnitionStatusProbe(): Uint8Array {
  const probe = Uint8Array.from([0x82, 0xf1, 0xf1, 0xfe, 0xfe, 0x00]);
  probe[probe.length - 1] = kdcanChecksum(probe, probe.length - 1);
  return probe;
}

/** Configure the documented default escape-mode values before the firmware probe. */
export function createEscapeModeProbe(): Uint8Array {
  const probe = Uint8Array.from([0x84, 0xf1, 0xf1, 0x06, 0x55, 0xaa, 0xd5, 0x00]);
  probe[probe.length - 1] = kdcanChecksum(probe, probe.length - 1);
  return probe;
}

export function decodeIgnitionStatusResponse(bytes: Uint8Array): number {
  const probe = createIgnitionStatusProbe();
  if (bytes.length !== probe.length + 6) throw new KdcanTelegramError("Ignition-status response has an unexpected length");
  for (let index = 0; index < probe.length; index += 1) {
    if (bytes[index] !== probe[index]) throw new KdcanTelegramError("Ignition-status response echo mismatch");
  }
  if (kdcanChecksum(bytes, bytes.length - 1, probe.length) !== bytes[bytes.length - 1]) {
    throw new KdcanTelegramError("Ignition-status response checksum mismatch");
  }
  return bytes[probe.length + 4];
}

/** Decode the echoed type/version response to the adapter-info probe. */
export function decodeAdapterInfoResponse(bytes: Uint8Array): KdcanAdapterInfo {
  const probe = createAdapterInfoProbe();
  if (bytes.length !== probe.length + 9) throw new KdcanTelegramError("Adapter-info response has an unexpected length");
  for (let index = 0; index < probe.length; index += 1) {
    if (bytes[index] !== probe[index]) throw new KdcanTelegramError("Adapter-info response echo mismatch");
  }
  const responseOffset = probe.length;
  if (kdcanChecksum(bytes, bytes.length - 1, responseOffset) !== bytes[bytes.length - 1]) {
    throw new KdcanTelegramError("Adapter-info response checksum mismatch");
  }
  return {
    adapterType: (bytes[responseOffset + 5] | (bytes[responseOffset + 4] << 8)) & 0xffff,
    adapterVersion: (bytes[responseOffset + 7] | (bytes[responseOffset + 6] << 8)) & 0xffff,
  };
}
