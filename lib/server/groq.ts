import Groq from "groq-sdk";
import { normalizeProviderResult } from "@/lib/transcription/validation";
import { providers } from "@/lib/transcription/providers";
import { apiError, transcriptResponse } from "./transcription-response";
import { parseRetryAfter } from "@/lib/transcription/retry";
import type { Language } from "@/types/transcription";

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
      model: providers.groq.modelId,
      temperature: 0,
      response_format: "verbose_json",
      timestamp_granularities: ["segment"],
      ...(fields.language === "auto" ? {} : { language: fields.language }),
      ...(fields.prompt ? { prompt: fields.prompt } : {}),
    }, { signal });
    return transcriptResponse(normalizeProviderResult(result, fields.chunkId, fields.language), providers.groq.name);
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
          return apiError("KEY_FORBIDDEN", `This Groq key cannot use ${providers.groq.modelName}. Check its permissions.`, 403);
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
