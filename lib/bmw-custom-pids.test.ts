import { describe, expect, it } from "vitest";

import { mapBmwCustomSampleToTelemetry } from "./bmw-custom-pids";

describe("BMW custom telemetry mapping", () => {
  it("maps absolute charge pressure to gauge PSI using barometric pressure", () => {
    const mapped = mapBmwCustomSampleToTelemetry({ boostPressureAbs: 170, barometricPressure: 101.3 });
    expect(mapped.boost).toBeCloseTo(9.96, 2);
  });

  it("uses the documented ambient fallback when barometric pressure is unavailable", () => {
    const mapped = mapBmwCustomSampleToTelemetry({ boostPressureAbs: 121.3 });
    expect(mapped.boost).toBeCloseTo(2.9, 2);
  });

  it("falls back to manifold pressure when absolute boost is unavailable", () => {
    const mapped = mapBmwCustomSampleToTelemetry({ manifoldPressure: 120, barometricPressure: 100 });
    expect(mapped.boost).toBeCloseTo(2.9, 2);
  });

  it("maps the DME oil temperature channel into the oil gauge field", () => {
    expect(mapBmwCustomSampleToTelemetry({ oilTempDme: 103 }).oil).toBe(103);
  });

  it("uses the alternate oil channel when the primary DME channel is absent", () => {
    expect(mapBmwCustomSampleToTelemetry({ oilTempAlt: 101 }).oil).toBe(101);
  });
});
