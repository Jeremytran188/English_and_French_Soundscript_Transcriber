"use client";

import { useEffect, useRef, useState } from "react";
import { canSendOriginal, planChunks, splitChunk } from "@/lib/audio/chunking";
import type { createAudioProcessor } from "@/lib/audio/ffmpeg";
import { requestTranscription, TranscriptionError } from "@/lib/transcription/client";
import { providers, type TranscriptionProvider } from "@/lib/transcription/providers";
import { abortableDelay, billedAudio, isRetryable, localQuotaWait, MAX_AUTO_RETRIES, retryDelay, type Usage } from "@/lib/transcription/retry";
import { MAX_CHUNK_BYTES } from "@/lib/transcription/validation";
import type { Chunk, ChunkWindow, JobStatus, Language } from "@/types/transcription";

type Job = {
  source: File;
  duration: number;
  language: Language;
  provider: TranscriptionProvider;
  chunks: Chunk[];
  prepared: Set<string>;
};

type Run = { controller: AbortController; paused: boolean; resumeAt?: number; wake?: () => void };

type View = {
  status: JobStatus;
  chunks: Chunk[];
  preparedSeconds: number;
  message?: string;
  resumeAt?: number;
};

const emptyView: View = { status: "idle", chunks: [], preparedSeconds: 0 };
const pending = (window: ChunkWindow): Chunk => ({ ...window, status: "pending", attempts: 0 });
const encodingError = "The browser could not prepare this part. Try desktop Chrome, Edge or Firefox, or split the MP3 into smaller files.";

export function useTranscriptionJob() {
  const jobRef = useRef<Job | null>(null);
  const active = useRef<Run | null>(null);
  const groqHistory = useRef<Usage[]>([]);
  const [usage, setUsage] = useState({
    groq: { requests: 0, audioSeconds: 0 },
    elevenlabs: { requests: 0, audioSeconds: 0 },
  });
  const [view, setView] = useState<View>(emptyView);

  useEffect(() => () => {
    active.current?.controller.abort();
    active.current = null;
  }, []);

  function publish(status: JobStatus, message?: string, resumeAt?: number) {
    const job = jobRef.current;
    if (!job) return;
    setView({
      status, message, resumeAt, chunks: job.chunks,
      preparedSeconds: job.chunks.reduce(
        (sum, chunk) => sum + (job.prepared.has(chunk.id) ? chunk.coreEnd - chunk.coreStart : 0), 0,
      ),
    });
  }

  function updateChunk(job: Job, id: string, values: Partial<Chunk>) {
    job.chunks = job.chunks.map((chunk) => chunk.id === id ? { ...chunk, ...values } : chunk);
  }

  function cancel() {
    const run = active.current;
    if (!run) return;
    active.current = null;
    run.controller.abort();
    const job = jobRef.current;
    if (job) {
      job.chunks = job.chunks.map((chunk) => chunk.status === "processing" ? { ...chunk, status: "pending" } : chunk);
      publish("cancelled", `Cancelled. ${providers[job.provider].name} may still process or count a request it already received.`);
    }
  }

  function reset() {
    cancel();
    jobRef.current = null;
    setView(emptyView);
  }

  function pause() {
    const run = active.current;
    if (!run || run.paused) return;
    run.paused = true;
    publish("paused", "Paused. Any request already sent can finish.");
  }

  function resume() {
    const run = active.current;
    if (!run?.paused || (run.resumeAt !== undefined && Date.now() < run.resumeAt)) return;
    run.paused = false;
    run.resumeAt = undefined;
    publish("running");
    run.wake?.();
  }

  async function execute(job: Job, ids: string[], key: string) {
    if (active.current || !key.trim() || !ids.length) return;
    const run: Run = { controller: new AbortController(), paused: false };
    active.current = run;
    const signal = run.controller.signal;
    const direct = canSendOriginal(job.source, job.duration);
    let encoder: ReturnType<typeof createAudioProcessor> | undefined;

    async function waitForResume() {
      while (run.paused) {
        signal.throwIfAborted();
        await new Promise<void>((resolve, reject) => {
          function abort() { reject(signal.reason); }
          run.wake = () => {
            signal.removeEventListener("abort", abort);
            resolve();
          };
          signal.addEventListener("abort", abort, { once: true });
        });
        run.wake = undefined;
      }
      signal.throwIfAborted();
    }

    function limit(message: string, resumeAt?: number) {
      run.paused = true;
      run.resumeAt = resumeAt;
      publish("rate_limited", message, resumeAt);
    }

    function publishActive(status: "running" | "preparing", message?: string) {
      if (run.paused) {
        publish("paused", "Paused. Ready to send the next part when you resume.");
      } else {
        publish(status, message);
      }
    }

    try {
      let shouldStop = false;
      while (ids.length && !shouldStop) {
        await waitForResume();
        const id = ids.shift()!;
        const position = job.chunks.findIndex((item) => item.id === id);
        const chunk = job.chunks[position];
        if (!chunk || chunk.status === "done") continue;
        updateChunk(job, id, { status: "processing", error: undefined });

        let file = job.source;
        if (!direct) {
          publishActive("preparing", `Preparing audio part ${position + 1} of ${job.chunks.length}…`);
          try {
            if (!encoder) {
              const { createAudioProcessor } = await import("@/lib/audio/ffmpeg");
              signal.throwIfAborted();
              encoder = createAudioProcessor(job.source, signal);
              await encoder.load();
            }
            file = await encoder.encode(chunk);
            signal.throwIfAborted();
          } catch {
            signal.throwIfAborted();
            updateChunk(job, id, { status: "failed", error: encodingError });
            break;
          }
          if (file.size > MAX_CHUNK_BYTES) {
            if (chunk.coreEnd - chunk.coreStart <= 0.5) {
              updateChunk(job, id, { status: "failed", error: encodingError });
              break;
            }
            const windows = splitChunk(chunk, job.duration);
            job.prepared.delete(id);
            job.chunks = job.chunks.flatMap((item) => item.id === id ? windows.map(pending) : [item]);
            ids.unshift(...windows.map((window) => window.id));
            publishActive("preparing");
            continue;
          }
        }

        job.prepared.add(id);
        let attempts = chunk.attempts;
        let retries = 0;
        const duration = chunk.endOffset - chunk.startOffset;
        const seconds = job.provider === "groq" ? billedAudio(duration) : Math.ceil(duration);
        while (true) {
          await waitForResume();
          if (job.provider === "groq") {
            const now = Date.now();
            groqHistory.current = groqHistory.current.filter((request) => now - request.time < 86_400_000);
            const wait = localQuotaWait(groqHistory.current, seconds, now);
            if (wait > 0) {
              limit("This tab reached its estimated Groq Free Plan limit. Resume after the displayed wait.", now + wait);
              continue;
            }
            groqHistory.current.push({ time: now, audioSeconds: seconds });
          }
          setUsage((previous) => ({
            ...previous,
            [job.provider]: {
              requests: previous[job.provider].requests + 1,
              audioSeconds: previous[job.provider].audioSeconds + seconds,
            },
          }));
          attempts += 1;
          updateChunk(job, id, { status: "processing", attempts });
          publishActive("running");
          try {
            const result = await requestTranscription(file, job.language, id, job.provider, key.trim(), signal);
            signal.throwIfAborted();
            updateChunk(job, id, { status: "done", result });
            publishActive("running");
            break;
          } catch (error) {
            signal.throwIfAborted();
            if (!(error instanceof TranscriptionError)) throw error;
            if (error.status === 429) {
              updateChunk(job, id, { status: "pending", error: error.message });
              const resumeAt = error.retryAfterSeconds === undefined ? undefined : Date.now() + error.retryAfterSeconds * 1000;
              limit(error.message, resumeAt);
              continue;
            }
            if (isRetryable(error.status) && retries < MAX_AUTO_RETRIES) {
              const delay = retryDelay(retries);
              retries += 1;
              publishActive("running", `${error.message} Retrying part (${retries}/${MAX_AUTO_RETRIES})…`);
              await abortableDelay(delay, signal);
              continue;
            }
            updateChunk(job, id, { status: "failed", error: error.message });
            shouldStop = error.status === 401 || error.status === 402 || error.status === 403;
            publishActive("running");
            break;
          }
        }
      }

      if (active.current === run) {
        const done = job.chunks.filter((chunk) => chunk.status === "done").length;
        publish(done === job.chunks.length ? "completed" : done ? "partial" : "failed");
      }
    } catch {
      if (active.current === run) {
        const message = "The transcription stopped unexpectedly. Retry the affected part.";
        job.chunks = job.chunks.map((chunk) => chunk.status === "processing" ? { ...chunk, status: "failed", error: message } : chunk);
        publish(job.chunks.some((chunk) => chunk.status === "done") ? "partial" : "failed", message);
      }
    } finally {
      encoder?.close();
      if (active.current === run) active.current = null;
    }
  }

  function start(source: File, duration: number, language: Language, provider: TranscriptionProvider, key: string) {
    if (active.current || !key.trim()) return;
    const chunks = planChunks(duration).map(pending);
    const job: Job = { source, duration, language, provider, chunks, prepared: new Set() };
    jobRef.current = job;
    publish(canSendOriginal(source, duration) ? "running" : "preparing");
    void execute(job, chunks.map((chunk) => chunk.id), key);
  }

  function retry(key: string, id?: string) {
    const job = jobRef.current;
    if (!job || active.current) return;
    const ids = job.chunks
      .filter((chunk) => id ? chunk.id === id && chunk.status !== "done" : chunk.status === "pending")
      .map((chunk) => chunk.id);
    if (!ids.length || !key.trim()) return;
    publish("running");
    void execute(job, ids, key);
  }

  return { ...view, usage, start, retry, pause, resume, cancel, reset };
}
