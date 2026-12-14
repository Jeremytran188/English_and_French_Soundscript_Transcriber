import type { JobStatus, MissingRange, TranscriptSegment } from "@/types/transcription";

export function timecode(seconds: number, separator = ".") {
  const milliseconds = Math.max(0, Math.round(seconds * 1_000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor(milliseconds / 60_000) % 60;
  const whole = Math.floor(milliseconds / 1_000) % 60;
  return [hours, minutes, whole].map((part) => String(part).padStart(2, "0")).join(":")
    + separator + String(milliseconds % 1_000).padStart(3, "0");
}

export function clockTime(seconds: number) {
  const clock = timecode(Math.floor(seconds)).split(".")[0];
  return clock.startsWith("00:") ? clock.slice(3) : clock;
}

export function plainText(segments: TranscriptSegment[], timestamps = false) {
  return segments.filter((segment) => segment.text.trim()).map((segment) =>
    timestamps ? `[${timecode(segment.start)}] ${segment.text.trim()}` : segment.text.trim(),
  ).join("\n");
}

function subtitleText(segments: TranscriptSegment[], vtt: boolean) {
  const cues: { start: number; end: number; text: string }[] = [];
  for (const segment of segments) {
    const text = segment.text.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join("\n");
    if (!text) continue;
    const previous = cues.at(-1);
    const start = Math.max(Math.round(segment.start * 1000), previous?.end ?? 0);
    const end = Math.round(segment.end * 1000);
    if (end > start) {
      cues.push({ start, end, text });
    } else if (previous) {
      previous.text += `\n${text}`;
    } else {
      cues.push({ start, end: start + 1, text });
    }
  }
  const separator = vtt ? "." : ",";
  const body = cues.map((cue, index) => {
    const caption = vtt ? cue.text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") : cue.text;
    return `${vtt ? "" : `${index + 1}\n`}${timecode(cue.start / 1000, separator)} --> ${timecode(cue.end / 1000, separator)}\n${caption}\n\n`;
  }).join("");
  return vtt ? `WEBVTT\n\n${body}` : body;
}

export type ExportFormat = "txt" | "srt" | "vtt" | "json";
export type ExportData = {
  sourceLanguage: string | null;
  durationSeconds: number;
  status: JobStatus;
  segments: TranscriptSegment[];
  missingRanges: MissingRange[];
};

export function serializeTranscript(format: ExportFormat, data: ExportData, timestamps = false) {
  if (format === "txt") return plainText(data.segments, timestamps);
  if (format === "srt" || format === "vtt") return subtitleText(data.segments, format === "vtt");
  return JSON.stringify({
    schemaVersion: 1,
    ...data,
    segments: data.segments.map(({ start, end, text, review }) => ({ start, end, text, ...(review ? { review } : {}) })),
  }, null, 2);
}

export function downloadName(source: string, format: ExportFormat) {
  const base = source.replace(/\.mp3$/i, "").normalize("NFC").replace(/[<>:"/\\|?*\p{Cc}]/gu, "_")
    .replace(/^[. ]+|[. ]+$/g, "");
  const truncated = Array.from(base).slice(0, 120).join("");
  return `${truncated || "transcript"}-transcript.${format}`;
}

export function downloadTranscript(format: ExportFormat, source: string, data: ExportData, timestamps: boolean) {
  const types = { txt: "text/plain", srt: "application/x-subrip", vtt: "text/vtt", json: "application/json" };
  const blob = new Blob([serializeTranscript(format, data, timestamps)], { type: `${types[format]};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName(source, format);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
