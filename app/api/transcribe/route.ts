import { apiError, transcribeWithGroq } from "@/lib/server/groq";
import { formFields, hasAudioSignature, MAX_BODY_BYTES, MAX_CHUNK_BYTES, MAX_KEY_LENGTH } from "@/lib/transcription/validation";

export const runtime = "nodejs";
export const maxDuration = 60;

async function readForm(request: Request): Promise<FormData | Response> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(type) || !request.body) {
    return apiError("INVALID_FORM", "Send audio as multipart form data.", 400);
  }
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    return apiError("FILE_TOO_LARGE", "The upload exceeds the 4 MB audio limit.", 413);
  }

  const reader = request.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return apiError("FILE_TOO_LARGE", "The upload exceeds the 4 MB audio limit.", 413);
      }
      parts.push(new Uint8Array(value));
    }
    return await new Response(new Blob(parts), { headers: { "Content-Type": type } }).formData();
  } catch {
    return apiError("INVALID_FORM", "The upload could not be read.", 400);
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  // Next can give route handlers a URL with its internal hostname. The Host
  // header identifies the public origin for this HTTP request.
  const host = request.headers.get("host") ?? url.host;
  if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::[0-9]{1,5})?$/i.test(host)) {
    return apiError("ORIGIN_FORBIDDEN", "The request host is invalid.", 403);
  }
  let publicOrigin: string;
  try {
    publicOrigin = new URL(`${url.protocol}//${host}`).origin;
  } catch {
    return apiError("ORIGIN_FORBIDDEN", "The request host is invalid.", 403);
  }
  if (origin !== null && origin !== publicOrigin) {
    return apiError("ORIGIN_FORBIDDEN", "Open the transcription workspace to send audio.", 403);
  }

  const key = request.headers.get("x-groq-api-key")?.trim();
  if (!key || key.length > MAX_KEY_LENGTH || !/^[!-~]+$/.test(key)) {
    return apiError("KEY_REQUIRED", "Enter a valid Groq API key.", 400);
  }
  const form = await readForm(request);
  if (form instanceof Response) return form;

  const allowed = ["file", "language", "chunkId", "prompt"];
  if ([...form.keys()].some((name) => !allowed.includes(name) || form.getAll(name).length !== 1)) {
    return apiError("INVALID_INPUT", "The upload contains unexpected fields.", 400);
  }
  const file = form.get("file");
  const fields = formFields.safeParse({
    language: form.get("language"), chunkId: form.get("chunkId"), prompt: form.get("prompt") ?? undefined,
  });
  if (!fields.success || !(file instanceof File) || !file.size) {
    return apiError("INVALID_INPUT", "Provide a non-empty audio file, a language and a valid part ID.", 400);
  }
  if (file.size > MAX_CHUNK_BYTES) return apiError("FILE_TOO_LARGE", "Each audio part must be 4 MB or smaller.", 413);

  const suffix = file.name.toLowerCase().split(".").pop();
  if ((suffix !== "mp3" && suffix !== "flac") || !await hasAudioSignature(file, suffix)) {
    return apiError("INVALID_AUDIO", "Upload valid MP3 audio or a prepared FLAC part.", 400);
  }

  // The original filename stays in the browser.
  const upload = new File([file], `audio.${suffix}`, { type: suffix === "mp3" ? "audio/mpeg" : "audio/flac" });
  return transcribeWithGroq(upload, fields.data, key, request.signal);
}
