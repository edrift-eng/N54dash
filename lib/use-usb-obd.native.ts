import { useCallback, useMemo, useRef, useState } from "react";
import { SerialTransport, type USBDevice } from "react-native-serial-transport";

import { validateKdcCanVehicle, type KdcanVehicleValidation } from "@/lib/kdcan-vehicle";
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
  const [validation, setValidation] = useState<KdcanVehicleValidation | null>(null);
  const connectedRef = useRef(false);
  const connectingRef = useRef(false);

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
    // The Android serial module rejects a second connect() while its port is
    // open. Treat repeated taps as idempotent instead of surfacing that
    // implementation error to the user.
    if (connectedRef.current || connectingRef.current) return true;
    connectingRef.current = true;
    setStatus("connecting");
    setError(null);
    setValidation(null);
    try {
      const target = deviceName ?? devices[0]?.deviceName;
      if (!target) throw new Error("No USB adapter selected");
      const result = await transport.connect(target, 115200);
      if (!result || !result.toLowerCase().includes("connected")) throw new Error(result || "USB adapter did not open");
      connectedRef.current = true;

      // Opening the transport is intentionally non-blocking. The app can
      // continue to run while the adapter/ECU self-check is attempted.
      setStatus("transport_connected");
      setStatus("validating");
      void (async () => {
        // CAFlash's FTDI path explicitly starts with device-level reset/purge
        // and asserts both modem-control lines. The serial package exposes
        // the portable equivalent; do it before sending the first probe.
        await transport.flush();
        await transport.setDTR(true);
        await transport.setRTS(true);
        return validateKdcCanVehicle(
          (timeoutMs) => transport.rawRead(timeoutMs),
          (bytes) => transport.write(bytes),
        );
      })()
        .then((validated) => {
          setValidation(validated);
          setStatus("vehicle_validated");
        })
        .catch((cause) => {
          // Keep the serial transport open so the app remains usable. A
          // failed self-check is reported, but it is not a connection gate.
          setStatus("validation_failed");
          setError(cause instanceof Error ? cause.message : "The adapter opened, but no validated BMW ECU response was received");
        });
      return true;
    } catch (cause) {
      connectedRef.current = false;
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Unable to open the USB serial adapter");
      return false;
    } finally {
      connectingRef.current = false;
    }
  }, [devices, transport]);

  const disconnect = useCallback(async () => {
    connectedRef.current = false;
    try { await transport.disconnect(); } finally { setValidation(null); setError(null); setStatus("idle"); }
  }, [transport]);

  return { devices, status, error, validation, refresh, connect, disconnect };
}
