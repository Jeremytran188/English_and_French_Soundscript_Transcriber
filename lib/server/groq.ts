import Groq from "groq-sdk";
import { MODEL, MODEL_NAME, normalizeProviderResult } from "@/lib/transcription/validation";
import { parseRetryAfter } from "@/lib/transcription/retry";
import type { Language } from "@/types/transcription";

export function apiError(code: string, message: string, status: number, retryAfterSeconds?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfterSeconds !== undefined) headers.set("Retry-After", String(retryAfterSeconds));
  return Response.json({ error: { code, message, retryAfterSeconds } }, { status, headers });
}

export async function transcribeWithGroq(
  file: File,
  fields: { chunkId: string; language: Language; prompt?: string },
  apiKey: string,
  signal: AbortSignal,
) {
  try {
    const groq = new Groq({
      apiKey, baseURL: "https://api.groq.com", timeout: 45_000, maxRetries: 0, logLevel: "off",
      fetchOptions: { redirect: "error" },
    });
    const result = await groq.audio.transcriptions.create({
      file,
      model: MODEL,
      temperature: 0,
      response_format: "verbose_json",
      timestamp_granularities: ["segment"],
      ...(fields.language === "auto" ? {} : { language: fields.language }),
      ...(fields.prompt ? { prompt: fields.prompt } : {}),
    }, { signal });
    const normalized = normalizeProviderResult(result, fields.chunkId, fields.language);
    if (!normalized) return apiError("INVALID_PROVIDER_RESPONSE", "Groq returned an unreadable transcript.", 502);
    const body = JSON.stringify(normalized);
    if (new TextEncoder().encode(body).length > 4_000_000) {
      return apiError("INVALID_PROVIDER_RESPONSE", "Groq returned a transcript that was too large.", 502);
    }
    return new Response(body, { headers: { "Cache-Control": "no-store", "Content-Type": "application/json" } });
  } catch (error) {
    if (error instanceof Groq.APIConnectionTimeoutError) {
      return apiError("TIMEOUT", "Groq took too long to respond.", 408);
    }
    if (error instanceof Groq.APIError) {
      switch (error.status) {
        case 400:
        case 422:
          return apiError("AUDIO_REJECTED", "Groq could not read this audio. Try a fresh MP3 export.", 400);
        case 401:
          return apiError("INVALID_KEY", "Groq rejected the API key. Check or replace it, then retry.", 401);
        case 403:
          return apiError("KEY_FORBIDDEN", `This Groq key cannot use ${MODEL_NAME}. Check its permissions.`, 403);
        case 408:
        case 504:
          return apiError("TIMEOUT", "Groq took too long to respond.", 408);
        case 413:
          return apiError("FILE_TOO_LARGE", "Groq rejected the audio size. Try a smaller MP3.", 413);
        case 429:
          return apiError("RATE_LIMIT", "Groq reached a rate limit. Resume when your quota resets.", 429,
            parseRetryAfter(error.headers?.get("retry-after")));
        case 503:
          return apiError("UNAVAILABLE", "Groq is temporarily unavailable.", 503);
      }
    }
    return apiError("TRANSCRIPTION_FAILED", "Could not reach Groq or read its response.", 502);
  }
}
