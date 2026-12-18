import type { KdcanVehicleValidation } from "@/lib/kdcan-vehicle";
import type { TelemetrySnapshot } from "@/lib/n54-data";
import type { BmwDtcScanResult } from "@/lib/bmw-dtc";

export type UsbStatus = "unsupported" | "idle" | "discovering" | "connecting" | "transport_connected" | "validating" | "vehicle_validated" | "validation_failed" | "error";

export type UsbDevice = {
  deviceName: string;
  vendorId: number;
  productId: number;
  manufacturerName: string;
  productName: string;
  serialNumber: string;
  hasPermission: boolean;
};

export type BmwDtcHistoryEntry = {
  timestamp: string;
  vin: string | null;
  scans: Array<Omit<BmwDtcScanResult, "responsePayload">>;
};

export type UsbObdController = {
  devices: UsbDevice[];
  status: UsbStatus;
  error: string | null;
  validation: KdcanVehicleValidation | null;
  liveTelemetry: Partial<TelemetrySnapshot> | null;
  lastLiveSampleAt: number | null;
  diagnostics: string[];
  dtcScans: BmwDtcScanResult[];
  scanningDtcs: boolean;
  clearingDtcs: boolean;
  scanDtcs: () => Promise<BmwDtcScanResult[]>;
  clearDtcs: () => Promise<boolean>;
  refresh: () => Promise<void>;
  connect: (deviceName?: string) => Promise<boolean>;
  disconnect: () => Promise<void>;
  clearDiagnostics: () => void;
};
