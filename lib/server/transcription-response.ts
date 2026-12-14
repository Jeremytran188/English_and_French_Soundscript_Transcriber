import type { ChunkResult } from "@/types/transcription";

export function apiError(code: string, message: string, status: number, retryAfterSeconds?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfterSeconds !== undefined) headers.set("Retry-After", String(retryAfterSeconds));
  return Response.json({ error: { code, message, retryAfterSeconds } }, { status, headers });
}

export function transcriptResponse(result: ChunkResult | null, provider: string) {
  if (!result) return apiError("INVALID_PROVIDER_RESPONSE", `${provider} returned an unreadable transcript.`, 502);
  const body = JSON.stringify(result);
  if (new TextEncoder().encode(body).length > 4_000_000) {
    return apiError("INVALID_PROVIDER_RESPONSE", `${provider} returned a transcript that was too large.`, 502);
  }
  return new Response(body, { headers: { "Cache-Control": "no-store", "Content-Type": "application/json" } });
}
