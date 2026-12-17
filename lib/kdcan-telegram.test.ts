import { describe, expect, it } from "vitest";

import {
  KDCAN_FLAG_CAN_ERROR,
  KDCAN_FLAG_DISCONNECT,
  KDCAN_FLAG_NO_ECHO,
  createAdapterInfoProbe,
  createEscapeModeProbe,
  decodeBmwFastTelegram,
  decodeDirectDcanResponse,
  decodeAdapterInfoResponse,
  decodeKdcanCanTelegram,
  encodeBmwFastTelegram,
  encodeKdcanIsoTpTelegram,
  kdcanChecksum,
} from "./kdcan-telegram";

describe("BMW FAST framing", () => {
  it("encodes the D-CAN VIN request with length, addresses, and additive checksum", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x22, 0xf1, 0x90]));
    expect(Array.from(frame)).toEqual([0x83, 0x12, 0xf1, 0x22, 0xf1, 0x90, 0x29]);
  });

  it("decodes a valid BMW FAST VIN response", () => {
    const payload = Uint8Array.from([0x62, 0xf1, 0x90, ...Array.from("WBA00000000000001").map((char) => char.charCodeAt(0))]);
    const frame = encodeBmwFastTelegram(payload);
    expect(Array.from(decodeBmwFastTelegram(frame))).toEqual(Array.from(payload));
  });
});

describe("smart K+DCAN telegram codec", () => {
  it("builds the validated extended ISO-TP telegram layout", () => {
    const telegram = encodeKdcanIsoTpTelegram(Uint8Array.from([0x22, 0xf1, 0x90]), {
      adapterType: 0x0002,
      adapterVersion: 0x0009,
      canTxId: 0x06f1,
      canRxId: 0x06f9,
      baudRate: 500000,
      disconnectAfterRequest: true,
    });

    expect(Array.from(telegram)).toEqual([
      0x00, 0x03, 0x02, 0x01,
      KDCAN_FLAG_NO_ECHO | KDCAN_FLAG_CAN_ERROR | KDCAN_FLAG_DISCONNECT,
      0x00, 0x00,
      0x06, 0xf1, 0x06, 0xf9,
      0x00, 0x03,
      0x22, 0xf1, 0x90,
      0xad,
    ]);
    expect(telegram[telegram.length - 1]).toBe(kdcanChecksum(telegram, telegram.length - 1));
  });

  it("round-trips a validated ISO-TP telegram", () => {
    const encoded = encodeKdcanIsoTpTelegram(Uint8Array.from([0x10, 0x03, 0x22]), {
      adapterType: 0x0002,
      adapterVersion: 0x0009,
      canTxId: 0x7e0,
      canRxId: 0x7e8,
      baudRate: 100000,
    });
    const decoded = decodeKdcanCanTelegram(encoded);
    expect(decoded.protocol).toBe(0x02);
    expect(decoded.baudCode).toBe(0x09);
    expect(decoded.canTxId).toBe(0x7e0);
    expect(decoded.canRxId).toBe(0x7e8);
    expect(decoded.payload).toEqual(Uint8Array.from([0x10, 0x03, 0x22]));
  });

  it("creates the adapter-info type/version probe", () => {
    const probe = createAdapterInfoProbe();
    expect(Array.from(probe)).toEqual([0x82, 0xf1, 0xf1, 0xfd, 0xfd, 0x5e]);
  });

  it("creates the documented escape-mode setup probe", () => {
    expect(Array.from(createEscapeModeProbe())).toEqual([
      0x84, 0xf1, 0xf1, 0x06, 0x55, 0xaa, 0xd5, 0x40,
    ]);
  });

  it("decodes the echoed adapter type/version response", () => {
    const response = Uint8Array.from([
      0x82, 0xf1, 0xf1, 0xfd, 0xfd, 0x5e,
      0x82, 0xf1, 0xf1, 0xfd, 0x00, 0x02, 0x00, 0x09, 0x6c,
    ]);
    expect(decodeAdapterInfoResponse(response)).toEqual({ adapterType: 0x0002, adapterVersion: 0x0009 });
  });

  it("decodes the direct FTDI D-CAN response envelope", () => {
    const response = Uint8Array.from([0x01, 0x00, 0x03, 0x62, 0xf1, 0x90, 0xe7]);
    expect(decodeDirectDcanResponse(response)).toEqual(Uint8Array.from([0x62, 0xf1, 0x90]));
  });

  it("rejects ISO-TP on firmware too old for the extended CAN layout", () => {
    expect(() => encodeKdcanIsoTpTelegram(Uint8Array.from([0x3e, 0x00]), {
      adapterType: 0x0002,
      adapterVersion: 0x0008,
      canTxId: 0x6f1,
      canRxId: 0x6f9,
    })).toThrow(/0x0009/);
  });

  it("rejects a corrupt checksum", () => {
    const telegram = encodeKdcanIsoTpTelegram(Uint8Array.from([0x3e, 0x00]), {
      adapterType: 0x0002,
      adapterVersion: 0x0009,
      canTxId: 0x6f1,
      canRxId: 0x6f9,
    });
    telegram[telegram.length - 1] ^= 0xff;
    expect(() => decodeKdcanCanTelegram(telegram)).toThrow(/checksum/);
  });
});
