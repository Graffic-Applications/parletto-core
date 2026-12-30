// MediaRecorder's WebM has no Duration (PCORE-904): older Chrome (Android's
// WebView 113, in PCORE-900) writes the file as it records, before the
// length is known, so a player reads the duration as Infinity until it
// has played the clip through: no total time and no seeking. The length is
// known once recording stops, so it is written into the Segment's Info
// here, before the clip is sent. Newer Chrome finishes the file itself
// (a Duration, a SeekHead and Cues), and that is kept as it is.
//
// Only the start of the file is read and rewritten; the clusters after it
// are passed through as they are. Anything unexpected leaves the clip as
// recorded.

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const SEEK_HEAD = 0x114d9b74;
const INFO = 0x1549a966;
const CLUSTER = 0x1f43b675;
const TIMECODE_SCALE = 0x2ad7b1;
const DURATION = 0x4489;

/** Info comes right after the EBML header, well within this. */
const HEAD_BYTES = 64 * 1024;

interface Vint {
  value: number;
  length: number;
  /** All ones: the size wasn't known when the element was written. */
  unknown: boolean;
}

function readVint(bytes: Uint8Array, pos: number, keepMarker: boolean): Vint | null {
  if (pos >= bytes.length) return null;
  const first = bytes[pos];
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 8 || pos + length > bytes.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[pos + i];
    if (bytes[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

interface Element {
  id: number;
  /** Where the element starts, where its size starts and its data. */
  start: number;
  sizeStart: number;
  sizeLength: number;
  dataStart: number;
  size: number;
  unknownSize: boolean;
}

function readElement(bytes: Uint8Array, pos: number): Element | null {
  const id = readVint(bytes, pos, true);
  if (!id) return null;
  const size = readVint(bytes, pos + id.length, false);
  if (!size) return null;
  return {
    id: id.value,
    start: pos,
    sizeStart: pos + id.length,
    sizeLength: size.length,
    dataStart: pos + id.length + size.length,
    size: size.value,
    unknownSize: size.unknown,
  };
}

/** A size as a vint of the given length, or null when it doesn't fit. */
function encodeSize(value: number, length: number): Uint8Array | null {
  // All ones means "unknown", so the largest size is one less
  if (value >= 2 ** (7 * length) - 1) return null;
  const bytes = new Uint8Array(length);
  let rest = value;
  for (let i = length - 1; i >= 0; i--) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  bytes[0] |= 0x80 >> (length - 1);
  return bytes;
}

function readUint(bytes: Uint8Array, start: number, size: number): number {
  let value = 0;
  for (let i = 0; i < size; i++) value = value * 256 + bytes[start + i];
  return value;
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * The start of a WebM file with its Segment Info's Duration set to
 * durationMs (added, or replaced), or null when it can't be done safely.
 * Returns the bytes that replace `head`.
 */
export function patchWebmDurationHead(
  head: Uint8Array,
  durationMs: number
): Uint8Array<ArrayBuffer> | null {
  if (!(durationMs > 0) || !Number.isFinite(durationMs)) return null;

  const header = readElement(head, 0);
  if (!header || header.id !== EBML || header.unknownSize) return null;
  const segment = readElement(head, header.dataStart + header.size);
  if (!segment || segment.id !== SEGMENT) return null;

  // The Info, before any cluster. A SeekHead holds offsets that growing
  // the Info would move, so a file with one is left alone.
  let info: Element | null = null;
  let pos = segment.dataStart;
  while (!info) {
    const element = readElement(head, pos);
    if (!element || element.unknownSize) return null;
    if (element.id === SEEK_HEAD || element.id === CLUSTER) return null;
    if (element.id === INFO) info = element;
    pos = element.dataStart + element.size;
  }
  const infoEnd = info.dataStart + info.size;
  if (infoEnd > head.length) return null;

  let timecodeScale = 1_000_000;
  let duration: Element | null = null;
  pos = info.dataStart;
  while (pos < infoEnd) {
    const element = readElement(head, pos);
    if (!element || element.unknownSize) return null;
    const end = element.dataStart + element.size;
    if (end > infoEnd) return null;
    if (element.id === TIMECODE_SCALE && element.size > 0 && element.size <= 6) {
      timecodeScale = readUint(head, element.dataStart, element.size) || timecodeScale;
    } else if (element.id === DURATION) {
      duration = element;
    }
    pos = end;
  }

  // In the Segment's timecode scale: ticks of timecodeScale nanoseconds
  const ticks = (durationMs * 1_000_000) / timecodeScale;
  let infoData: Uint8Array;
  if (duration && (duration.size === 4 || duration.size === 8)) {
    const read = new DataView(head.buffer, head.byteOffset + duration.dataStart, duration.size);
    const written = duration.size === 8 ? read.getFloat64(0) : read.getFloat32(0);
    // The recorder knows better than the clock: only a zero is filled in
    if (written > 0) return null;
    infoData = head.slice(info.dataStart, infoEnd);
    const view = new DataView(infoData.buffer, duration.dataStart - info.dataStart, duration.size);
    if (duration.size === 8) view.setFloat64(0, ticks);
    else view.setFloat32(0, ticks);
  } else {
    const before = duration ? head.subarray(info.dataStart, duration.start) : head.subarray(info.dataStart, infoEnd);
    const after = duration ? head.subarray(duration.dataStart + duration.size, infoEnd) : new Uint8Array(0);
    const element = new Uint8Array(11);
    element.set([0x44, 0x89, 0x88]);
    new DataView(element.buffer).setFloat64(3, ticks);
    infoData = concat([before, element, after]);
  }

  // Info's size, at its old length where it fits
  const infoSize =
    encodeSize(infoData.length, info.sizeLength) ??
    encodeSize(infoData.length, 8);
  if (!infoSize) return null;
  const grownBy = infoSize.length + infoData.length - (infoEnd - info.sizeStart);

  // A Segment written with a size (not Chrome's: its size is unknown) grows too
  const beforeInfo = head.slice(0, info.sizeStart);
  if (!segment.unknownSize && grownBy !== 0) {
    const segmentSize = encodeSize(segment.size + grownBy, segment.sizeLength);
    if (!segmentSize) return null;
    beforeInfo.set(segmentSize, segment.sizeStart);
  }

  return concat([beforeInfo, infoSize, infoData, head.subarray(infoEnd)]);
}

function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * The WebM recording with its Duration set to durationMs, so players show
 * the length and can seek before playing it. Any other recording, or a
 * WebM it can't patch, is returned as it is.
 */
export async function withWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  try {
    const headBlob = blob.slice(0, HEAD_BYTES);
    const head = new Uint8Array(await readBytes(headBlob));
    const patched = patchWebmDurationHead(head, durationMs);
    if (!patched) return blob;
    return new Blob([patched, blob.slice(head.length)], { type: blob.type });
  } catch {
    return blob;
  }
}
