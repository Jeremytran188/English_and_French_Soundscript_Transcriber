import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { silentMp3 } from "../fixtures/synthetic-mp3";

const api = "**/api/transcribe";
const key = "gsk_playwright_fixture";

async function upload(page: Page, seconds: number, bitrate: 32 | 192 | 320 = 32) {
  await page.getByLabel("Groq API key", { exact: true }).fill(key);
  await page.getByLabel("Choose MP3 file").setInputFiles({
    name: "entretien.mp3", mimeType: "audio/mpeg", buffer: Buffer.from(silentMp3(seconds, bitrate)),
  });
  await expect(page.getByRole("button", { name: "Start transcription" })).toBeEnabled({ timeout: 15_000 });
}

async function mockTranscript(route: Route, text = "Bonjour à tous.") {
  const body = route.request().postData() ?? "";
  const chunkId = /name="chunkId"\r\n\r\n([\w-]+)/.exec(body)?.[1];
  await route.fulfill({ json: {
    chunkId, language: "fr", text,
    segments: text ? [{ start: 0.25, end: 1.5, text }] : [],
  } });
}

test("uploads, transcribes, edits, and downloads all four formats", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("'wasm-unsafe-eval'");
  let requests = 0;
  await page.route(api, async (route) => {
    requests += 1;
    expect(route.request().headers()["x-groq-api-key"]).toBe(key);
    expect(route.request().url()).not.toContain(key);
    expect(route.request().postData()).toContain('filename="audio.mp3"');
    expect(route.request().postData()).toContain('name="language"\r\n\r\nfr');
    await mockTranscript(route);
  });
  await upload(page, 2);
  await page.getByLabel("Source language").selectOption("fr");
  await page.getByRole("button", { name: "Start transcription" }).click();
  await expect(page.getByText("Complete", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Segment 1 text")).toHaveValue("Bonjour à tous.");
  await page.getByLabel("Segment 1 text").fill("L’été à Montréal.");
  await page.getByLabel("Include timestamps in copy and TXT").check();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied to clipboard." })).toBeVisible();
  for (const [format, expected] of [
    ["TXT", "[00:00:00.250] L’été à Montréal."],
    ["SRT", "00:00:00,250 --> 00:00:01,500"],
    ["VTT", "WEBVTT"],
    ["JSON", '"sourceLanguage": "fr"'],
  ]) {
    await page.locator("summary").filter({ hasText: "Download" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: `Download ${format}` }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`entretien-transcript.${format.toLowerCase()}`);
    const contents = await readFile(await download.path(), "utf8");
    expect(contents).toContain(expected);
    expect(contents).toContain("L’été à Montréal.");
  }
  expect(requests).toBe(1);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  await page.reload();
  await expect(page.getByLabel("Groq API key", { exact: true })).toHaveValue("");
});

test("waits on a rate limit and resumes a silent result", async ({ page }) => {
  await page.goto("/");
  let requests = 0;
  await page.route(api, async (route) => {
    requests += 1;
    if (requests === 1) {
      await route.fulfill({ status: 429, json: { error: { code: "RATE_LIMIT", message: "Groq is rate limited.", retryAfterSeconds: 2 } } });
    } else {
      await mockTranscript(route, "");
    }
  });
  await upload(page, 2);
  await page.getByRole("button", { name: "Start transcription" }).click();
  await expect(page.getByText("Rate limited", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Resume in/ })).toBeDisabled();
  expect(requests).toBe(1);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByText("No speech detected")).toBeVisible();
  expect(requests).toBe(2);
});

test("selects Scribe v3 and submits only the ElevenLabs credential", async ({ page }) => {
  await page.goto("/");
  await upload(page, 2);
  const model = page.getByLabel("Transcription model");
  await model.selectOption("elevenlabs");
  const scribeKey = "sk_playwright_fixture";
  const field = page.getByLabel("ElevenLabs API key", { exact: true });
  const start = page.getByRole("button", { name: "Start transcription" });
  await expect(field).toHaveValue("");
  await expect(start).toBeDisabled();
  await field.fill(scribeKey);
  await page.route(api, async (route) => {
    const request = route.request();
    expect(request.headers()["x-elevenlabs-api-key"]).toBe(scribeKey);
    expect(request.headers()["x-groq-api-key"]).toBeUndefined();
    expect(request.postData()).toContain('name="provider"\r\n\r\nelevenlabs');
    await mockTranscript(route);
  });
  await start.click();
  await expect(page.getByText("Complete", { exact: true })).toBeVisible();
  await expect(page.getByText("Scribe v3", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Segment 1 text")).toHaveValue("Bonjour à tous.");
  await expect(model).toBeDisabled();
});

test("validates bad input, stops after an authentication error, and retries with a replaced key", async ({ page }) => {
  await page.goto("/");
  const wrongKey = "gsk_invalid_fixture";
  let requests = 0;
  await page.route(api, async (route) => {
    requests += 1;
    if (route.request().headers()["x-groq-api-key"] === wrongKey) {
      await route.fulfill({ status: 401, json: { error: { code: "INVALID_KEY", message: "Groq rejected the API key." } } });
    } else {
      await mockTranscript(route);
    }
  });
  await page.getByLabel("Choose MP3 file").setInputFiles({
    name: "broken.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("invalid"),
  });
  await expect(page.getByRole("alert").filter({ hasText: "does not contain readable MP3" })).toBeVisible();
  expect(requests).toBe(0);
  await upload(page, 2);
  await page.getByLabel("Groq API key", { exact: true }).fill(wrongKey);
  await page.getByRole("button", { name: "Start transcription" }).click();
  await expect(page.getByText("Transcription failed", { exact: true })).toBeVisible();
  expect(requests).toBe(1);
  await page.getByLabel("Groq API key", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Retry part 1" }).click();
  await expect(page.getByText("Complete", { exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

test("encodes long audio, pauses between parts, and preserves edits through a targeted retry", async ({ page }) => {
  await page.addInitScript(() => {
    const uploads: { name: string; size: number; header: string }[] = [];
    Reflect.set(window, "testAudioUploads", uploads);
    const send = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      if (input === "/api/transcribe" && options?.body instanceof FormData) {
        const file = options.body.get("file");
        if (file instanceof File) {
          uploads.push({ name: file.name, size: file.size, header: await file.slice(0, 4).text() });
        }
      }
      return send(input, options);
    };
  });
  await page.goto("/");
  let requests = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const parts: string[] = [];
  await page.route(api, async (route) => {
    requests += 1;
    const request = route.request();
    const body = request.postDataBuffer()!;
    expect(body.length).toBeLessThan(4_200_000);
    const id = /name="chunkId"\r\n\r\n([\w-]+)/.exec(body.toString())?.[1];
    parts.push(id!);
    if (requests === 1) await gate;
    if (requests > 1 && requests < 5) {
      await route.fulfill({ status: 503, json: { error: { code: "UNAVAILABLE", message: "Groq is temporarily unavailable." } } });
    } else {
      await mockTranscript(route);
    }
  });
  await upload(page, 306);
  await page.getByRole("button", { name: "Start transcription" }).click();
  await expect.poll(() => requests, { timeout: 20_000 }).toBe(1);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  release();
  await expect(page.getByLabel("Segment 1 text")).toBeVisible();
  expect(requests).toBe(1);
  await page.getByLabel("Segment 1 text").fill("Un texte corrigé.");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByText("Partial transcript", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Untranscribed audio")).toBeVisible();
  expect(requests).toBe(4);
  await page.getByRole("button", { name: "Retry part 2" }).click();
  await expect(page.getByText("Complete", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Segment 1 text")).toHaveValue("Un texte corrigé.");
  expect(parts).toEqual(["part-0001", "part-0002", "part-0002", "part-0002", "part-0002"]);
  const uploads: { name: string; size: number; header: string }[] = await page.evaluate(() => Reflect.get(window, "testAudioUploads"));
  expect(uploads).toHaveLength(parts.length);
  for (const upload of uploads) {
    expect(upload.name).toBe("audio.flac");
    expect(upload.header).toBe("fLaC");
    expect(upload.size).toBeLessThanOrEqual(4_000_000);
  }
});

test("cancels an in-flight request without applying its response", async ({ page }) => {
  await page.goto("/");
  let requests = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(api, async (route) => {
    requests += 1;
    await gate;
    await mockTranscript(route).catch(() => {});
  });
  await upload(page, 2);
  await page.getByRole("button", { name: "Start transcription" }).click();
  await expect.poll(() => requests).toBe(1);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  release();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Segment 1 text")).toHaveCount(0);
  expect(requests).toBe(1);
});

test("serves same-origin requests and the pinned WASM asset from the production build", async ({ request, baseURL }) => {
  const sameOrigin = await request.post("/api/transcribe", {
    headers: { origin: baseURL!, "x-groq-api-key": key },
    multipart: { language: "auto" },
  });
  expect(sameOrigin.status()).toBe(400);
  expect((await sameOrigin.json()).error.code).toBe("INVALID_INPUT");
  expect(sameOrigin.headers()["cache-control"]).toBe("no-store");

  const foreign = await request.post("/api/transcribe", {
    headers: { origin: "https://example.org", "x-groq-api-key": key },
    multipart: { language: "auto" },
  });
  expect(foreign.status()).toBe(403);
  const wasm = await request.head("/ffmpeg/0.12.15-0.12.10/ffmpeg-core.wasm");
  expect(wasm.ok()).toBe(true);
  expect(wasm.headers()["content-type"]).toBe("application/wasm");
});

test("accepts dropped audio on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const dataTransfer = await page.evaluateHandle((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(bytes)], "dropped.mp3", { type: "audio/mpeg" }));
    return data;
  }, Array.from(silentMp3(1)));
  await page.locator(".dropzone").dispatchEvent("drop", { dataTransfer });
  await expect(page.getByText("dropped.mp3", { exact: true })).toBeVisible();
  await page.getByLabel("Groq API key", { exact: true }).fill(key);
  await expect(page.getByRole("button", { name: "Start transcription" })).toBeEnabled({ timeout: 15_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("falls back to FFmpeg when the browser cannot read the duration", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, "duration", { get: () => NaN });
  });
  await page.goto("/");
  await upload(page, 2);
  await expect(page.getByText(/00:02 · 1 estimated part/)).toBeVisible();
});

for (const [minutes, bitrate] of [[10, 320], [30, 320], [60, 192]] as const) {
  test(`long-audio benchmark: ${minutes} minutes`, async ({ page }, info) => {
    test.skip(!process.env.PLAYWRIGHT_BENCHMARK || !["chrome", "chromium"].includes(info.project.name), "Opt-in Chromium benchmark");
    test.setTimeout(240_000);
    const parts: number[] = [];
    await page.goto("/");
    await page.route(api, async (route) => {
      const bytes = route.request().postDataBuffer()!.byteLength;
      parts.push(bytes);
      expect(bytes).toBeLessThan(4_200_000);
      await mockTranscript(route, "");
    });
    const fixture = info.outputPath("entretien.mp3");
    await mkdir(dirname(fixture), { recursive: true });
    await writeFile(fixture, silentMp3(minutes * 60 - 0.2, bitrate, minutes === 10));
    try {
      await page.getByLabel("Groq API key", { exact: true }).fill(key);
      await page.getByLabel("Choose MP3 file").setInputFiles(fixture);
      const startButton = page.getByRole("button", { name: "Start transcription" });
      await expect(startButton).toBeEnabled();
      const start = performance.now();
      await startButton.click();
      await expect(page.getByText("Complete", { exact: true })).toBeVisible({ timeout: 230_000 });
      expect(parts).toHaveLength(minutes / 5);
      await info.attach("benchmark", {
        body: JSON.stringify({ minutes, bitrate, seconds: (performance.now() - start) / 1_000, multipartBytes: parts }),
        contentType: "application/json",
      });
    } finally {
      await unlink(fixture);
    }
  });
}
