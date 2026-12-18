import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TcpSocket from "react-native-tcp-socket";

import { decodeBmwFastTelegram, encodeBmwFastTelegram } from "@/lib/kdcan-telegram";
import { pollN54Obd } from "@/lib/bmw-live-telemetry";
import {
  BMW_DTC_MODULES,
  parseBmwDtcResponse,
  type BmwDtcScanResult,
} from "@/lib/bmw-dtc";
import type { TelemetrySnapshot } from "@/lib/n54-data";
import type { UsbObdController, UsbStatus } from "@/lib/usb-obd.types";

const DEFAULT_HOST = "192.168.0.10";
const DEFAULT_PORT = 35000;
const TESTER = 0xf1;
const DME = 0x12;

type Socket = ReturnType<typeof TcpSocket.createConnection>;

type EcuReply = { payload: Uint8Array; raw: string };

function bytesToText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return String(value ?? "");
}

function parseHexTokens(text: string): number[] {
  return Array.from(text.matchAll(/\b[0-9A-Fa-f]{2}\b/g), (match) => Number.parseInt(match[0], 16));
}

function hex(bytes: Uint8Array | number[]): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function parseEndpoint(endpoint?: string): { host: string; port: number } {
  const value = endpoint?.trim() || `${DEFAULT_HOST}:${DEFAULT_PORT}`;
  const separator = value.lastIndexOf(":");
  if (separator <= 0) return { host: value, port: DEFAULT_PORT };
  const port = Number(value.slice(separator + 1));
  return { host: value.slice(0, separator), port: Number.isFinite(port) && port > 0 ? port : DEFAULT_PORT };
}

function normaliseElmLine(line: string): number[] {
  const cleaned = line.replace(/^\s*(?:\d+\s*:\s*)?/, "").trim();
  return parseHexTokens(cleaned);
}

/** Extract an ISO-TP payload from an ELM line with optional 11-bit CAN header. */
function parseBmwElmLine(line: string, target: number): Uint8Array | null {
  const compact = line.replace(/^\s*(?:\d+\s*:\s*)?/, "").replace(/[\s-]/g, "");
  let bytes: number[];
  // With ATH1 and ATS0 many ELM clones emit a three-hex-digit CAN header
  // directly followed by ISO-TP bytes, e.g. 629F10.... Preserve that
  // boundary before parsing the remaining byte pairs.
  if (/^[0-9A-Fa-f]{3}/.test(compact) && Number.parseInt(compact.slice(0, 3), 16) === 0x600 + target) {
    bytes = parseHexTokens(compact.slice(3));
  } else {
    bytes = normaliseElmLine(line);
  }
  if (!bytes.length) return null;
  if (bytes.length >= 3 && (((bytes[0] << 8) | bytes[1]) === 0x600 + target || (bytes[0] === 0x60 && bytes[1] === target))) bytes = bytes.slice(3);
  if (!bytes.length) return null;
  const pci = bytes[0] >> 4;
  if (pci === 0x0) {
    const length = bytes[0] & 0x0f;
    return bytes.length >= length + 1 ? Uint8Array.from(bytes.slice(1, length + 1)) : null;
  }
  if (pci === 0x1 && bytes.length >= 2) {
    const length = ((bytes[0] & 0x0f) << 8) | bytes[1];
    return Uint8Array.from(bytes.slice(2, Math.min(bytes.length, length + 2)));
  }
  if (pci === 0x2) return Uint8Array.from(bytes.slice(1));
  return Uint8Array.from(bytes);
}

function findBmwReplies(text: string, target: number): EcuReply[] {
  const replies: EcuReply[] = [];
  for (const line of text.split(/[\r\n>]+/).map((value) => value.trim()).filter(Boolean)) {
    const payload = parseBmwElmLine(line, target);
    if (payload?.length) replies.push({ payload, raw: line });
  }
  return replies;
}

export function useWifiObd(): UsbObdController {
  const [status, setStatus] = useState<UsbStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  const [liveTelemetry, setLiveTelemetry] = useState<Partial<TelemetrySnapshot> | null>(null);
  const [lastLiveSampleAt, setLastLiveSampleAt] = useState<number | null>(null);
  const [dtcScans, setDtcScans] = useState<BmwDtcScanResult[]>([]);
  const [scanningDtcs, setScanningDtcs] = useState(false);
  const [clearingDtcs, setClearingDtcs] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const connectedRef = useRef(false);
  const pollingRef = useRef(false);
  const bmwFastRef = useRef(false);
  const bufferRef = useRef("");
  const waitersRef = useRef<Array<(value: string) => void>>([]);

  const addDiagnostic = useCallback((message: string) => {
    const time = new Date().toISOString().slice(11, 23);
    setDiagnostics((previous) => [...previous, `${time} WIFI ${message}`].slice(-200));
  }, []);

  const waitForPrompt = useCallback(async (timeoutMs: number): Promise<string> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (bufferRef.current.includes(">") || /NO DATA|ERROR|STOPPED|OK/i.test(bufferRef.current)) return bufferRef.current;
      await new Promise<string>((resolve) => waitersRef.current.push(resolve));
    }
    return bufferRef.current;
  }, []);

  const elmCommand = useCallback(async (value: string, timeoutMs = 1800): Promise<string> => {
    const socket = socketRef.current;
    if (!socket) throw new Error("Wi-Fi OBD socket is not connected");
    bufferRef.current = "";
    socket.write(`${value}\r`);
    addDiagnostic(`TX ${value}`);
    const reply = await waitForPrompt(timeoutMs);
    addDiagnostic(`RX ${reply.replace(/[\r\n]+/g, " ").trim().slice(0, 220) || "<timeout>"}`);
    return reply;
  }, [addDiagnostic, waitForPrompt]);

  const configureBmwTarget = useCallback(async (target: number) => {
    const suffix = target.toString(16).padStart(2, "0").toUpperCase();
    await elmCommand("ATSH6F1");
    await elmCommand(`ATCEA${suffix}`);
    await elmCommand(`ATCRA6${suffix}`);
    await elmCommand("ATFCSH6F1");
    await elmCommand("ATFCSD300000");
    await elmCommand("ATFCSM1");
    addDiagnostic(`BMW FAST ELM addressing configured target=0x${suffix}, RX=0x6${suffix}`);
  }, [addDiagnostic, elmCommand]);

  const disconnect = useCallback(async () => {
    connectedRef.current = false;
    bmwFastRef.current = false;
    socketRef.current?.destroy();
    socketRef.current = null;
    bufferRef.current = "";
    waitersRef.current.splice(0).forEach((resolve) => resolve(""));
    setLiveTelemetry(null);
    setLastLiveSampleAt(null);
    setDtcScans([]);
    setStatus("idle");
    addDiagnostic("TCP socket disconnected");
  }, [addDiagnostic]);

  const connect = useCallback(async (endpoint?: string) => {
    if (connectedRef.current) return true;
    const { host, port } = parseEndpoint(endpoint);
    setStatus("connecting");
    setError(null);
    addDiagnostic(`connecting to ${host}:${port}`);
    try {
      const socket = TcpSocket.createConnection({ host, port, interface: "wifi", connectTimeout: 5000 });
      socketRef.current = socket;
      socket.on("data", (data) => {
        bufferRef.current += bytesToText(data);
        waitersRef.current.splice(0).forEach((resolve) => resolve(bufferRef.current));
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
      for (const init of ["ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATSP6", "ATAT1"]) await elmCommand(init);
      const probe = await elmCommand("0100", 2500);
      const genericBytes = parseHexTokens(probe);
      if (!(genericBytes.includes(0x41) && genericBytes.includes(0x00))) throw new Error("Wi-Fi dongle did not return a valid OBD-II 0100 response");
      addDiagnostic(`ELM327 initialized on ${host}:${port}; generic OBD-II is available`);
      try {
        await configureBmwTarget(DME);
        const identify = await elmCommand("1A80", 2500);
        const replies = findBmwReplies(identify, DME);
        const valid = replies.some(({ payload }) => payload[0] === 0x5a && payload[1] === 0x80);
        bmwFastRef.current = valid;
        addDiagnostic(valid ? "BMW FAST over ELM validated with DME identify response" : "BMW FAST probe returned no valid 5A 80 response; generic ELM mode remains available");
      } catch (cause) {
        bmwFastRef.current = false;
        addDiagnostic(`BMW FAST probe unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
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
  }, [addDiagnostic, configureBmwTarget, elmCommand]);

  const readElm = useCallback(async (timeoutMs: number): Promise<Uint8Array<ArrayBufferLike>> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const text = bufferRef.current;
      const line = text.split(/[>\r\n]/).map((value) => value.trim()).filter(Boolean).pop();
      if (line) {
        const bytes = parseHexTokens(line);
        if (bytes.length >= 2 && bytes[0] === 0x41) {
          bufferRef.current = "";
          return encodeBmwFastTelegram(Uint8Array.from(bytes), TESTER, DME);
        }
        if (/NO DATA|ERROR/i.test(text)) bufferRef.current = "";
      }
      await new Promise<string>((resolve) => waitersRef.current.push(resolve));
    }
    return new Uint8Array(0);
  }, []);

  const writeElm = useCallback(async (frame: Uint8Array<ArrayBufferLike>): Promise<number> => {
    const socket = socketRef.current;
    if (!socket) return 0;
    const payload = decodeBmwFastTelegram(frame);
    if (payload[0] !== 0x01) throw new Error("Wi-Fi generic telemetry requires an OBD-II service 01 request");
    bufferRef.current = "";
    const command = hex(payload);
    socket.write(`${command}\r`);
    addDiagnostic(`TX OBD ${command}`);
    return frame.length;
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

  const requestBmwPayload = useCallback(async (target: number, payload: Uint8Array, label: string): Promise<Uint8Array | null> => {
    await configureBmwTarget(target);
    const command = hex(payload);
    const reply = await elmCommand(command, 2500);
    const replies = findBmwReplies(reply, target);
    for (const candidate of replies) {
      if (candidate.payload[0] === 0x7f && candidate.payload[2] === 0x78) {
        addDiagnostic(`${label} target=0x${target.toString(16)} response pending (NRC 0x78)`);
        const followUp = await elmCommand("3E01", 1800);
        const followReplies = findBmwReplies(followUp, target);
        const finalReply = followReplies.find(({ payload: value }) => value[0] === 0x58 || value[0] === 0x59 || value[0] === 0x7f);
        if (finalReply) return finalReply.payload;
      }
      if ([0x58, 0x59, 0x7f, 0x5a].includes(candidate.payload[0])) return candidate.payload;
    }
    return null;
  }, [addDiagnostic, configureBmwTarget, elmCommand]);

  const scanDtcs = useCallback(async (): Promise<BmwDtcScanResult[]> => {
    if (scanningDtcs || status !== "vehicle_validated" || !connectedRef.current) {
      addDiagnostic("DTC scan refused: Wi-Fi ELM session is not available");
      return [];
    }
    if (!bmwFastRef.current) {
      addDiagnostic("BMW module scan unavailable: this ELM adapter did not validate BMW FAST; generic OBD-II remains available");
      return [];
    }
    setScanningDtcs(true);
    const results: BmwDtcScanResult[] = [];
    try {
      addDiagnostic(`BMW FAST Wi-Fi DTC scan started; probing ${BMW_DTC_MODULES.length} configured modules serially`);
      for (const module of BMW_DTC_MODULES) {
        const payload = await requestBmwPayload(module.target, Uint8Array.from([0x18, 0x02, 0xff, 0xff]), `DTC READ ${module.id}`);
        const result = payload ? parseBmwDtcResponse(payload, module) : { module: module.id, label: module.label, target: module.target, supported: false, dtcs: [], message: `${module.id} did not respond` };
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
      setScanningDtcs(false);
    }
  }, [addDiagnostic, requestBmwPayload, scanningDtcs, status]);

  const clearDtcs = useCallback(async (): Promise<boolean> => {
    if (clearingDtcs || scanningDtcs || status !== "vehicle_validated" || !connectedRef.current || !bmwFastRef.current) {
      addDiagnostic("DTC clear refused: verified BMW FAST Wi-Fi session is not available or another DTC operation is active");
      return false;
    }
    setClearingDtcs(true);
    let allSucceeded = true;
    try {
      for (const module of BMW_DTC_MODULES) {
        const payload = await requestBmwPayload(module.target, Uint8Array.from([0x14, 0xff, 0xff]), `DTC CLEAR ${module.id}`);
        if (payload?.[0] === 0x54 && payload[1] === 0xff && payload[2] === 0xff) addDiagnostic(`DTC CLEAR RESULT ${module.id} acknowledged (54 FF FF)`);
        else { allSucceeded = false; addDiagnostic(`DTC CLEAR RESULT ${module.id} was not acknowledged`); }
      }
      return allSucceeded;
    } catch (cause) {
      addDiagnostic(`DTC CLEAR ERROR ${cause instanceof Error ? cause.message : "BMW module DTC clear failed"}`);
      return false;
    } finally {
      setClearingDtcs(false);
    }
  }, [addDiagnostic, clearingDtcs, requestBmwPayload, scanningDtcs, status]);

  return useMemo(() => ({ devices: [], status, error, validation: null, diagnostics, liveTelemetry, lastLiveSampleAt, dtcScans, scanningDtcs, clearingDtcs, scanDtcs, clearDtcs, refresh: async () => undefined, connect, disconnect, clearDiagnostics: () => setDiagnostics([]) }), [clearDtcs, connect, diagnostics, disconnect, dtcScans, error, lastLiveSampleAt, liveTelemetry, scanDtcs, scanningDtcs, clearingDtcs, status]);
}
