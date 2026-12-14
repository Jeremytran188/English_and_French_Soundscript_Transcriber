import type { Chunk, MissingRange, TranscriptSegment } from "@/types/transcription";

type Candidate = TranscriptSegment & { owned: boolean; edited: boolean; removed?: boolean };

function normalizedText(text: string) {
  return text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu)?.join(" ");
}

function compareBoundary(left: Candidate, right: Candidate, start: number, end: number) {
  if (left.removed || right.removed) return;
  const sharedStart = Math.max(left.start, right.start);
  const sharedEnd = Math.min(left.end, right.end);
  if (Math.min(end, sharedEnd) <= Math.max(start, sharedStart)) return;

  const text = normalizedText(left.text);
  const longest = Math.max(left.end - left.start, right.end - right.start);
  if (text && text === normalizedText(right.text) && sharedEnd - sharedStart >= longest * 0.8
    && !(left.edited && right.edited)) {
    const keepRight = right.edited || (!left.edited && right.owned && !left.owned);
    const preferred = keepRight ? right : left;
    const duplicate = keepRight ? left : right;
    preferred.review = !preferred.owned;
    duplicate.removed = true;
    return;
  }

  left.review = true;
  right.review = true;
}

export function mergeTranscript(chunks: Chunk[], duration: number, edits: Record<string, string> = {}): TranscriptSegment[] {
  const ordered = [...chunks].sort((a, b) => a.coreStart - b.coreStart);
  const groups = ordered.map((chunk, index) => {
    const lower = ordered[index - 1]?.status === "done" ? chunk.startOffset : chunk.coreStart;
    const upper = ordered[index + 1]?.status === "done" ? chunk.endOffset : chunk.coreEnd;
    const candidates: Candidate[] = [];
    for (const [segmentIndex, segment] of (chunk.result?.segments ?? []).entries()) {
      if (!Number.isFinite(segment.start) || !Number.isFinite(segment.end) || segment.end <= segment.start) continue;
      const globalStart = chunk.startOffset + segment.start;
      const globalEnd = chunk.startOffset + segment.end;
      const midpoint = (globalStart + globalEnd) / 2;
      const owned = midpoint >= chunk.coreStart && midpoint < chunk.coreEnd;
      const start = Math.max(0, lower, globalStart);
      const end = Math.min(duration, upper, globalEnd);
      if (end <= start) continue;
      const id = `${chunk.id}-segment-${segmentIndex}`;
      const edited = Object.hasOwn(edits, id);
      candidates.push({ id, start, end, text: edited ? edits[id] : segment.text, edited, owned, review: !owned });
    }
    return candidates;
  });

  for (let index = 1; index < ordered.length; index += 1) {
    const start = Math.max(ordered[index - 1].startOffset, ordered[index].startOffset);
    const end = Math.min(ordered[index - 1].endOffset, ordered[index].endOffset);
    if (start >= end) continue;
    const left = groups[index - 1].filter((item) => item.end > start && item.start < end);
    const right = groups[index].filter((item) => item.end > start && item.start < end);
    for (const before of left) {
      for (const after of right) compareBoundary(before, after, start, end);
    }
  }

  return groups.flat().filter((item) => !item.removed)
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map(({ id, start, end, text, review }) => ({ id, start, end, text, ...(review ? { review } : {}) }));
}

export function missingRanges(chunks: Chunk[]) {
  const ranges: MissingRange[] = [];
  for (const chunk of chunks) {
    if (chunk.status === "done") continue;
    const last = ranges.at(-1);
    if (last?.end === chunk.coreStart) last.end = chunk.coreEnd;
    else ranges.push({ start: chunk.coreStart, end: chunk.coreEnd });
  }
  return ranges;
}
