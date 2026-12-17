import { describe, expect, it } from "vitest";

import {
  createAdapterInfoProbe,
  createEscapeModeProbe,
  createIgnitionStatusProbe,
  encodeBmwFastTelegram,
  encodeKdcanIsoTpTelegram,
  kdcanChecksum,
} from "./kdcan-telegram";
import { validateKdcCanVehicle } from "./kdcan-vehicle";

function adapterResponse(type: number, version: number): Uint8Array {
  const probe = createAdapterInfoProbe();
  const response = new Uint8Array(probe.length + 9);
  response.set(probe);
  response[probe.length + 4] = (type >> 8) & 0xff;
  response[probe.length + 5] = type & 0xff;
  response[probe.length + 6] = (version >> 8) & 0xff;
  response[probe.length + 7] = version & 0xff;
  response[response.length - 1] = kdcanChecksum(response, response.length - 1, probe.length);
  return response;
}

function ignitionStatusResponse(): Uint8Array {
  const probe = createIgnitionStatusProbe();
  const response = new Uint8Array(probe.length + 6);
  response.set(probe);
  response[probe.length + 4] = 0x01;
  response[response.length - 1] = kdcanChecksum(response, response.length - 1, probe.length);
  return response;
}

describe("K+DCAN vehicle validation", () => {
  it("validates the adapter and ECU identity before returning a vehicle link", async () => {
    const writes: Uint8Array[] = [];
    const chunks = [
      ignitionStatusResponse(),
      createEscapeModeProbe(),
      adapterResponse(0x0002, 0x0009).slice(0, 4),
      adapterResponse(0x0002, 0x0009).slice(4),
      Uint8Array.from([0x62, 0xf1, 0x90, ...Array.from("WBA00000000000001").map((char) => char.charCodeAt(0))]),
    ];

    const result = await validateKdcCanVehicle(
      async () => chunks.shift() ?? new Uint8Array(0),
      async (bytes) => { writes.push(bytes); return bytes.length; },
      { timeoutMs: 100 },
    );

    expect(result.vin).toBe("WBA00000000000001");
    expect(result.adapter).toEqual({ adapterType: 0x0002, adapterVersion: 0x0009 });
    expect(result.adapterHandshake).toBe("confirmed");
    expect(writes).toHaveLength(4);
    expect(Array.from(writes[0])).toEqual(Array.from(createIgnitionStatusProbe()));
    expect(Array.from(writes[1])).toEqual(Array.from(createEscapeModeProbe()));
    expect(Array.from(writes[2])).toEqual(Array.from(createAdapterInfoProbe()));
    expect(Array.from(writes[3])).toEqual(Array.from(encodeKdcanIsoTpTelegram(Uint8Array.from([0x22, 0xf1, 0x90]), {
      adapterType: 0x0002,
      adapterVersion: 0x0009,
      canTxId: 0x6f1,
      canRxId: 0x6f9,
      baudRate: 500000,
      connectCheck: false,
      disconnectAfterRequest: false,
    })));
  });

  it("does not validate when the ECU returns a negative response", async () => {
    const chunks = [ignitionStatusResponse(), createEscapeModeProbe(), adapterResponse(0x0002, 0x0009), Uint8Array.from([0x7f, 0x22, 0x31])];
    await expect(validateKdcCanVehicle(
      async () => chunks.shift() ?? new Uint8Array(0),
      async (bytes) => bytes.length,
      { timeoutMs: 100 },
    )).rejects.toThrow(/rejected the VIN request/);
  });

  it("tries the CAN request when a cable omits the optional adapter-info response", async () => {
    const writes: Uint8Array[] = [];
    let reads = 0;
    const vinResponse = Uint8Array.from([0x62, 0xf1, 0x90, ...Array.from("WBA00000000000001").map((char) => char.charCodeAt(0))]);

    const result = await validateKdcCanVehicle(
      async () => {
        reads += 1;
        if (reads === 3) {
          await new Promise((resolve) => setTimeout(resolve, 6));
          return new Uint8Array(0);
        }
        if (reads === 1) return ignitionStatusResponse();
        if (reads === 2) return createEscapeModeProbe();
        return vinResponse;
      },
      async (bytes) => { writes.push(bytes); return bytes.length; },
      { timeoutMs: 5 },
    );

    expect(result.adapterHandshake).toBe("fallback");
    expect(result.vin).toBe("WBA00000000000001");
    expect(writes).toHaveLength(4);
  });

  it("falls back to the direct FTDI D-CAN response envelope", async () => {
    const directResponse = Uint8Array.from([0x01, 0x00, 0x14, 0x62, 0xf1, 0x90, ...Array.from("WBA00000000000001").map((char) => char.charCodeAt(0)), 0x00]);
    directResponse[directResponse.length - 1] = kdcanChecksum(directResponse, directResponse.length - 1);
    const writes: Uint8Array[] = [];
    let reads = 0;
    const result = await validateKdcCanVehicle(
      async () => {
        reads += 1;
        if (reads === 1) return ignitionStatusResponse();
        if (reads === 2) return createEscapeModeProbe();
        if (reads === 3 || reads === 4) {
          await new Promise((resolve) => setTimeout(resolve, 6));
          return new Uint8Array(0);
        }
        return directResponse;
      },
      async (bytes) => { writes.push(bytes); return bytes.length; },
      { timeoutMs: 5 },
    );
    expect(result.adapterHandshake).toBe("direct");
    expect(result.vin).toBe("WBA00000000000001");
    expect(Array.from(writes.at(-1) ?? [])).toEqual([0x22, 0xf1, 0x90]);
  });

  it("queries CAS when the E-series DME returns only a short KWP identification", async () => {
    const writes: Uint8Array[] = [];
    const dmeNegative = encodeBmwFastTelegram(Uint8Array.from([0x7f, 0x22, 0x12]), 0x12, 0xf1);
    const dmeShortVin = encodeBmwFastTelegram(
      Uint8Array.from([0x5a, 0x90, ...Array.from("VG74981").map((char) => char.charCodeAt(0))]),
      0x12,
      0xf1,
    );
    const casVin = encodeBmwFastTelegram(
      Uint8Array.from([0x5a, 0x90, ...Array.from("WBA00000000000001").map((char) => char.charCodeAt(0))]),
      0x40,
      0xf1,
    );
    const result = await validateKdcCanVehicle(
      async () => {
        if (writes.length === 1) return ignitionStatusResponse();
        if (writes.length === 2) return createEscapeModeProbe();
        if (writes.length === 5) return dmeNegative;
        if (writes.length === 6) return dmeShortVin;
        if (writes.length === 7) return casVin;
        return new Uint8Array(0);
      },
      async (bytes) => { writes.push(bytes); return bytes.length; },
      { timeoutMs: 5 },
    );

    expect(result.vin).toBe("WBA00000000000001");
    expect(Array.from(writes.at(-1) ?? [])).toEqual([0x82, 0x40, 0xf1, 0x1a, 0x90, 0x5d]);
  });
});
