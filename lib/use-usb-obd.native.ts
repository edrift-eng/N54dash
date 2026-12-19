import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SerialTransport, type USBDevice } from "react-native-serial-transport";

import { validateKdcCanVehicle, type KdcanVehicleValidation } from "@/lib/kdcan-vehicle";
import type { UsbDevice as AppUsbDevice, UsbObdController, UsbStatus } from "@/lib/usb-obd.types";
import { pollN54Obd } from "@/lib/bmw-live-telemetry";
import { mapBmwCustomSampleToTelemetry, pollBmwCustomDids } from "@/lib/bmw-custom-pids";
import type { TelemetrySnapshot } from "@/lib/n54-data";
import { BMW_DTC_MODULES, createBmwDtcClearRequest, createBmwDtcReadRequest, parseBmwFastDtcFrame, type BmwDtcScanResult } from "@/lib/bmw-dtc";
import { decodeBmwFastTelegram } from "@/lib/kdcan-telegram";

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

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join(" ");
}

export function useUsbObd(): UsbObdController {
  const transport = useMemo(() => new SerialTransport(), []);
  const [devices, setDevices] = useState<AppUsbDevice[]>([]);
  const [status, setStatus] = useState<UsbStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [validation, setValidation] = useState<KdcanVehicleValidation | null>(null);
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  const [liveTelemetry, setLiveTelemetry] = useState<Partial<TelemetrySnapshot> | null>(null);
  const [lastLiveSampleAt, setLastLiveSampleAt] = useState<number | null>(null);
  const [dtcScans, setDtcScans] = useState<BmwDtcScanResult[]>([]);
  const [scanningDtcs, setScanningDtcs] = useState(false);
  const [clearingDtcs, setClearingDtcs] = useState(false);
  const connectedRef = useRef(false);
  const connectingRef = useRef(false);
  const pollingRef = useRef(false);
  const scanningRef = useRef(false);
  const clearingRef = useRef(false);
  const requestInFlightRef = useRef(false);

  const addDiagnostic = useCallback((message: string) => {
    const time = new Date().toISOString().slice(11, 23);
    setDiagnostics((previous) => [...previous, `${time} ${message}`].slice(-200));
  }, []);

  const refresh = useCallback(async () => {
    addDiagnostic("USB discovery started");
    setStatus("discovering");
    setError(null);
    try {
      const found = await transport.listDevices();
      setDevices(found.map(normalizeDevice));
      addDiagnostic(`USB discovery found ${found.length} device(s)${found.length ? `: ${found.map((device) => `${device.vendorId.toString(16).padStart(4, "0")}:${device.productId.toString(16).padStart(4, "0")}`).join(", ")}` : ""}`);
      setStatus("idle");
      if (found.length === 0) setError("No USB serial device found. Connect the K+DCAN cable with a USB-OTG adapter, then refresh.");
    } catch (cause) {
      addDiagnostic(`USB discovery error: ${cause instanceof Error ? cause.message : String(cause)}`);
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "USB discovery failed");
    }
  }, [addDiagnostic, transport]);

  const connect = useCallback(async (deviceName?: string) => {
    if (connectedRef.current || connectingRef.current) {
      addDiagnostic("Duplicate USB connect ignored; transport is already open or connecting");
      return true;
    }
    connectingRef.current = true;
    addDiagnostic(`USB connect requested${deviceName ? ` for ${deviceName}` : ""}`);
    setStatus("connecting");
    setError(null);
    setValidation(null);
    try {
      const target = deviceName ?? devices[0]?.deviceName;
      if (!target) throw new Error("No USB adapter selected");
      const result = await transport.connect(target, 115200);
      if (!result || !result.toLowerCase().includes("connected")) throw new Error(result || "USB adapter did not open");
      connectedRef.current = true;
      addDiagnostic(`USB serial open succeeded at 115200 8N1: ${result}`);

      setStatus("transport_connected");
      setStatus("validating");
      void (async () => {
        await transport.flush();
        addDiagnostic("Serial queue flushed; deasserting DTR/RTS for D-CAN");
        await transport.setDTR(false);
        await transport.setRTS(false);
        const read = async (timeoutMs: number) => {
          const bytes = await transport.rawRead(timeoutMs);
          if (bytes.length) addDiagnostic(`READ ${bytes.length} byte(s): ${hex(bytes)}`);
          return bytes;
        };
        const write = async (bytes: Uint8Array<ArrayBufferLike>) => {
          addDiagnostic(`WRITE ${bytes.length} byte(s): ${hex(bytes)}`);
          const written = await transport.write(bytes);
          addDiagnostic(`WRITE complete: ${written} byte(s)`);
          return written;
        };
        return validateKdcCanVehicle(read, write);
      })()
        .then((validated) => {
          addDiagnostic(`ECU validated; VIN ${validated.vin}; adapter handshake ${validated.adapterHandshake}`);
          setValidation(validated);
          setLiveTelemetry(null);
          setLastLiveSampleAt(null);
          setStatus("vehicle_validated");
        })
        .catch((cause) => {
          addDiagnostic(`Validation error: ${cause instanceof Error ? cause.message : String(cause)}`);
          setStatus("validation_failed");
          setError(cause instanceof Error ? cause.message : "The adapter opened, but no validated BMW ECU response was received");
        });
      return true;
    } catch (cause) {
      connectedRef.current = false;
      addDiagnostic(`USB connect error: ${cause instanceof Error ? cause.message : String(cause)}`);
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Unable to open the USB serial adapter");
      return false;
    } finally {
      connectingRef.current = false;
    }
  }, [addDiagnostic, devices, transport]);

  useEffect(() => {
    if (status !== "vehicle_validated" || !connectedRef.current || pollingRef.current) return;
    let cancelled = false;
    pollingRef.current = true;
    const read = async (timeoutMs: number) => {
      const bytes = await transport.rawRead(timeoutMs);
      if (bytes.length) addDiagnostic(`LIVE READ ${bytes.length} byte(s): ${hex(bytes)}`);
      return bytes;
    };
    const write = async (bytes: Uint8Array<ArrayBufferLike>) => {
      addDiagnostic(`LIVE WRITE ${bytes.length} byte(s): ${hex(bytes)}`);
      const written = await transport.write(bytes);
      addDiagnostic(`LIVE WRITE complete: ${written} byte(s)`);
      return written;
    };
    const run = async () => {
      addDiagnostic("Live DME polling started; standard OBD-II PIDs only");
      let cycle = 0;
      while (!cancelled && connectedRef.current) {
        if (scanningRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          continue;
        }
        requestInFlightRef.current = true;
        try {
          await pollN54Obd(read, write, (sample) => {
            if (cancelled) return;
            setLiveTelemetry((previous) => ({ ...(previous ?? {}), ...sample }));
            setLastLiveSampleAt(Date.now());
            addDiagnostic(`LIVE SAMPLE ${Object.entries(sample).map(([key, value]) => `${key}=${Number(value).toFixed(1)}`).join(" ")}`);
          }, addDiagnostic);
          cycle += 1;
          if (cycle % 4 === 0 && !cancelled) {
            addDiagnostic("BMW DID probe cycle started; unsupported signals remain unavailable");
            await pollBmwCustomDids(read, write, (sample) => {
              if (cancelled) return;
              const mapped = mapBmwCustomSampleToTelemetry(sample);
              setLiveTelemetry((previous) => ({ ...(previous ?? {}), ...mapped }));
              setLastLiveSampleAt(Date.now());
              addDiagnostic(`BMW DID SAMPLE ${Object.entries(mapped).map(([key, value]) => `${key}=${Number(value).toFixed(2)}`).join(" ")}`);
            }, addDiagnostic);
          }
        } finally {
          requestInFlightRef.current = false;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    };
    void run().catch((cause) => addDiagnostic(`Live polling stopped: ${cause instanceof Error ? cause.message : String(cause)}`)).finally(() => { pollingRef.current = false; });
    return () => { cancelled = true; pollingRef.current = false; };
  }, [addDiagnostic, status, transport]);

  const disconnect = useCallback(async () => {
    connectedRef.current = false;
    addDiagnostic("USB disconnect requested");
    try {
      await transport.disconnect();
      addDiagnostic("USB transport disconnected");
    } catch (cause) {
      addDiagnostic(`USB disconnect error: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setValidation(null);
      setLiveTelemetry(null);
      setLastLiveSampleAt(null);
      setDtcScans([]);
      setScanningDtcs(false);
      setClearingDtcs(false);
      setError(null);
      setStatus("idle");
    }
  }, [addDiagnostic, transport]);

  const scanDtcs = useCallback(async (): Promise<BmwDtcScanResult[]> => {
    if (scanningDtcs || status !== "vehicle_validated" || !connectedRef.current) {
      addDiagnostic("DTC scan refused: validated DME session is not available");
      return [];
    }
    setScanningDtcs(true);
    scanningRef.current = true;
    addDiagnostic(`DTC scan started: KWP service 18 02 FF FF; probing ${BMW_DTC_MODULES.map((module) => `${module.id}=0x${module.target.toString(16)}`).join(" ")}`);
    const results: BmwDtcScanResult[] = [];
    try {
      while (requestInFlightRef.current) await new Promise((resolve) => setTimeout(resolve, 50));
      await transport.flush();
      addDiagnostic("DTC serial queue flushed after live polling request");
      await new Promise((resolve) => setTimeout(resolve, 100));
      for (const module of BMW_DTC_MODULES) {
        const request = createBmwDtcReadRequest(module.target);
        await transport.write(request);
        addDiagnostic(`DTC WRITE ${module.id} target=0x${module.target.toString(16)} ${request.length} byte(s): ${hex(request)}`);
        let buffer = new Uint8Array(0);
        const deadline = Date.now() + 1800;
        let parsed: BmwDtcScanResult | null = null;
        while (Date.now() < deadline && !parsed) {
          const chunk = await transport.rawRead(Math.min(250, deadline - Date.now()));
          if (!chunk.length) continue;
          addDiagnostic(`DTC READ ${module.id} ${chunk.length} byte(s): ${hex(chunk)}`);
          const next = new Uint8Array(buffer.length + chunk.length);
          next.set(buffer); next.set(chunk, buffer.length); buffer = next;
          for (let offset = 0; offset + 5 <= buffer.length; offset += 1) {
            const length = (buffer[offset] & 0x3f) + 4;
            if (offset + length > buffer.length) continue;
            const candidate = parseBmwFastDtcFrame(buffer.slice(offset, offset + length), module);
            // The adapter echoes each request as a complete BMW FAST frame.
            // Only 58/59 positive responses or 7F negative responses are ECU
            // results; keep searching past echoed 18 02 FF FF requests.
            const service = candidate?.responsePayload?.[0];
            const nrc = candidate?.responsePayload?.[2];
            if (service === 0x7f && nrc === 0x78) {
              addDiagnostic(`DTC RESULT ${module.id} response pending (NRC 0x78); waiting for final response`);
              continue;
            }
            if (candidate && (service === 0x58 || service === 0x59 || service === 0x7f)) {
              parsed = candidate;
              break;
            }
          }
        }
        const result = parsed ?? { module: module.id, label: module.label, target: module.target, supported: false, dtcs: [], message: `${module.id} did not respond` };
        results.push(result);
        addDiagnostic(`DTC RESULT ${result.message}`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      setDtcScans(results);
      return results;
    } catch (cause) {
      addDiagnostic(`DTC ERROR ${cause instanceof Error ? cause.message : "BMW module DTC scan failed"}`);
      setDtcScans(results);
      return results;
    } finally {
      scanningRef.current = false;
      setScanningDtcs(false);
    }
  }, [addDiagnostic, scanningDtcs, status, transport]);

  const clearDtcs = useCallback(async (): Promise<boolean> => {
    if (clearingRef.current || scanningRef.current || status !== "vehicle_validated" || !connectedRef.current) {
      addDiagnostic("DTC clear refused: validated BMW session is not available or another DTC operation is active");
      return false;
    }
    clearingRef.current = true;
    setClearingDtcs(true);
    scanningRef.current = true;
    let allSucceeded = true;
    addDiagnostic(`DTC clear started: KWP service 14 FF FF; clearing ${BMW_DTC_MODULES.length} configured modules`);
    try {
      while (requestInFlightRef.current) await new Promise((resolve) => setTimeout(resolve, 50));
      await transport.flush();
      addDiagnostic("DTC clear serial queue flushed after live polling request");
      for (const module of BMW_DTC_MODULES) {
        const request = createBmwDtcClearRequest(module.target);
        await transport.write(request);
        addDiagnostic(`DTC CLEAR WRITE ${module.id} target=0x${module.target.toString(16)} ${request.length} byte(s): ${hex(request)}`);
        let buffer = new Uint8Array(0);
        let acknowledged = false;
        const deadline = Date.now() + 1800;
        while (Date.now() < deadline && !acknowledged) {
          const chunk = await transport.rawRead(Math.min(250, deadline - Date.now()));
          if (!chunk.length) continue;
          addDiagnostic(`DTC CLEAR READ ${module.id} ${chunk.length} byte(s): ${hex(chunk)}`);
          const next = new Uint8Array(buffer.length + chunk.length);
          next.set(buffer); next.set(chunk, buffer.length); buffer = next;
          for (let offset = 0; offset + 5 <= buffer.length; offset += 1) {
            const length = (buffer[offset] & 0x3f) + 4;
            if (offset + length > buffer.length) continue;
            try {
              const payload = decodeBmwFastTelegram(buffer.slice(offset, offset + length));
              if (payload[0] === 0x54 && payload[1] === 0xff && payload[2] === 0xff) {
                acknowledged = true;
                break;
              }
              if (payload[0] === 0x7f && payload[2] !== 0x78) {
                addDiagnostic(`DTC CLEAR RESULT ${module.id} rejected (NRC 0x${payload[2].toString(16).padStart(2, "0").toUpperCase()})`);
                break;
              }
            } catch {
              // Ignore incomplete or echoed frames while searching this response buffer.
            }
          }
        }
        if (acknowledged) addDiagnostic(`DTC CLEAR RESULT ${module.id} acknowledged (54 FF FF)`);
        else {
          allSucceeded = false;
          addDiagnostic(`DTC CLEAR RESULT ${module.id} did not acknowledge the clear request`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return allSucceeded;
    } catch (cause) {
      addDiagnostic(`DTC CLEAR ERROR ${cause instanceof Error ? cause.message : "BMW module DTC clear failed"}`);
      return false;
    } finally {
      scanningRef.current = false;
      clearingRef.current = false;
      setClearingDtcs(false);
    }
  }, [addDiagnostic, status, transport]);

  return { devices, status, error, validation, diagnostics, liveTelemetry, lastLiveSampleAt, dtcScans, scanningDtcs, clearingDtcs, scanDtcs, clearDtcs, refresh, connect, disconnect, clearDiagnostics: () => setDiagnostics([]) };
}
