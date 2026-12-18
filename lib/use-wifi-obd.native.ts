import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TcpSocket from "react-native-tcp-socket";

import { encodeBmwFastTelegram, decodeBmwFastTelegram } from "@/lib/kdcan-telegram";
import { pollN54Obd } from "@/lib/bmw-live-telemetry";
import type { TelemetrySnapshot } from "@/lib/n54-data";
import type { UsbObdController, UsbStatus } from "@/lib/usb-obd.types";

const DEFAULT_HOST = "192.168.0.10";
const DEFAULT_PORT = 35000;
const TESTER = 0xf1;
const DME = 0x12;

type Socket = ReturnType<typeof TcpSocket.createConnection>;

function bytesToText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return String(value ?? "");
}

function parseElmBytes(text: string): number[] {
  return Array.from(text.matchAll(/\b[0-9A-Fa-f]{2}\b/g), (match) => Number.parseInt(match[0], 16));
}

export function useWifiObd(): UsbObdController {
  const [status, setStatus] = useState<UsbStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  const [liveTelemetry, setLiveTelemetry] = useState<Partial<TelemetrySnapshot> | null>(null);
  const [lastLiveSampleAt, setLastLiveSampleAt] = useState<number | null>(null);
  const [scanningDtcs, setScanningDtcs] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const connectedRef = useRef(false);
  const pollingRef = useRef(false);
  const bufferRef = useRef("");
  const waitersRef = useRef<Array<(value: string) => void>>([]);

  const addDiagnostic = useCallback((message: string) => {
    const time = new Date().toISOString().slice(11, 23);
    setDiagnostics((previous) => [...previous, `${time} WIFI ${message}`].slice(-200));
  }, []);

  const disconnect = useCallback(async () => {
    connectedRef.current = false;
    socketRef.current?.destroy();
    socketRef.current = null;
    bufferRef.current = "";
    waitersRef.current.splice(0).forEach((resolve) => resolve(""));
    setLiveTelemetry(null);
    setLastLiveSampleAt(null);
    setStatus("idle");
    addDiagnostic("TCP socket disconnected");
  }, [addDiagnostic]);

  const connect = useCallback(async (endpoint?: string) => {
    if (connectedRef.current) return true;
    const [host = DEFAULT_HOST, portText = String(DEFAULT_PORT)] = (endpoint || `${DEFAULT_HOST}:${DEFAULT_PORT}`).split(":");
    const port = Number(portText) || DEFAULT_PORT;
    setStatus("connecting");
    setError(null);
    addDiagnostic(`connecting to ${host}:${port}`);
    try {
      const socket = TcpSocket.createConnection({ host, port, interface: "wifi", connectTimeout: 5000 });
      socketRef.current = socket;
      socket.on("data", (data) => {
        bufferRef.current += bytesToText(data);
        const pending = waitersRef.current.splice(0);
        pending.forEach((resolve) => resolve(bufferRef.current));
      });
      socket.on("error", (cause) => {
        addDiagnostic(`socket error: ${cause instanceof Error ? cause.message : String(cause)}`);
        setError("Wi-Fi OBD socket error");
        setStatus("error");
      });
      socket.on("close", () => {
        connectedRef.current = false;
        setStatus("idle");
        addDiagnostic("socket closed");
      });
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Wi-Fi OBD connection timed out")), 6000);
        socket.on("connect", () => { clearTimeout(timeout); resolve(); });
        socket.on("error", (cause) => { clearTimeout(timeout); reject(cause); });
      });
      connectedRef.current = true;
      const command = async (value: string, timeoutMs = 1800) => {
        bufferRef.current = "";
        socket.write(`${value}\r`);
        addDiagnostic(`TX ${value}`);
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          const current = bufferRef.current;
          if (current.includes(">") || current.toUpperCase().includes("OK") || current.toUpperCase().includes("NO DATA")) return current;
          await new Promise<string>((resolve) => waitersRef.current.push(resolve));
        }
        return bufferRef.current;
      };
      for (const init of ["ATZ", "ATE0", "ATL0", "ATS0", "ATH0", "ATSP6"]) await command(init);
      const probe = await command("0100", 2500);
      const hex = parseElmBytes(probe);
      if (!(hex.includes(0x41) && hex.includes(0x00))) throw new Error("Wi-Fi dongle did not return a valid OBD-II 0100 response");
      addDiagnostic(`ELM327 initialized on ${host}:${port}; generic OBD-II is available`);
      setStatus("vehicle_validated");
      return true;
    } catch (cause) {
      connectedRef.current = false;
      socketRef.current?.destroy();
      socketRef.current = null;
      const message = cause instanceof Error ? cause.message : "Unable to connect to Wi-Fi OBD dongle";
      addDiagnostic(`connection failed: ${message}`);
      setError(message);
      setStatus("validation_failed");
      return false;
    }
  }, [addDiagnostic]);

  const readElm = useCallback(async (timeoutMs: number): Promise<Uint8Array<ArrayBufferLike>> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const text = bufferRef.current;
      const lines = text.split(/[>\r\n]/).map((line) => line.trim()).filter(Boolean);
      if (lines.length) {
        const bytes = parseElmBytes(lines[lines.length - 1]);
        if (bytes.length >= 2 && bytes[0] === 0x41) {
          bufferRef.current = "";
          const payload = Uint8Array.from(bytes);
          return encodeBmwFastTelegram(payload, TESTER, DME);
        }
        if (text.includes("NO DATA") || text.includes("ERROR")) bufferRef.current = "";
      }
      await new Promise<string>((resolve) => waitersRef.current.push(resolve));
    }
    return new Uint8Array(0);
  }, []);

  const writeElm = useCallback(async (frame: Uint8Array<ArrayBufferLike>): Promise<number> => {
    const socket = socketRef.current;
    if (!socket) return 0;
    const payload = decodeBmwFastTelegram(frame);
    const command = Array.from(payload, (value) => value.toString(16).padStart(2, "0")).join("");
    const bytes = new Uint8Array(frame);
    if (payload[0] !== 0x01) throw new Error("Wi-Fi ELM327 transport supports generic OBD-II requests only");
    bufferRef.current = "";
    socket.write(`${command}\r`);
    addDiagnostic(`TX OBD ${command}`);
    return bytes.length;
  }, [addDiagnostic]);

  useEffect(() => {
    if (status !== "vehicle_validated" || !connectedRef.current || pollingRef.current) return;
    let cancelled = false;
    pollingRef.current = true;
    const run = async () => {
      addDiagnostic("generic OBD-II Wi-Fi live polling started");
      while (!cancelled && connectedRef.current) {
        await pollN54Obd(readElm, writeElm, (sample) => {
          if (cancelled) return;
          setLiveTelemetry((previous) => ({ ...(previous ?? {}), ...sample }));
          setLastLiveSampleAt(Date.now());
        }, addDiagnostic);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    };
    void run().catch((cause) => addDiagnostic(`live polling stopped: ${cause instanceof Error ? cause.message : String(cause)}`)).finally(() => { pollingRef.current = false; });
    return () => { cancelled = true; pollingRef.current = false; };
  }, [addDiagnostic, readElm, status, writeElm]);

  const scanDtcs = useCallback(async () => {
    addDiagnostic("BMW module scan unavailable: standard ELM327 Wi-Fi adapters expose generic OBD-II, not BMW FAST module transport");
    return [];
  }, [addDiagnostic]);
  const clearDtcs = useCallback(async () => {
    addDiagnostic("BMW fault clear unavailable on standard ELM327 Wi-Fi adapters");
    return false;
  }, [addDiagnostic]);

  return useMemo(() => ({ devices: [], status, error, validation: null, diagnostics, liveTelemetry, lastLiveSampleAt, dtcScans: [], scanningDtcs, clearingDtcs: false, scanDtcs, clearDtcs, refresh: async () => undefined, connect, disconnect, clearDiagnostics: () => setDiagnostics([]) }), [addDiagnostic, clearDtcs, connect, diagnostics, disconnect, error, lastLiveSampleAt, liveTelemetry, scanDtcs, scanningDtcs, status]);
}
