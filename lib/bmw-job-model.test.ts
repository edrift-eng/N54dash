import { describe, expect, it } from "vitest";

import {
  BMW_MODULE_SCAN_TARGETS,
  N54_REFERENCE_JOBS,
  buildModuleScanPlan,
  mapN54JobResults,
  mbarAbsoluteToGaugePsi,
  normalizeBmwDtc,
} from "./bmw-job-model";

describe("BMW job model", () => {
  it("keeps the sample's actual and requested boost results distinct", () => {
    const job = N54_REFERENCE_JOBS.find((candidate) => candidate.name === "STATUS_MESSWERTBLOCK_LESEN");
    expect(job?.results.find((result) => result.name === "STAT_LADEDRUCK_WERT")?.role).toBe("actual");
    expect(job?.results.find((result) => result.name === "STAT_LADEDRUCK_SOLL_WERT")?.role).toBe("requested");
  });

  it("converts BMW absolute charge pressure to gauge psi", () => {
    expect(mbarAbsoluteToGaugePsi(1013.25)).toBeCloseTo(0, 6);
    expect(mbarAbsoluteToGaugePsi(1700, 1000)).toBeCloseTo(10.1526, 3);
  });

  it("maps named BMW results and never uses generic MAP", () => {
    const mapped = mapN54JobResults({
      STAT_LADEDRUCK_WERT: 1700,
      STAT_LADEDRUCK_SOLL_WERT: 1800,
      STAT_CTSCD_tClntLin_WERT: "94",
      STAT_LADELUFTTEMPERATUR_WERT: 38,
      STAT_GESCHWINDIGKEIT_WERT: 72,
      STAT_FAHRERWUNSCH_PEDAL_WERT: 43,
      MAP: 999,
    }, 1000);
    expect(mapped.telemetry.boost).toBeCloseTo(10.1526, 3);
    expect(mapped.boostActualMbar).toBe(1700);
    expect(mapped.boostRequestedMbar).toBe(1800);
    expect(mapped.telemetry).not.toHaveProperty("MAP");
  });

  it("marks sample-confirmed modules as readable and product targets as ECU-file pending", () => {
    const plan = buildModuleScanPlan("d-can");
    expect(plan).toHaveLength(BMW_MODULE_SCAN_TARGETS.length);
    expect(plan.find((module) => module.code === "DME")?.action).toBe("read_errors");
    expect(plan.find((module) => module.code === "DSC")?.action).toBe("read_errors");
    expect(plan.find((module) => module.code === "EGS")?.action).toBe("requires_ecu_file");
  });

  it("normalizes a module fault without fabricating missing codes", () => {
    expect(normalizeBmwDtc({ ecuName: "DSC", code: "5E20", text: "Wheel-speed sensor", details: { raw: "01" } })).toEqual({
      module: "DSC",
      code: "5E20",
      description: "Wheel-speed sensor",
      details: { raw: "01" },
    });
    expect(normalizeBmwDtc({ ecuName: "DME" })).toBeNull();
  });
});
