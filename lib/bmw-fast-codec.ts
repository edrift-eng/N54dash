export class BmwFastFrameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BmwFastFrameError";
  }
}

export type BmwFastFrame = {
  raw: Uint8Array;
  payload: Uint8Array;
  payloadOffset: number;
  payloadLength: number;
};

export function telegramLengthWithoutChecksum(bytes: Uint8Array): number | null {
  if (bytes.length < 4) return null;
  const shortLength = bytes[0] & 0x3f;
  if (shortLength !== 0) return shortLength + 3;
  if (bytes[3] !== 0) return bytes[3] + 4;
  if (bytes.length < 6) return null;
  return ((bytes[4] << 8) | bytes[5]) + 6;
}

export function payloadBounds(bytes: Uint8Array): { offset: number; length: number } | null {
  if (bytes.length < 4) return null;
  const shortLength = bytes[0] & 0x3f;
  if (shortLength !== 0) return { offset: 3, length: shortLength };
  if (bytes[3] !== 0) return { offset: 4, length: bytes[3] };
  if (bytes.length < 6) return null;
  return { offset: 6, length: (bytes[4] << 8) | bytes[5] };
}

export function checksum(bytes: Uint8Array, length = bytes.length): number {
  let sum = 0;
  for (let index = 0; index < length; index += 1) sum = (sum + bytes[index]) & 0xff;
  return sum;
}

export function encodeBmwFastFrame(prefix: Uint8Array, payload: Uint8Array): Uint8Array {
  if (prefix.length !== 3) throw new BmwFastFrameError("BMW-FAST prefix must contain exactly three bytes");
  if (payload.length > 0x3f) throw new BmwFastFrameError("Long BMW-FAST payload encoding is not enabled in this build");
  const frame = new Uint8Array(prefix.length + payload.length + 1);
  frame.set(prefix, 0);
  frame[0] = (prefix[0] & 0xc0) | payload.length;
  frame.set(payload, 3);
  frame[frame.length - 1] = checksum(frame, frame.length - 1);
  return frame;
}

export function decodeBmwFastFrame(bytes: Uint8Array): BmwFastFrame {
  const length = telegramLengthWithoutChecksum(bytes);
  if (length === null) throw new BmwFastFrameError("BMW-FAST header is incomplete");
  if ((bytes[0] & 0xc0) !== 0x80) throw new BmwFastFrameError("BMW-FAST header marker is invalid");
  if (bytes.length < length + 1) throw new BmwFastFrameError("BMW-FAST telegram is incomplete");
  if (checksum(bytes, length) !== bytes[length]) throw new BmwFastFrameError("BMW-FAST checksum mismatch");
  const bounds = payloadBounds(bytes);
  if (!bounds || bounds.offset + bounds.length > length) throw new BmwFastFrameError("BMW-FAST payload bounds are invalid");
  return {
    raw: bytes.slice(0, length + 1),
    payload: bytes.slice(bounds.offset, bounds.offset + bounds.length),
    payloadOffset: bounds.offset,
    payloadLength: bounds.length,
  };
}

export class BmwFastStreamDecoder {
  private buffer = new Uint8Array(0);

  push(chunk: Uint8Array): BmwFastFrame[] {
    const merged = new Uint8Array(this.buffer.length + chunk.length);
    merged.set(this.buffer);
    merged.set(chunk, this.buffer.length);
    this.buffer = merged;
    const frames: BmwFastFrame[] = [];
    while (this.buffer.length >= 4) {
      const length = telegramLengthWithoutChecksum(this.buffer);
      if (length === null || this.buffer.length < length + 1) break;
      const candidate = this.buffer.slice(0, length + 1);
      const frame = decodeBmwFastFrame(candidate);
      frames.push(frame);
      this.buffer = this.buffer.slice(length + 1);
    }
    return frames;
  }

  pendingBytes(): number {
    return this.buffer.length;
  }
}
