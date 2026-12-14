import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Groq from "groq-sdk";
import { POST } from "@/app/api/transcribe/route";
import { silentMp3 } from "../fixtures/synthetic-mp3";

const mocks = vi.hoisted(() => ({ create: vi.fn(), client: vi.fn() }));

vi.mock("groq-sdk", async (importOriginal) => {
  const { default: RealGroq } = await importOriginal<typeof import("groq-sdk")>();
  class MockGroq extends RealGroq {
    constructor(options: ConstructorParameters<typeof RealGroq>[0]) {
      super(options);
      mocks.client(options);
      this.audio.transcriptions.create = mocks.create;
    }
  }
  return { default: MockGroq };
});

const host = "http://localhost:3100";
const key = "gsk_unit_test";
const scribeKey = "sk_scribe_test";

function form() {
  const body = new FormData();
  body.set("file", new File([silentMp3(1)], "personal-recording.mp3"));
  body.set("language", "auto");
  body.set("chunkId", "part-0001");
  return body;
}

function request(body: BodyInit = form(), headers: HeadersInit = { origin: host, "x-groq-api-key": key }) {
  return new Request(`${host}/api/transcribe`, { method: "POST", body, headers });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.create.mockResolvedValue({
    text: "Bonjour !", language: "French", hidden: key,
    segments: [{ start: 0, end: 2, text: "Bonjour !", privatePayload: "discard me" }],
  });
});

afterEach(() => vi.restoreAllMocks());

describe("transcription route", () => {
  it("uses a request-scoped key and returns only normalized fields", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      chunkId: "part-0001", language: "fr", text: "Bonjour !", segments: [{ start: 0, end: 2, text: "Bonjour !" }],
    });
    expect(mocks.client).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: key, baseURL: "https://api.groq.com", maxRetries: 0, timeout: 45_000, logLevel: "off",
    }));
    const [args, options] = mocks.create.mock.calls[0];
    expect(args).toMatchObject({ model: "whisper-large-v3", response_format: "verbose_json", timestamp_granularities: ["segment"] });
    expect(args).not.toHaveProperty("language");
    expect(args.file.name).toBe("audio.mp3");
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("forwards a forced language and a bounded, trimmed optional prompt", async () => {
    const body = form();
    body.set("language", "fr");
    body.set("prompt", "  Vocabulaire français.  ");
    expect((await POST(request(body))).status).toBe(200);
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ language: "fr", prompt: "Vocabulaire français." });
  });

  it("rejects foreign origins, unexpected hosts, missing keys, malformed forms and mislabeled audio", async () => {
    expect((await POST(request(form(), { origin: "https://example.org", "x-groq-api-key": key }))).status).toBe(403);
    expect((await POST(request(form(), { host: "example.org", origin: host, "x-groq-api-key": key }))).status).toBe(403);
    expect((await POST(request(form(), { host: "example.org@localhost", "x-groq-api-key": key }))).status).toBe(403);
    expect((await POST(request(form(), {}))).status).toBe(400);
    expect((await POST(request("not multipart"))).status).toBe(400);
    expect((await POST(request("invalid", { "content-type": "multipart/form-data; boundary=x", "x-groq-api-key": key }))).status).toBe(400);
    const duplicate = form();
    duplicate.append("language", "fr");
    expect((await POST(request(duplicate))).status).toBe(400);
    const fake = form();
    fake.set("file", new File(["pretend audio"], "fake.mp3"));
    expect((await POST(request(fake))).status).toBe(400);
    const largePrompt = form();
    largePrompt.set("prompt", "a".repeat(601));
    expect((await POST(request(largePrompt))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("enforces the exact audio limit and caps the whole multipart body", async () => {
    const body = form();
    const bytes = new Uint8Array(4_000_000);
    bytes.set(silentMp3(1));
    body.set("file", new File([bytes], "limit.mp3"));
    expect((await POST(request(body))).status).toBe(200);
    body.set("file", new File([bytes, "x"], "oversize.mp3"));
    expect((await POST(request(body))).status).toBe(413);
    body.set("file", new File([new Uint8Array(4_300_000)], "oversize-body.mp3"));
    expect((await POST(request(body))).status).toBe(413);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it.each([[400, 400], [401, 401], [403, 403], [413, 413], [429, 429], [500, 502], [503, 503], [504, 408]])(
    "maps provider status %i to %i without exposing the raw error",
    async (provider, expected) => {
      mocks.create.mockRejectedValue(new Groq.APIError(provider, { message: key }, key, new Headers({ "retry-after": "42" })));
      const response = await POST(request());
      expect(response.status).toBe(expected);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const payload = await response.text();
      expect(payload).not.toContain(key);
      if (provider === 429) {
        expect(JSON.parse(payload).error.retryAfterSeconds).toBe(42);
        expect(response.headers.get("Retry-After")).toBe("42");
      }
    },
  );

  it("maps SDK timeouts and invalid provider output", async () => {
    mocks.create.mockRejectedValueOnce(new Groq.APIConnectionTimeoutError());
    expect((await POST(request())).status).toBe(408);
    mocks.create.mockResolvedValueOnce({ text: "Transcript without timestamps" });
    expect((await POST(request())).status).toBe(502);
  });
});

describe("Scribe v3 route", () => {
  function scribeRequest(headers: HeadersInit = { "x-elevenlabs-api-key": scribeKey }) {
    const body = form();
    body.set("provider", "elevenlabs");
    body.set("file", new File([silentMp3(36)], "recording.mp3"));
    return request(body, headers);
  }

  it("sends the selected model and key to ElevenLabs and retains speech in the middle of the recording", async () => {
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      text: "Bonjour. Euh, écoutez bien. À bientôt !",
      language_code: "fra",
      words: [
        { type: "word", text: "Bonjour.", start: 0.1, end: 1 },
        { type: "spacing", text: " ", start: null, end: null },
        { type: "word", text: "Euh,", start: 5, end: 5.4 },
        { type: "spacing", text: " " },
        { type: "word", text: "écoutez", start: 5.4, end: 5.9 },
        { type: "spacing", text: " " },
        { type: "word", text: "bien.", start: 5.9, end: 6.3 },
        { type: "word", text: "À bientôt !", start: 30, end: 31 },
      ],
    }));
    const response = await POST(scribeRequest({ "x-groq-api-key": key, "x-elevenlabs-api-key": scribeKey }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      chunkId: "part-0001", language: "fr", segments: [
        { start: 0.1, end: 1, text: "Bonjour." },
        { start: 5, end: 6.3, text: "Euh, écoutez bien." },
        { start: 30, end: 31, text: "À bientôt !" },
      ],
    });
    expect(mocks.create).not.toHaveBeenCalled();
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(init?.headers).toEqual({ "xi-api-key": scribeKey });
    expect(init?.redirect).toBe("error");
    const data = init?.body as FormData;
    expect(data.get("model_id")).toBe("scribe_v3");
    expect(data.get("no_verbatim")).toBe("false");
    expect(data.get("language_code")).toBeNull();
    expect((data.get("file") as File).name).toBe("audio.mp3");
  });

  it("rejects a Groq key on the ElevenLabs path and an ElevenLabs key on the Groq path", async () => {
    const upstream = vi.spyOn(globalThis, "fetch");
    expect((await POST(scribeRequest({ "x-groq-api-key": key }))).status).toBe(400);
    expect((await POST(request(form(), { "x-elevenlabs-api-key": scribeKey }))).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("distinguishes exhausted credits from a rejected key and sanitizes provider errors", async () => {
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({
      detail: { status: "quota_exceeded", message: scribeKey },
    }, { status: 401 })).mockResolvedValueOnce(Response.json({
      detail: { code: "rate_limit_exceeded", message: scribeKey },
    }, { status: 429, headers: { "Retry-After": "30" } }));
    const credits = await POST(scribeRequest());
    expect(credits.status).toBe(402);
    expect(await credits.json()).toEqual({
      error: { code: "QUOTA_EXCEEDED", message: "This ElevenLabs account has insufficient transcription credits." },
    });
    const limited = await POST(scribeRequest());
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("30");
    expect(await limited.text()).not.toContain(scribeKey);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});
