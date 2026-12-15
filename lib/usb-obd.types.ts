import type { KdcanVehicleValidation } from "@/lib/kdcan-vehicle";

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

export type UsbObdController = {
  devices: UsbDevice[];
  status: UsbStatus;
  error: string | null;
  validation: KdcanVehicleValidation | null;
  diagnostics: string[];
  refresh: () => Promise<void>;
  connect: (deviceName?: string) => Promise<boolean>;
  disconnect: () => Promise<void>;
  clearDiagnostics: () => void;
};
