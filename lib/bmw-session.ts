import type { TelemetrySnapshot } from "@/lib/n54-data";
import { BmwFastStreamDecoder, type BmwFastFrame } from "./bmw-fast-codec";

export type BmwProtocol = "d-can" | "bmw-fast" | "ds2" | "unknown";
export type EcuSessionState = "idle" | "negotiating" | "ready" | "unsupported" | "error";

export type BmwAdapterConfig = {
  serialBaudRate: 115200;
  canBitRate: 500000;
  protocol: Extract<BmwProtocol, "d-can" | "bmw-fast">;
  separationTimeMs: number;
  blockSize: number;
};

export const N54_DCAN_CONFIG: BmwAdapterConfig = {
  serialBaudRate: 115200,
  canBitRate: 500000,
  protocol: "d-can",
  separationTimeMs: 10,
  blockSize: 8,
};

export type BmwEcuIdentity = {
  address: number;
  name: string;
  vin?: string;
  software?: string;
};

export type BmwSessionSnapshot = {
  state: EcuSessionState;
  protocol: BmwProtocol;
  identity: BmwEcuIdentity | null;
  lastTelemetry: TelemetrySnapshot | null;
  error: string | null;
};

export interface BmwFrameTransport {
  write(frame: Uint8Array): Promise<void>;
  read(timeoutMs: number): Promise<Uint8Array>;
}

export type BmwJob = {
  name: string;
  ecuAddress: number;
  request: Uint8Array;
  decode: (payload: Uint8Array) => Partial<TelemetrySnapshot>;
};

export class BmwEcuSession {
  readonly config: BmwAdapterConfig;
  private readonly decoder = new BmwFastStreamDecoder();
  private snapshot: BmwSessionSnapshot = {
    state: "idle",
    protocol: "unknown",
    identity: null,
    lastTelemetry: null,
    error: null,
  };

  constructor(config: BmwAdapterConfig = N54_DCAN_CONFIG) {
    this.config = config;
  }

  getSnapshot(): BmwSessionSnapshot {
    return this.snapshot;
  }

  /**
   * The serial transport package exposes bytes, but not the adapter's BMW CAN
   * framing contract. This guard prevents a cable-open event from becoming a
   * false ECU session. A concrete FTDI K+DCAN framing adapter must be supplied
   * before negotiation can send vehicle traffic.
   */
  async negotiate(_transport: BmwFrameTransport): Promise<BmwSessionSnapshot> {
    this.snapshot = { ...this.snapshot, state: "unsupported", protocol: this.config.protocol, error: "K+DCAN adapter framing is not implemented yet; USB transport is open but no ECU bytes were sent." };
    return this.snapshot;
  }

  acceptFrame(frame: BmwFastFrame): BmwSessionSnapshot {
    const payload = frame.payload;
    if (payload.length >= 3 && payload[0] === 0x62) {
      this.snapshot = { ...this.snapshot, state: "ready", protocol: this.config.protocol, error: null };
    }
    return this.snapshot;
  }

  acceptSerialChunk(chunk: Uint8Array): BmwSessionSnapshot {
    for (const frame of this.decoder.push(chunk)) this.acceptFrame(frame);
    return this.snapshot;
  }

  setTelemetry(telemetry: TelemetrySnapshot): void {
    if (this.snapshot.state !== "ready") throw new Error("Cannot publish live telemetry before ECU session validation");
    this.snapshot = { ...this.snapshot, lastTelemetry: telemetry };
  }
}
