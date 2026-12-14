export type Language = "auto" | "en" | "fr";

export type Segment = { start: number; end: number; text: string };

export type TranscriptSegment = Segment & { id: string; review?: boolean };

export type ChunkWindow = {
  id: string;
  coreStart: number;
  coreEnd: number;
  startOffset: number;
  endOffset: number;
};

export type ChunkResult = {
  chunkId: string;
  language: string | null;
  text: string;
  segments: Segment[];
};

export type Chunk = ChunkWindow & {
  status: "pending" | "processing" | "done" | "failed";
  attempts: number;
  result?: ChunkResult;
  error?: string;
};

export type JobStatus = "idle" | "preparing" | "running" | "paused" | "rate_limited"
  | "completed" | "partial" | "failed" | "cancelled";

export type MissingRange = { start: number; end: number };
