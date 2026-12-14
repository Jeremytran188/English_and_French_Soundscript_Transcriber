import { z } from "zod";
import type { Segment } from "@/types/transcription";

export const MAX_CHUNK_BYTES = 4_000_000;
export const MAX_BODY_BYTES = 4_200_000;
export const MAX_SOURCE_BYTES = 100_000_000;
export const MAX_KEY_LENGTH = 512;

export const languageSchema = z.enum(["auto", "en", "fr"]);
export const transcriptionProviderSchema = z.enum(["groq", "elevenlabs"]);
export const formFields = z.object({
  language: languageSchema,
  provider: transcriptionProviderSchema.default("groq"),
  chunkId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  prompt: z.string().trim().max(600).optional(),
});

export const segmentSchema = z.object({
  start: z.number(),
  end: z.number(),
  text: z.string().max(8_000),
});

export const chunkResultSchema = z.object({
  chunkId: formFields.shape.chunkId,
  language: z.string().max(40).nullable(),
  text: z.string().max(100_000),
  segments: z.array(segmentSchema).max(2_000),
});

export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    retryAfterSeconds: z.number().int().nonnegative().optional(),
  }),
});

const providerSchema = chunkResultSchema.omit({ chunkId: true }).extend({
  language: z.string().trim().min(1).max(40).nullish(),
  segments: chunkResultSchema.shape.segments.nullish(),
});

export function normalizeProviderResult(raw: unknown, chunkId: string, language: "auto" | "en" | "fr") {
  const parsed = providerSchema.safeParse(raw);
  if (!parsed.success) return null;

  const { text, language: detected, segments } = parsed.data;
  const normalized: Segment[] = [];
  for (const segment of segments ?? []) {
    if (segment.end <= segment.start || segment.end <= 0 || !segment.text.trim()) continue;
    normalized.push({ start: Math.max(0, segment.start), end: segment.end, text: segment.text.trim() });
  }
  normalized.sort((a, b) => a.start - b.start || a.end - b.end);
  if (text.trim() && !normalized.length) return null;

  const label = detected?.toLowerCase() ?? null;
  const sourceLanguage = language === "auto"
    ? label === "english" ? "en" : label === "french" || label === "français" ? "fr" : label
    : language;
  return { chunkId, language: sourceLanguage, text: text.trim(), segments: normalized };
}

const mpeg1Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const mpeg2Bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

function mp3FrameLength(bytes: Uint8Array) {
  if (bytes.length < 4 || bytes[0] !== 0xff || (bytes[1] & 0xe0) !== 0xe0) return 0;
  const version = (bytes[1] >> 3) & 3;
  const layer = (bytes[1] >> 1) & 3;
  const bitrateIndex = bytes[2] >> 4;
  const sampleIndex = (bytes[2] >> 2) & 3;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) return 0;
  const sampleRate = [44_100, 48_000, 32_000][sampleIndex] / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const bitrate = (version === 3 ? mpeg1Bitrates : mpeg2Bitrates)[bitrateIndex];
  return Math.floor((version === 3 ? 144_000 : 72_000) * bitrate / sampleRate) + ((bytes[2] >> 1) & 1);
}

export async function hasAudioSignature(file: Blob, format: "mp3" | "flac") {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (format === "flac") {
    // FLAC must start with a 34-byte STREAMINFO metadata block.
    return file.size > 42 && head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61
      && head[3] === 0x43 && (head[4] & 0x7f) === 0 && head[5] === 0 && head[6] === 0 && head[7] === 34;
  }

  let offset = 0;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
    if (head.length < 10 || head[3] < 2 || head[3] > 4 || head.slice(6).some((byte) => byte >= 128)) return false;
    offset = 10 + head.slice(6).reduce((size, byte) => size * 128 + byte, 0);
    if (head[3] === 4 && (head[5] & 0x10)) offset += 10;
  }

  const frame = mp3FrameLength(offset === 0 ? head : new Uint8Array(await file.slice(offset, offset + 4).arrayBuffer()));
  const next = offset + frame;
  if (!frame || next > file.size) return false;
  if (next === file.size) return true;
  const tail = new Uint8Array(await file.slice(next, next + 4).arrayBuffer());
  if (file.size - next === 128 && tail[0] === 0x54 && tail[1] === 0x41 && tail[2] === 0x47) return true;
  return mp3FrameLength(tail) > 0;
}

export async function validateSource(file: File) {
  if (!/\.mp3$/i.test(file.name)) return "Choose an MP3 file.";
  if (!file.size) return "This file is empty. Choose another MP3.";
  if (file.size > MAX_SOURCE_BYTES) return "This file exceeds 100 MB. Split the MP3 into smaller files and try again.";
  if (!await hasAudioSignature(file, "mp3")) return "This file does not contain readable MP3 audio.";
  return null;
}
