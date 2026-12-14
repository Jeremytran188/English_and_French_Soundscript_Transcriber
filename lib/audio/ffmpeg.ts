import type { FFmpeg } from "@ffmpeg/ffmpeg";
import type { ChunkWindow } from "@/types/transcription";

type FFmpegWindow = Window & { FFmpegWASM?: { FFmpeg: typeof FFmpeg } };
let wrapperPromise: Promise<typeof FFmpeg> | undefined;

function loadWrapper(base: URL) {
  wrapperPromise ??= new Promise<typeof FFmpeg>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("ffmpeg.js", base).href;
    script.onload = () => {
      const wrapper = (window as FFmpegWindow).FFmpegWASM;
      if (wrapper) resolve(wrapper.FFmpeg);
      else reject(new Error("FFmpeg could not be loaded."));
    };
    script.onerror = () => reject(new Error("FFmpeg could not be downloaded."));
    document.head.append(script);
  }).catch((error) => {
    wrapperPromise = undefined;
    throw error;
  });
  return wrapperPromise;
}

export function createAudioProcessor(source: File, signal: AbortSignal) {
  const base = new URL("/ffmpeg/0.12.15-0.12.10/", window.location.origin);
  let ffmpeg: FFmpeg | undefined;
  const terminate = () => {
    ffmpeg?.terminate();
    ffmpeg = undefined;
  };
  signal.addEventListener("abort", terminate, { once: true });

  return {
    async load() {
      signal.throwIfAborted();
      const Wrapper = await loadWrapper(base);
      signal.throwIfAborted();
      const worker = new Wrapper();
      ffmpeg = worker;
      await worker.load({
        coreURL: new URL("ffmpeg-core.js", base).href,
        wasmURL: new URL("ffmpeg-core.wasm", base).href,
      });
      signal.throwIfAborted();
      const bytes = await source.arrayBuffer();
      signal.throwIfAborted();
      await worker.writeFile("source.mp3", new Uint8Array(bytes));
    },
    async duration() {
      signal.throwIfAborted();
      const worker = ffmpeg;
      if (!worker) throw new Error("FFmpeg is not ready.");
      const output = "duration.txt";
      await worker.ffprobe([
        "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1",
        "-o", output, "source.mp3",
      ], 25_000);
      // The pinned ffprobe core can emit a valid result with an unset exit code.
      const result = await worker.readFile(output, "utf8");
      return typeof result === "string" ? Number(result.trim()) : NaN;
    },
    async encode(chunk: ChunkWindow) {
      signal.throwIfAborted();
      const worker = ffmpeg;
      if (!worker) throw new Error("FFmpeg is not ready.");
      const output = "part.flac";
      try {
        const status = await worker.exec([
          "-i", "source.mp3",
          "-ss", chunk.startOffset.toFixed(6),
          "-t", (chunk.endOffset - chunk.startOffset).toFixed(6),
          "-map", "0:a:0", "-vn", "-map_metadata", "-1",
          "-ac", "1", "-ar", "16000", "-c:a", "flac", output,
        ], 180_000);
        if (status !== 0) throw new Error("Audio encoding failed.");
        const data = await worker.readFile(output);
        if (typeof data === "string" || data.length <= 42) throw new Error("Audio encoding returned an empty part.");
        return new File([new Uint8Array(data)], `${chunk.id}.flac`, { type: "audio/flac" });
      } finally {
        if (!signal.aborted) await worker.deleteFile(output).catch(() => {});
      }
    },
    close() {
      signal.removeEventListener("abort", terminate);
      terminate();
    },
  };
}
