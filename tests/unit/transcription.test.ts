import { describe, expect, it } from "vitest";
import { planChunks, splitChunk, canSendOriginal } from "@/lib/audio/chunking";
import { hasAudioSignature, normalizeProviderResult, validateSource } from "@/lib/transcription/validation";
import { mergeTranscript, missingRanges } from "@/lib/transcription/merge";
import { billedAudio, isRetryable, localQuotaWait, parseRetryAfter, retryDelay } from "@/lib/transcription/retry";
import { downloadName, serializeTranscript, timecode } from "@/lib/export/transcript";
import type { Chunk, Segment } from "@/types/transcription";
import { silentMp3 } from "../fixtures/synthetic-mp3";

describe("audio validation and planning", () => {
  it("checks MP3 frames after tags and rejects empty, mislabeled and invalid files", async () => {
    const mp3 = silentMp3(1);
    const id3 = new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 2, 0, 0]);
    expect(await validateSource(new File([id3, mp3], "Audio.MP3"))).toBeNull();
    expect(await validateSource(new File([mp3], "Audio.wav"))).toMatch(/Choose an MP3/);
    expect(await validateSource(new File([], "empty.mp3"))).toMatch(/empty/);
    expect(await hasAudioSignature(new File([id3], "tag.mp3"), "mp3")).toBe(false);
    expect(await hasAudioSignature(new Blob(["fLaC plus text that is long but has no streaminfo metadata"]), "flac")).toBe(false);
  });

  it("guards invalid durations, plans 2-second borders and splits core ranges without gaps", () => {
    expect(() => planChunks(Infinity)).toThrow();
    expect(planChunks(300)).toHaveLength(1);
    const [first, middle, last] = planChunks(620);
    expect(first).toMatchObject({ coreStart: 0, coreEnd: 300, startOffset: 0, endOffset: 302 });
    expect(middle).toMatchObject({ coreStart: 300, coreEnd: 600, startOffset: 298, endOffset: 602 });
    expect(last).toMatchObject({ coreStart: 600, coreEnd: 620, startOffset: 598, endOffset: 620 });
    expect(splitChunk(middle, 620)).toMatchObject([
      { id: "part-0002-a", coreStart: 300, coreEnd: 450, startOffset: 298, endOffset: 452 },
      { id: "part-0002-b", coreStart: 450, coreEnd: 600, startOffset: 448, endOffset: 602 },
    ]);
    const exact = new File([new Uint8Array(4_000_000)], "exact.mp3");
    expect(canSendOriginal(exact, 300)).toBe(true);
    expect(canSendOriginal(exact, 300.1)).toBe(false);
  });

  it("normalizes the provider's segments and recognizes silent responses", () => {
    expect(normalizeProviderResult({
      text: " Bonjour ", language: "French",
      segments: [{ start: -1, end: 2, text: " Bonjour " }, { start: 3, end: 1, text: "invalid" }],
    }, "part-0001", "auto")).toEqual({
      chunkId: "part-0001", language: "fr", text: "Bonjour", segments: [{ start: 0, end: 2, text: "Bonjour" }],
    });
    expect(normalizeProviderResult({ text: "", language: "en" }, "part-0001", "auto")?.segments).toEqual([]);
    expect(normalizeProviderResult({ text: "Missing timings" }, "part-0001", "en")).toBeNull();
  });
});

function done(window: ReturnType<typeof planChunks>[number], segments: Segment[]): Chunk {
  return { ...window, status: "done", attempts: 1, result: { chunkId: window.id, language: "fr", text: "", segments } };
}

describe("transcript merge and exports", () => {
  it("orders results, removes true boundary duplicates, and keeps repetitions outside the overlap", () => {
    const [left, right] = planChunks(350);
    const first = done(left, [{ start: 4, end: 6, text: "Déjà vu." }, { start: 299, end: 301, text: "Déjà vu." }]);
    const second = done(right, [{ start: 1, end: 3, text: "déjà vu!" }, { start: 20, end: 21, text: "Déjà vu." }]);
    const merged = mergeTranscript([second, first], 350);
    expect(merged.map((segment) => segment.start)).toEqual([4, 299, 318]);
    expect(merged.filter((segment) => segment.text === "Déjà vu.")).toHaveLength(2);
  });

  it("clips a successful segment around missing audio, flags uncertain overlaps and preserves edits", () => {
    const [left, right] = planChunks(350);
    const first = done(left, [{ start: 298.9, end: 302, text: "Bonjour à tous" }]);
    const failed: Chunk = { ...right, status: "failed", attempts: 1 };
    expect(mergeTranscript([first, failed], 350)[0].end).toBe(300);
    expect(missingRanges([first, failed])).toEqual([{ start: 300, end: 350 }]);
    const second = done(right, [{ start: 1, end: 4, text: "Bonsoir et bienvenue" }]);
    const segments = mergeTranscript([first, second], 350, { "part-0001-segment-0": "Édition" });
    expect(segments.map(({ text, review }) => [text, review])).toEqual([["Édition", true], ["Bonsoir et bienvenue", true]]);
  });

  it.each([
    ["Let's try again.", "Try again. This time slowly."],
    ["We can stop here.", "We can stop here."],
  ])("keeps both sentences at a join when their timing only partly overlaps", (before, after) => {
    const [left, right] = planChunks(350);
    const first = done(left, [{ start: 298.2, end: 300.1, text: before }]);
    const second = done(right, [{ start: 1.6, end: 3.8, text: after }]);
    expect(mergeTranscript([first, second], 350).map(({ text, review }) => ({ text, review }))).toEqual([
      { text: before, review: true },
      { text: after, review: true },
    ]);
  });

  it("exports Unicode edits, long timestamps, non-overlapping cues, and missing ranges", () => {
    const data = {
      durationSeconds: 3820,
      sourceLanguage: "fr",
      status: "partial" as const,
      segments: [
        { id: "one", start: 3661.555, end: 3664, text: "Été & <mer>" },
        { id: "two", start: 3663, end: 3665, text: "Ça va." },
      ],
      missingRanges: [{ start: 3700, end: 3820 }],
    };
    expect(timecode(3599.9996)).toBe("01:00:00.000");
    expect(serializeTranscript("txt", data, true)).toBe("[01:01:01.555] Été & <mer>\n[01:01:03.000] Ça va.");
    expect(serializeTranscript("srt", data)).toContain("2\n01:01:04,000 --> 01:01:05,000");
    expect(serializeTranscript("vtt", data)).toContain("WEBVTT\n\n01:01:01.555 --> 01:01:04.000\nÉté &amp; &lt;mer&gt;");
    expect(JSON.parse(serializeTranscript("json", data))).toMatchObject({
      schemaVersion: 1, status: "partial", missingRanges: data.missingRanges, sourceLanguage: "fr",
    });
    expect(downloadName("été/?.MP3", "txt")).toBe("été__-transcript.txt");
  });
});

describe("retry and quota", () => {
  it("bounds retryable responses and accepts safe delay or date headers", () => {
    expect([0, 408, 502, 503].every(isRetryable)).toBe(true);
    expect([400, 401, 403, 413, 429].some(isRetryable)).toBe(false);
    expect(retryDelay(1, 0.5)).toBe(2_000);
    expect(parseRetryAfter("60")).toBe(60);
    expect(parseRetryAfter("Mon, 14 Dec 2026 12:00:20 GMT", Date.parse("2026-12-14T12:00:00Z"))).toBe(20);
    expect(parseRetryAfter("1e5")).toBeUndefined();
  });

  it("counts a billing minimum and checks request and audio windows", () => {
    expect(billedAudio(2)).toBe(10);
    expect(billedAudio(301.2)).toBe(302);
    const now = 90_000;
    const minute = Array.from({ length: 20 }, (_, index) => ({ time: now - 2_000 + index, audioSeconds: 10 }));
    expect(localQuotaWait(minute, 10, now)).toBe(58_000);
    expect(localQuotaWait([{ time: now - 40_000, audioSeconds: 7_000 }], 300, now)).toBe(3_560_000);
    expect(localQuotaWait([], 300, now)).toBe(0);
  });
});
