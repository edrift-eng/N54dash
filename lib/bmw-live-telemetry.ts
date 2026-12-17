import { decodeBmwFastTelegram, encodeBmwFastTelegram } from "./kdcan-telegram";
import type { ParameterKey, TelemetrySnapshot } from "./n54-data";

export type LiveReader = (timeoutMs: number) => Promise<Uint8Array<ArrayBufferLike>>;
export type LiveWriter = (bytes: Uint8Array<ArrayBufferLike>) => Promise<number>;

const DME_TARGET = 0x12;
const TESTER = 0xf1;
const PID_BY_PARAMETER: Array<[ParameterKey, number]> = [
  ["rpm", 0x0c],
  ["speed", 0x0d],
  ["coolant", 0x05],
  ["iat", 0x0f],
  ["throttle", 0x11],
  ["stft", 0x06],
  ["ltft", 0x07],
  // Enhanced channels documented by the public OpenBimmer N54-capable PID map.
  ["afr", 0x24],
  ["afr", 0x34],
  ["boost", 0x70],
  ["boost", 0x87],
];

function appendBytes(a: Uint8Array<ArrayBufferLike>, b: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBufferLike> {
  const result = new Uint8Array(a.length + b.length);
  result.set(a);
  result.set(b, a.length);
  return result;
}

function findObdResponse(buffer: Uint8Array, pid: number): Uint8Array | null {
  for (let offset = 0; offset + 5 <= buffer.length; offset += 1) {
    const payloadLength = buffer[offset] & 0x3f;
    const frameLength = payloadLength + 4;
    if (payloadLength < 2 || offset + frameLength > buffer.length) continue;
    try {
      const payload = decodeBmwFastTelegram(buffer.slice(offset, offset + frameLength));
      if ((payload[0] === 0x41 && payload[1] === pid) || payload[0] === 0x7f) return payload;
    } catch {
      // Ignore echoes and incomplete/unrelated serial bytes.
    }
  }
  return null;
}

async function requestObdPid(reader: LiveReader, writer: LiveWriter, pid: number, timeoutMs = 800): Promise<Uint8Array<ArrayBufferLike>> {
  const request = encodeBmwFastTelegram(Uint8Array.from([0x01, pid]), TESTER, DME_TARGET);
  await writer(request);
  let buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const chunk = await reader(Math.min(150, Math.max(1, deadline - Date.now())));
    if (!chunk.length) continue;
    buffer = appendBytes(buffer, chunk);
    const payload = findObdResponse(buffer, pid);
    if (payload && payload[0] === 0x41) return payload as Uint8Array<ArrayBufferLike>;
    if (payload && payload[0] === 0x7f) throw new Error(`OBD PID ${pid.toString(16).padStart(2, "0")} rejected: ${payload[2]?.toString(16).padStart(2, "0") ?? "unknown"}`);
  }
  throw new Error(`OBD PID ${pid.toString(16).padStart(2, "0")} timed out`);
}

function decodePid(parameter: ParameterKey, payload: Uint8Array, pid: number): number | undefined {
  if (payload.length < 3) return undefined;
  const a = payload[2];
  const b = payload[3] ?? 0;
  switch (parameter) {
    case "rpm": return ((a << 8) | b) / 4;
    case "speed": return a;
    case "coolant": return a - 40;
    case "iat": return a - 40;
    case "throttle": return (a * 100) / 255;
    case "stft": return ((a - 128) * 100) / 128;
    case "ltft": return ((a - 128) * 100) / 128;
    case "afr": {
      if (payload.length < 4) return undefined;
      const lambda = ((payload[2] << 8) | payload[3]) / 32768;
      return lambda > 0 ? lambda * 14.7 : undefined;
    }
    case "boost": {
      // 0x70 and 0x87 report absolute pressure in kPa on the documented
      // BMW-capable OBD map. Convert to gauge psi using standard pressure.
      if (pid === 0x70) {
        if (payload.length < 7 || (payload[2] & 0x02) === 0) return undefined;
        const absoluteKpa = ((payload[5] << 8) | payload[6]) / 32;
        return (absoluteKpa - 101.3) * 0.1450377;
      }
      if (pid === 0x87) {
        if (payload.length < 5 || (payload[2] & 0x01) === 0) return undefined;
        const absoluteKpa = ((payload[3] << 8) | payload[4]) / 32;
        return (absoluteKpa - 101.3) * 0.1450377;
      }
      return undefined;
    }
    default: return undefined;
  }
}

/** Poll generic OBD-II measurements from the validated N54 DME. */
export async function pollN54Obd(
  reader: LiveReader,
  writer: LiveWriter,
  onSample: (sample: Partial<TelemetrySnapshot>) => void,
  onDiagnostic?: (message: string) => void,
): Promise<void> {
  const sample: Partial<TelemetrySnapshot> = {};
  for (const [parameter, pid] of PID_BY_PARAMETER) {
    try {
      const payload = await requestObdPid(reader, writer, pid);
      const value = decodePid(parameter, payload, pid);
      if (value !== undefined && Number.isFinite(value)) sample[parameter] = value;
    } catch (error) {
      onDiagnostic?.(`LIVE PID ${pid.toString(16).padStart(2, "0")} unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (Object.keys(sample).length) onSample(sample);
}
