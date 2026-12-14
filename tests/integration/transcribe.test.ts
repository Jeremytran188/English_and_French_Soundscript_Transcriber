import { beforeEach, describe, expect, it, vi } from "vitest";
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
    expect(args).toMatchObject({ model: "whisper-large-v3-turbo", response_format: "verbose_json", timestamp_granularities: ["segment"] });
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
