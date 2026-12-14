import { z } from "zod";
import { providers } from "@/lib/transcription/providers";
import { parseRetryAfter } from "@/lib/transcription/retry";
import { chunkResultSchema } from "@/lib/transcription/validation";
import type { ChunkResult, Language, Segment } from "@/types/transcription";
import { apiError, transcriptResponse } from "./transcription-response";

const scribeResult = z.object({
  text: chunkResultSchema.shape.text,
  language_code: z.string().trim().max(40).nullish(),
  words: z.array(z.object({
    type: z.enum(["word", "spacing", "audio_event"]),
    text: z.string().max(8_000),
    start: z.number().nullish(),
    end: z.number().nullish(),
  })).max(12_000),
});
const scribeError = z.object({
  detail: z.object({ code: z.string().optional(), status: z.string().optional() }),
});

function normalizeScribe(raw: unknown, chunkId: string, language: Language): ChunkResult | null {
  const parsed = scribeResult.safeParse(raw);
  if (!parsed.success) return null;
  const { text, words, language_code } = parsed.data;
  const segments: Segment[] = [];
  let cue: Segment | undefined;
  let separator = "";

  for (const word of words) {
    if (word.type === "audio_event") continue;
    if (word.type === "spacing") {
      separator += word.text;
      continue;
    }
    if (!word.text.trim()) continue;
    if (word.start == null || word.end == null || word.start < 0 || word.end < word.start) return null;

    const end = Math.max(word.end, word.start + 0.001);
    // Split at sentence endings or pauses, with a length limit for subtitle editing.
    const needsBreak = cue && (word.start - cue.end >= 0.8 || word.start - cue.start >= 12
      || cue.text.length + word.text.length > 220 || /[.!?…][”’"'»)]*\s*$/u.test(cue.text));
    if (!cue || needsBreak) {
      if (cue) segments.push({ ...cue, text: cue.text.trim() });
      cue = { start: word.start, end, text: word.text };
    } else {
      cue.text += separator || (/[\p{L}\p{N}]$/u.test(cue.text) && /^[\p{L}\p{N}]/u.test(word.text) ? " " : "");
      cue.text += word.text;
      cue.end = Math.max(cue.end, end);
    }
    separator = "";
  }
  if (cue) segments.push({ ...cue, text: cue.text.trim() });
  if (text.trim() && !segments.length) return null;

  const detected = language_code?.toLowerCase() || null;
  let source = detected;
  if (detected === "eng") source = "en";
  if (detected === "fra" || detected === "fre") source = "fr";
  const result = chunkResultSchema.safeParse({
    chunkId, language: language === "auto" ? source : language, text: text.trim(), segments,
  });
  return result.success ? result.data : null;
}

async function mapError(response: Response) {
  if (response.status === 429) {
    return apiError("RATE_LIMIT", "ElevenLabs reached a rate limit. Resume after the limit resets.", 429,
      parseRetryAfter(response.headers.get("retry-after")));
  }
  const detail = scribeError.safeParse(await response.json().catch(() => null));
  const code = detail.success ? detail.data.detail.code ?? detail.data.detail.status : undefined;
  if (response.status === 402 || code === "quota_exceeded" || code === "insufficient_credits") {
    return apiError("QUOTA_EXCEEDED", "This ElevenLabs account has insufficient transcription credits.", 402);
  }
  switch (response.status) {
    case 400:
    case 422:
      return apiError("AUDIO_REJECTED", "ElevenLabs could not transcribe this audio. Try a fresh MP3 export.", 400);
    case 401:
      return apiError("INVALID_KEY", "ElevenLabs rejected the API key. Check or replace it, then retry.", 401);
    case 403:
      return apiError("KEY_FORBIDDEN", "This ElevenLabs key cannot use Scribe v3. Check its Speech to Text permissions.", 403);
    case 408:
    case 504:
      return apiError("TIMEOUT", "ElevenLabs took too long to respond.", 408);
    case 413:
      return apiError("FILE_TOO_LARGE", "ElevenLabs rejected the audio size. Try a smaller MP3.", 413);
    case 503:
      return apiError("UNAVAILABLE", "ElevenLabs is temporarily unavailable.", 503);
    default:
      return apiError("TRANSCRIPTION_FAILED", "ElevenLabs returned an unexpected error.", 502);
  }
}

export async function transcribeWithElevenLabs(
  file: File, fields: { chunkId: string; language: Language }, apiKey: string, signal: AbortSignal,
) {
  const form = new FormData();
  form.set("file", file);
  form.set("model_id", providers.elevenlabs.modelId);
  form.set("timestamps_granularity", "word");
  form.set("tag_audio_events", "false");
  form.set("no_verbatim", "false");
  if (fields.language !== "auto") form.set("language_code", fields.language);

  const timeout = AbortSignal.timeout(45_000);
  try {
    const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: { "xi-api-key": apiKey },
      body: form,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([signal, timeout]),
    });
    if (!response.ok) return await mapError(response);
    const result: unknown = await response.json();
    return transcriptResponse(normalizeScribe(result, fields.chunkId, fields.language), providers.elevenlabs.name);
  } catch {
    if (timeout.aborted) return apiError("TIMEOUT", "ElevenLabs took too long to respond.", 408);
    return apiError("TRANSCRIPTION_FAILED", "Could not reach ElevenLabs or read its response.", 502);
  }
}
