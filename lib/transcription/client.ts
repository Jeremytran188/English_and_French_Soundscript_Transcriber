import { chunkResultSchema, errorSchema } from "@/lib/transcription/validation";
import { providers, type TranscriptionProvider } from "@/lib/transcription/providers";
import type { Language } from "@/types/transcription";

export class TranscriptionError extends Error {
  constructor(message: string, public status: number, public retryAfterSeconds?: number) {
    super(message);
  }
}

export async function requestTranscription(
  file: File, language: Language, chunkId: string, provider: TranscriptionProvider, key: string, signal: AbortSignal,
) {
  const form = new FormData();
  const suffix = /\.flac$/i.test(file.name) ? "flac" : "mp3";
  form.set("file", file, `audio.${suffix}`);
  form.set("language", language);
  form.set("chunkId", chunkId);
  form.set("provider", provider);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch("/api/transcribe", {
      method: "POST", body: form, headers: { [providers[provider].keyHeader]: key },
      cache: "no-store", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(55_000)]),
    });
    try {
      data = await response.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new TranscriptionError(`The request timed out. ${providers[provider].name} may have already counted it.`, 408);
    }
    throw new TranscriptionError("Could not connect. Check your internet connection.", 0);
  }

  if (!response.ok) {
    const parsed = errorSchema.safeParse(data);
    if (parsed.success) {
      throw new TranscriptionError(parsed.data.error.message, response.status, parsed.data.error.retryAfterSeconds);
    }
    const message = response.status === 413 ? "The upload exceeds the server limit."
      : response.status === 429 ? "The transcription service reached a rate limit."
      : "The transcription service returned an error.";
    throw new TranscriptionError(message, response.status);
  }
  const parsed = chunkResultSchema.safeParse(data);
  if (!parsed.success || parsed.data.chunkId !== chunkId) {
    throw new TranscriptionError("The transcription response was incomplete.", 502);
  }
  return parsed.data;
}
