import { useCallback, useMemo, useState } from "react";
import { SerialTransport, type USBDevice } from "react-native-serial-transport";

import type { UsbDevice as AppUsbDevice, UsbObdController, UsbStatus } from "@/lib/usb-obd.types";

function normalizeDevice(device: USBDevice): AppUsbDevice {
  return {
    deviceName: device.deviceName,
    vendorId: device.vendorId,
    productId: device.productId,
    manufacturerName: device.manufacturerName || "Unknown manufacturer",
    productName: device.productName || "USB serial adapter",
    serialNumber: device.serialNumber || "No serial",
    hasPermission: device.hasPermission,
  };
}

export function useUsbObd(): UsbObdController {
  const transport = useMemo(() => new SerialTransport(), []);
  const [devices, setDevices] = useState<AppUsbDevice[]>([]);
  const [status, setStatus] = useState<UsbStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setStatus("discovering");
    setError(null);
    try {
      const found = await transport.listDevices();
      setDevices(found.map(normalizeDevice));
      setStatus("idle");
      if (found.length === 0) setError("No USB serial device found. Connect the K+DCAN cable with a USB-OTG adapter, then refresh.");
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "USB discovery failed");
    }
  }, [transport]);

  const connect = useCallback(async (deviceName?: string) => {
    setStatus("connecting");
    setError(null);
    try {
      const target = deviceName ?? devices[0]?.deviceName;
      if (!target) throw new Error("No USB adapter selected");
      const result = await transport.connect(target, 115200);
      if (!result || !result.toLowerCase().includes("connected")) throw new Error(result || "USB adapter did not open");
      setStatus("transport_connected");
      return true;
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Unable to open the USB serial adapter");
      return false;
    }
  }, [devices, transport]);

  const disconnect = useCallback(async () => {
    try { await transport.disconnect(); } finally { setStatus("idle"); }
  }, [transport]);

  return { devices, status, error, refresh, connect, disconnect };
}
