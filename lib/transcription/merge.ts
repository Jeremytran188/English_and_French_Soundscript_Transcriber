import type { Chunk, MissingRange, TranscriptSegment } from "@/types/transcription";

type Candidate = TranscriptSegment & { owned: boolean; edited: boolean; removed?: boolean };

function words(text: string) {
  return Array.from(text.matchAll(/[\p{L}\p{N}\p{M}]+/gu), (match) => ({
    value: match[0].normalize("NFKC").toLowerCase(),
    end: match.index + match[0].length,
  }));
}

function compareBoundary(left: Candidate, right: Candidate, start: number, end: number) {
  if (left.removed || right.removed) return;
  const span = (segment: Candidate) => Math.min(end, segment.end) - Math.max(start, segment.start);
  const intersection = Math.min(end, left.end, right.end) - Math.max(start, left.start, right.start);
  if (intersection <= 0) return;

  const leftWords = words(left.text);
  const rightWords = words(right.text);
  const same = leftWords.length > 0 && leftWords.length === rightWords.length
    && leftWords.every((word, index) => word.value === rightWords[index].value);
  if (same && intersection >= Math.min(span(left), span(right)) * (leftWords.length === 1 ? 0.8 : 0.5)
    && !(left.edited && right.edited)) {
    const keepRight = right.edited || (!left.edited && right.owned && !left.owned);
    const preferred = keepRight ? right : left;
    const duplicate = keepRight ? left : right;
    preferred.review = !preferred.owned;
    duplicate.removed = true;
    return;
  }

  if (!left.edited && !right.edited && intersection >= 0.35) {
    const maxMatch = Math.min(leftWords.length, rightWords.length);
    for (let count = maxMatch; count >= 2; count -= 1) {
      const suffix = leftWords.slice(-count);
      if (!suffix.every((word, index) => word.value === rightWords[index].value)) continue;
      if (count === rightWords.length && !right.owned) {
        right.removed = true;
        return;
      }
      if (count === leftWords.length && !left.owned) {
        left.removed = true;
        return;
      }
      if (count < rightWords.length) {
        right.text = right.text.slice(rightWords[count - 1].end).replace(/^[\s,.;:!?…–—-]+/u, "");
      }
      break;
    }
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
