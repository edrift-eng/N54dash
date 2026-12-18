import { describe, expect, it } from "vitest";

import { createDmeDtcReadRequest, parseBmwFastDtcFrame } from "./bmw-dtc";
import { encodeBmwFastTelegram } from "./kdcan-telegram";

describe("BMW DME DTC protocol", () => {
  it("builds a BMW FAST report-DTC request for DME 0x12", () => {
    const frame = createDmeDtcReadRequest();
    expect(Array.from(frame.slice(0, 6))).toEqual([0x83, 0x12, 0xf1, 0x19, 0x02, 0xff]);
  });

  it("parses a positive no-fault response", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x59, 0x02, 0xff]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.supported).toBe(true);
    expect(result?.dtcs).toEqual([]);
    expect(result?.message).toContain("no stored faults");
  });

  it("parses a four-byte DTC record", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x59, 0x02, 0xff, 0x12, 0x34, 0x56, 0x28]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.dtcs).toEqual([{ module: "DME", code: "0x123456", status: 0x28, description: "BMW DME fault 0x123456" }]);
  });

  it("reports a BMW negative response without fabricating a code", () => {
    const frame = encodeBmwFastTelegram(Uint8Array.from([0x7f, 0x19, 0x11]));
    const result = parseBmwFastDtcFrame(frame);
    expect(result?.supported).toBe(false);
    expect(result?.dtcs).toEqual([]);
    expect(result?.message).toContain("NRC 0x11");
  });
});
