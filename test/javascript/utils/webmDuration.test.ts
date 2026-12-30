/**
 * MediaRecorder's WebM has no Duration (PCORE-904): it is written into the
 * Segment's Info from the recorded time, in the file's timecode scale, and
 * everything else is left as recorded.
 */
import { readFileSync } from "fs";
import { join } from "path";
import {
  patchWebmDurationHead,
  withWebmDuration,
} from "../../../app/javascript/react/lib/utils/webmDuration";

const bytes = (...values: number[]) => Uint8Array.from(values);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** An element with a 1-byte size, or an 8-byte one when `wide`. */
function element(id: number[], data: Uint8Array, wide = false): Uint8Array {
  const size = wide
    ? bytes(0x01, 0, 0, 0, ...[24, 16, 8, 0].map((s) => (data.length >> s) & 0xff))
    : bytes(0x80 | data.length);
  return concat(Uint8Array.from(id), size, data);
}

const uint = (value: number, length: number) =>
  Uint8Array.from({ length }, (_, i) => (value >> (8 * (length - 1 - i))) & 0xff);

const float = (value: number, length: 4 | 8) => {
  const out = new Uint8Array(length);
  const view = new DataView(out.buffer);
  if (length === 8) view.setFloat64(0, value);
  else view.setFloat32(0, value);
  return out;
};

const EBML_HEADER = element(
  [0x1a, 0x45, 0xdf, 0xa3],
  concat(element([0x42, 0x82], new TextEncoder().encode("webm")))
);
const SEGMENT_UNKNOWN = bytes(0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff);
const TIMECODE_SCALE = (scale: number) => element([0x2a, 0xd7, 0xb1], uint(scale, 3));
const MUXING_APP = element([0x4d, 0x80], new TextEncoder().encode("Chrome"));
const TRACKS = element([0x16, 0x54, 0xae, 0x6b], bytes(0xae, 0x83, 0xd7, 0x81, 0x01));
const info = (data: Uint8Array, wide = false) => element([0x15, 0x49, 0xa9, 0x66], data, wide);
const cluster = (length: number) =>
  element([0x1f, 0x43, 0xb6, 0x75], Uint8Array.from({ length }, (_, i) => i % 251), true);

interface Read {
  id: number;
  dataStart: number;
  size: number;
}

/** id and size of the element at pos (an independent, minimal reader). */
function readAt(data: Uint8Array, pos: number): Read {
  const vint = (at: number, keep: boolean) => {
    let length = 1;
    while (!(data[at] & (0x80 >> (length - 1)))) length++;
    let value = keep ? data[at] : data[at] & (0xff >> length);
    for (let i = 1; i < length; i++) value = value * 256 + data[at + i];
    return { value, length };
  };
  const id = vint(pos, true);
  const size = vint(pos + id.length, false);
  return { id: id.value, dataStart: pos + id.length + size.length, size: size.value };
}

/** The Info's Duration, in ticks, or undefined. Checks Info's size adds up. */
function infoDuration(file: Uint8Array): number | undefined {
  const header = readAt(file, 0);
  const segmentStart = header.dataStart + header.size;
  const segment = readAt(file, segmentStart);
  let pos = segment.dataStart;
  let el = readAt(file, pos);
  while (el.id !== 0x1549a966) {
    pos = el.dataStart + el.size;
    el = readAt(file, pos);
  }
  let child = el.dataStart;
  let duration: number | undefined;
  while (child < el.dataStart + el.size) {
    const c = readAt(file, child);
    if (c.id === 0x4489) {
      const view = new DataView(file.buffer, file.byteOffset + c.dataStart, c.size);
      duration = c.size === 8 ? view.getFloat64(0) : view.getFloat32(0);
    }
    child = c.dataStart + c.size;
  }
  expect(child).toBe(el.dataStart + el.size);
  // What follows the Info still parses: the Tracks
  expect(readAt(file, child).id).toBe(0x1654ae6b);
  return duration;
}

function indexOf(data: Uint8Array, needle: number[]): number {
  for (let i = 0; i + needle.length <= data.length; i++) {
    if (needle.every((byte, j) => data[i + j] === byte)) return i;
  }
  return -1;
}

function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe("withWebmDuration", () => {
  // Recorded by Chrome 159's MediaRecorder with a timeslice (1.2 s, 64×48
  // VP8): written as it records, as older Chrome and Android's WebView 113
  // write every clip, with a Segment of unknown size and no Duration
  it("adds the Duration to a recording from Chrome", async () => {
    const recorded = new Uint8Array(
      readFileSync(join(__dirname, "../fixtures/chrome-live-recording.webm"))
    );
    expect(infoDuration(recorded)).toBeUndefined();

    const patched = await withWebmDuration(
      new Blob([recorded], { type: "video/webm;codecs=vp8" }),
      1_203.5
    );

    const file = await blobBytes(patched);
    expect(file.length).toBe(recorded.length + 11);
    // TimecodeScale 1 ms: video.duration reads 1.2035
    expect(infoDuration(file)).toBe(1_203.5);
    const infoAt = indexOf(recorded, [0x15, 0x49, 0xa9, 0x66]);
    expect(file.subarray(0, infoAt)).toEqual(recorded.subarray(0, infoAt));
  });

  it("adds the Duration to a recording like Chrome's, keeping the rest", async () => {
    // A cluster bigger than the head that is rewritten
    const tail = concat(TRACKS, cluster(100_000));
    const recorded = concat(
      EBML_HEADER,
      SEGMENT_UNKNOWN,
      info(concat(TIMECODE_SCALE(1_000_000), MUXING_APP), true),
      tail
    );
    const blob = new Blob([recorded], { type: "video/webm;codecs=vp9,opus" });
    expect(infoDuration(recorded)).toBeUndefined();

    const patched = await withWebmDuration(blob, 5_012);

    expect(patched.type).toBe("video/webm;codecs=vp9,opus");
    expect(patched.size).toBe(blob.size + 11);
    const file = await blobBytes(patched);
    // Milliseconds at the default scale: video.duration reads 5.012
    expect(infoDuration(file)).toBe(5_012);
    expect(file.subarray(file.length - tail.length)).toEqual(tail);
    expect(file.subarray(0, EBML_HEADER.length + SEGMENT_UNKNOWN.length)).toEqual(
      recorded.subarray(0, EBML_HEADER.length + SEGMENT_UNKNOWN.length)
    );
  });

  it("writes it in the file's timecode scale", async () => {
    const recorded = concat(
      EBML_HEADER,
      SEGMENT_UNKNOWN,
      info(concat(TIMECODE_SCALE(100_000), MUXING_APP)),
      TRACKS
    );
    const file = await blobBytes(await withWebmDuration(new Blob([recorded]), 2_500));
    expect(infoDuration(file)).toBe(25_000);
  });

  it("fills in a zero Duration, float or double, and keeps one the recorder wrote", async () => {
    const withDuration = (value: number, length: 4 | 8) =>
      concat(
        EBML_HEADER,
        SEGMENT_UNKNOWN,
        info(concat(TIMECODE_SCALE(1_000_000), element([0x44, 0x89], float(value, length)))),
        TRACKS
      );
    for (const length of [4, 8] as const) {
      const recorded = withDuration(0, length);
      const patched = await withWebmDuration(new Blob([recorded]), 3_000);
      expect(patched.size).toBe(recorded.length);
      expect(infoDuration(await blobBytes(patched))).toBe(3_000);
    }

    const written = new Blob([withDuration(2_960, 8)]);
    expect(await withWebmDuration(written, 3_000)).toBe(written);
  });

  it("widens Info's size when it outgrows it, and grows a Segment of known size", async () => {
    // 122 bytes of Info: one byte of size holds up to 126
    const filler = element([0xec], new Uint8Array(113));
    const body = concat(info(concat(TIMECODE_SCALE(1_000_000), filler)), TRACKS);
    expect(body[4]).toBe(0x80 | 122);
    const segment = concat(bytes(0x18, 0x53, 0x80, 0x67, 0x01, 0, 0, 0, 0, 0, 0, body.length));
    const recorded = concat(EBML_HEADER, segment, body);

    const file = await blobBytes(await withWebmDuration(new Blob([recorded]), 1_000));

    expect(infoDuration(file)).toBe(1_000);
    const grownBy = file.length - recorded.length;
    expect(grownBy).toBe(11 + 7);
    const segmentRead = readAt(file, EBML_HEADER.length);
    expect(segmentRead.size).toBe(body.length + grownBy);
    expect(segmentRead.dataStart + segmentRead.size).toBe(file.length);
  });

  it("leaves alone a file with a SeekHead, an unknown layout or no recorded time", async () => {
    const seekHead = element([0x11, 0x4d, 0x9b, 0x74], bytes(0x4d, 0xbb, 0x80));
    const withSeekHead = new Blob([
      concat(EBML_HEADER, SEGMENT_UNKNOWN, seekHead, info(TIMECODE_SCALE(1_000_000)), TRACKS),
    ]);
    expect(await withWebmDuration(withSeekHead, 1_000)).toBe(withSeekHead);

    const mp4 = new Blob([bytes(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70)], { type: "video/mp4" });
    expect(await withWebmDuration(mp4, 1_000)).toBe(mp4);

    const truncated = concat(EBML_HEADER, SEGMENT_UNKNOWN, info(TIMECODE_SCALE(1_000_000)));
    expect(patchWebmDurationHead(truncated.subarray(0, truncated.length - 2), 1_000)).toBeNull();
    expect(patchWebmDurationHead(truncated, 0)).toBeNull();
    expect(await withWebmDuration(new Blob([]), 1_000)).toBeInstanceOf(Blob);
  });
});
