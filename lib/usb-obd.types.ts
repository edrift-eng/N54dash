export type UsbStatus = "unsupported" | "idle" | "discovering" | "connecting" | "transport_connected" | "error";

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
  refresh: () => Promise<void>;
  connect: (deviceName?: string) => Promise<boolean>;
  disconnect: () => Promise<void>;
};
