import { describe, expect, it } from "vitest";

import { createBmwDtcClearRequest, createDmeDtcReadRequest, parseBmwFastDtcFrame } from "./bmw-dtc";
import { encodeBmwFastTelegram } from "./kdcan-telegram";

describe("BMW DME DTC protocol", () => {
  it("builds a BMW FAST report-DTC request for DME 0x12", () => {
    const frame = createDmeDtcReadRequest();
    expect(Array.from(frame.slice(0, 7))).toEqual([0x84, 0x12, 0xf1, 0x18, 0x02, 0xff, 0xff]);
  });

  it("builds a BMW FAST clear-all request for the selected module", () => {
    const frame = createBmwDtcClearRequest(0x18);
    expect(Array.from(frame.slice(0, 6))).toEqual([0x83, 0x18, 0xf1, 0x14, 0xff, 0xff]);
  });

  it("parses a positive no-fault response", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x58, 0x00]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.supported).toBe(true);
    expect(result?.dtcs).toEqual([]);
    expect(result?.message).toContain("no stored faults");
  });

  it("parses a four-byte DTC record", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x58, 0x01, 0x12, 0x34, 0x28]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.dtcs).toEqual([{ module: "DME", code: "0x1234", status: 0x28, description: "BMW DME fault 0x1234; the module-specific text is not yet decoded in the app.", resolution: "Check the engine harness, power/grounds, related sensor or actuator, and read freeze-frame data with a BMW-capable tool before clearing." }]);
  });

  it("uses the supplied module-aware catalog for known N54 faults", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x58, 0x01, 0x29, 0xcc, 0x28]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.dtcs[0]).toMatchObject({
      module: "DME",
      code: "0x29CC",
      severity: "high",
      system: "Engine N54/MSD80",
      description: "Combustion misfires, several cylinders",
    });
    expect(result?.dtcs[0]?.resolution).toContain("plugs, coils, injectors");
  });

  it("reports a BMW negative response without fabricating a code", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x7f, 0x19, 0x11]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.supported).toBe(false);
    expect(result?.dtcs).toEqual([]);
    expect(result?.message).toContain("NRC 0x11");
  });
});
