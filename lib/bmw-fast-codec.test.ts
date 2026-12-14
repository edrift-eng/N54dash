import { describe, expect, it } from "vitest";

import { BmwFastFrameError, BmwFastStreamDecoder, decodeBmwFastFrame, encodeBmwFastFrame, checksum, payloadBounds } from "./bmw-fast-codec";
import { BmwEcuSession } from "./bmw-session";

const prefix = new Uint8Array([0x80, 0xf1, 0xd0]);

describe("BMW-FAST codec", () => {
  it("round-trips a short telegram and checksum", () => {
    const encoded = encodeBmwFastFrame(prefix, new Uint8Array([0x22, 0xf1, 0x90]));
    expect(encoded).toEqual(new Uint8Array([0x83, 0xf1, 0xd0, 0x22, 0xf1, 0x90, 0xe7]));
    expect(checksum(encoded, encoded.length - 1)).toBe(encoded[encoded.length - 1]);
    expect(decodeBmwFastFrame(encoded).payload).toEqual(new Uint8Array([0x22, 0xf1, 0x90]));
  });

  it("rejects a bad checksum", () => {
    const encoded = encodeBmwFastFrame(prefix, new Uint8Array([0x3e, 0x00]));
    encoded[encoded.length - 1] ^= 0xff;
    expect(() => decodeBmwFastFrame(encoded)).toThrow(BmwFastFrameError);
  });

  it("reassembles split frames and preserves pending bytes", () => {
    const first = encodeBmwFastFrame(prefix, new Uint8Array([0x62, 0xf1, 0x90, 0x01]));
    const second = encodeBmwFastFrame(prefix, new Uint8Array([0x7e]));
    const decoder = new BmwFastStreamDecoder();
    expect(decoder.push(first.slice(0, 3))).toHaveLength(0);
    expect(decoder.push(new Uint8Array([...first.slice(3), ...second.slice(0, 2)]))).toHaveLength(1);
    expect(decoder.pendingBytes()).toBe(2);
    expect(decoder.push(second.slice(2))).toHaveLength(1);
  });

  it("does not mark the ECU ready just because negotiation was requested", async () => {
    const session = new BmwEcuSession();
    const snapshot = await session.negotiate({ write: async () => undefined, read: async () => new Uint8Array() });
    expect(snapshot.state).toBe("unsupported");
    expect(snapshot.lastTelemetry).toBeNull();
  });

  it("recognizes a validated positive response frame", () => {
    const session = new BmwEcuSession();
    const frame = decodeBmwFastFrame(encodeBmwFastFrame(prefix, new Uint8Array([0x62, 0xf1, 0x90])));
    expect(session.acceptFrame(frame).state).toBe("ready");
    expect(payloadBounds(frame.raw)).toEqual({ offset: 3, length: 3 });
  });
});
