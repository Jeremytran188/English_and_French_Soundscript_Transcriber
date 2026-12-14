import { MAX_CHUNK_BYTES } from "@/lib/transcription/validation";
import type { ChunkWindow } from "@/types/transcription";

export const TARGET_SECONDS = 300;
export const OVERLAP_SECONDS = 2;

function windowFor(id: string, coreStart: number, coreEnd: number, duration: number): ChunkWindow {
  return {
    id, coreStart, coreEnd,
    startOffset: Math.max(0, coreStart - OVERLAP_SECONDS),
    endOffset: Math.min(duration, coreEnd + OVERLAP_SECONDS),
  };
}

export function planChunks(duration: number): ChunkWindow[] {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Audio duration could not be read.");
  const windows: ChunkWindow[] = [];
  for (let start = 0; start < duration; start += TARGET_SECONDS) {
    const id = `part-${String(windows.length + 1).padStart(4, "0")}`;
    windows.push(windowFor(id, start, Math.min(duration, start + TARGET_SECONDS), duration));
  }
  return windows;
}

export function splitChunk(chunk: ChunkWindow, duration: number) {
  const middle = (chunk.coreStart + chunk.coreEnd) / 2;
  return [
    windowFor(`${chunk.id}-a`, chunk.coreStart, middle, duration),
    windowFor(`${chunk.id}-b`, middle, chunk.coreEnd, duration),
  ];
}

export function canSendOriginal(file: File, duration: number) {
  return file.size <= MAX_CHUNK_BYTES && duration <= TARGET_SECONDS;
}
