"use client";

import { ArrowDownRight, ArrowUpRight, AudioLines, ChevronDown, Eye, EyeOff, KeyRound, ShieldCheck, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AudioUploader } from "./audio-uploader";
import { JobProgress, jobIsActive } from "./job-progress";
import { TranscriptEditor } from "./transcript-editor";
import { Button } from "./ui/button";
import { TARGET_SECONDS } from "@/lib/audio/chunking";
import type { createAudioProcessor } from "@/lib/audio/ffmpeg";
import { clockTime } from "@/lib/export/transcript";
import { mergeTranscript, missingRanges } from "@/lib/transcription/merge";
import { languageSchema, MAX_KEY_LENGTH, transcriptionProviderSchema, validateSource } from "@/lib/transcription/validation";
import { providers, type TranscriptionProvider } from "@/lib/transcription/providers";
import { useTranscriptionJob } from "@/hooks/use-transcription-job";
import type { Language } from "@/types/transcription";

type Source = { file: File; url: string; duration: number | null };
const subscribeToHydration = () => () => {};
const browserSnapshot = () => true;
const serverSnapshot = () => false;

function validDuration(seconds: number, file: File) {
  return Number.isFinite(seconds) && seconds > 0 && seconds <= file.size / 1000 + 1;
}

export function TranscriptionWorkspace() {
  const hydrated = useSyncExternalStore(subscribeToHydration, browserSnapshot, serverSnapshot);
  const job = useTranscriptionJob();
  const [provider, setProvider] = useState<TranscriptionProvider>("groq");
  const [keys, setKeys] = useState({ groq: "", elevenlabs: "" });
  const [visible, setVisible] = useState(false);
  const [language, setLanguage] = useState<Language>("auto");
  const [source, setSource] = useState<Source | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [fileError, setFileError] = useState("");
  const [validating, setValidating] = useState(false);
  const [playError, setPlayError] = useState("");
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const currentUrl = useRef<string | null>(null);
  const selection = useRef(0);
  const active = jobIsActive(job.status);
  const duration = source?.duration ?? 0;
  const ready = Boolean(source?.duration);
  const selected = providers[provider];
  const key = keys[provider];
  const usage = job.usage[provider];
  const keyValid = /^[!-~]+$/.test(key.trim());
  const parts = duration ? Math.ceil(duration / TARGET_SECONDS) : 0;

  useEffect(() => () => {
    selection.current += 1;
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
  }, []);

  useEffect(() => {
    if (!source || source.duration !== null) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      let processor: ReturnType<typeof createAudioProcessor> | undefined;
      try {
        const { createAudioProcessor } = await import("@/lib/audio/ffmpeg");
        signal.throwIfAborted();
        processor = createAudioProcessor(source.file, signal);
        await processor.load();
        const seconds = await processor.duration();
        if (!validDuration(seconds, source.file)) throw new Error("Invalid audio duration.");
        if (!signal.aborted && currentUrl.current === source.url) {
          setSource({ ...source, duration: seconds });
          setFileError("");
        }
      } catch {
        if (!signal.aborted && currentUrl.current === source.url) {
          setFileError("The audio duration could not be read. Try a fresh MP3 export.");
        }
      } finally {
        processor?.close();
      }
    }, previewUnavailable ? 0 : 2_500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, previewUnavailable]);

  function clearSource() {
    selection.current += 1;
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
    currentUrl.current = null;
    setSource(null);
    setFileError("");
    setPlayError("");
    setPreviewUnavailable(false);
    setValidating(false);
    setEdits({});
    job.reset();
  }

  async function select(file: File) {
    if (active) return;
    clearSource();
    const generation = selection.current;
    setValidating(true);
    let error: string | null;
    try {
      error = await validateSource(file);
    } catch {
      error = "The selected file could not be read.";
    }
    if (selection.current !== generation) return;
    setValidating(false);
    if (error) {
      setFileError(error);
      return;
    }
    const url = URL.createObjectURL(file);
    currentUrl.current = url;
    setSource({ file, url, duration: null });
  }

  function decodeError(url: string) {
    if (currentUrl.current !== url) return;
    setPreviewUnavailable(true);
  }

  function readDuration(seconds: number, url: string) {
    if (currentUrl.current !== url || !source || source.duration !== null) return;
    if (!validDuration(seconds, source.file)) return;
    setSource({ ...source, duration: seconds });
    setPreviewUnavailable(false);
    setFileError("");
  }

  async function play(time: number) {
    if (!audio.current || previewUnavailable) return;
    setPlayError("");
    try {
      audio.current.currentTime = time;
      await audio.current.play();
    } catch {
      setPlayError("Audio playback was unavailable. Try the preview controls.");
    }
  }

  const segments = useMemo(() => mergeTranscript(job.chunks, duration, edits), [job.chunks, duration, edits]);
  const gaps = useMemo(() => missingRanges(job.chunks), [job.chunks]);
  const completed = job.chunks.filter((chunk) => chunk.status === "done");
  const detected = new Set(completed.map((chunk) => chunk.result?.language).filter(Boolean));
  const sourceLanguage = language === "auto" ? detected.size === 1 ? [...detected][0] ?? null : null : language;

  return (
    <div className="site">
      <header className="site-header">
        <div className="site-header-inner">
          <div className="brand">
            <span className="brand-mark"><AudioLines size={22} strokeWidth={2.25} /></span>
            Soundscript
          </div>
          <a className="header-link" href={selected.keysUrl} target="_blank" rel="noreferrer">
            <KeyRound size={15} /> {selected.name} API keys <ArrowUpRight size={14} />
          </a>
        </div>
      </header>

      <main className="workspace">
        <section className="intro" aria-labelledby="page-title">
          <h1 id="page-title">From audio <span>to text.</span></h1>
          <p>Transcribe English and French MP3s, edit the text, and export subtitles.</p>
        </section>

        <div className="workspace-grid">
          <section className="panel setup-panel" aria-labelledby="recording-heading">
            <div className="panel-heading">
              <div className="panel-icon"><AudioLines size={18} /></div>
              <div><h2 id="recording-heading">Audio recording</h2><p>MP3 transcription</p></div>
            </div>
            <AudioUploader
              file={source?.file ?? null} duration={source?.duration ?? null} url={source?.url ?? null}
              disabled={!hydrated || active} validating={validating} estimatedParts={parts} error={fileError} audio={audio}
              onSelect={(file) => void select(file)} onClear={clearSource} onDuration={readDuration} onDecodeError={decodeError}
            />
            {source && !ready && !fileError && <p className="field-help" role="status">Reading audio duration…</p>}
            {ready && previewUnavailable && <p className="field-help" role="status">Audio preview is unavailable in this browser.</p>}
            {playError && <p className="field-error" role="alert">{playError}</p>}

            <form onSubmit={(event) => {
              event.preventDefault();
              if (!source?.duration || !keyValid || active || job.status !== "idle") return;
              setEdits({});
              job.start(source.file, source.duration, language, provider, key);
            }}>
              <div className="settings">
                <div className="field">
                  <label htmlFor="transcription-model">Transcription model</label>
                  <div className="select-wrap">
                    <select id="transcription-model" value={provider} disabled={!hydrated || job.status !== "idle"}
                      onChange={(event) => {
                        setProvider(transcriptionProviderSchema.parse(event.currentTarget.value));
                        setVisible(false);
                      }}>
                      {Object.entries(providers).map(([id, item]) => (
                        <option key={id} value={id}>{item.modelName} ({item.name})</option>
                      ))}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="language">Source language</label>
                  <div className="select-wrap">
                    <select id="language" value={language} disabled={!hydrated || job.status !== "idle"} aria-describedby="language-help"
                      onChange={(event) => setLanguage(languageSchema.parse(event.currentTarget.value))}>
                      <option value="auto">Auto-detect</option>
                      <option value="en">English</option>
                      <option value="fr">Français</option>
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </div>
                  <p id="language-help" className="sr-only">Choose the language spoken in the recording. The transcript uses the original language.</p>
                </div>
                <div className="field">
                  <label htmlFor="api-key">{selected.name} API key</label>
                  <div className="key-input">
                    <input key={provider} id="api-key" name={`${provider}-key`} type={visible ? "text" : "password"} autoComplete="off"
                      autoCapitalize="none" spellCheck={false} maxLength={MAX_KEY_LENGTH} placeholder={provider === "groq" ? "gsk_…" : "sk_…"}
                      value={key} aria-invalid={!!key && !keyValid} aria-describedby="key-help"
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setKeys((previous) => ({ ...previous, [provider]: value }));
                      }} disabled={!hydrated || active} />
                    <Button variant="ghost" className="square-button" aria-label={visible ? "Hide API key" : "Show API key"}
                      title={visible ? "Hide API key" : "Show API key"} disabled={!hydrated} onClick={() => setVisible(!visible)}>
                      {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                    </Button>
                    {key && <Button variant="ghost" className="square-button" aria-label="Clear API key" title="Clear API key"
                      disabled={active} onClick={() => {
                        setKeys((previous) => ({ ...previous, [provider]: "" }));
                        setVisible(false);
                      }}><X size={15} /></Button>}
                  </div>
                  <p id="key-help" className="field-help">{key && !keyValid
                    ? `Use the key exactly as shown in ${selected.name}.`
                    : "Held in this tab’s memory and sent with each request."}</p>
                </div>
              </div>
              {job.status === "idle" && <Button variant="primary" className="start-button" type="submit" disabled={!ready || !keyValid}>
                <Sparkles size={17} /> Start transcription <ArrowDownRight className="start-arrow" size={17} />
              </Button>}
            </form>
            <JobProgress job={job} duration={duration} apiKey={keyValid ? key : ""} />
          </section>

          <TranscriptEditor key={source?.url ?? "empty"} data={{
            durationSeconds: duration, sourceLanguage, status: job.status, segments, missingRanges: gaps,
          }} filename={source?.file.name ?? "recording.mp3"} hasResults={completed.length > 0}
            onEdit={(id, text) => setEdits((previous) => ({ ...previous, [id]: text }))}
            onPlay={previewUnavailable ? undefined : (time) => void play(time)} />
        </div>

        <footer className="workspace-footer">
          <div><ShieldCheck size={16} /><p>Audio goes to {selected.name} through the hosting server. Only upload recordings you have permission to process.
            Keep this tab open while transcribing.</p></div>
          <div className="session-usage">
            <span>{selected.modelName}</span>
            {usage.requests > 0 && <span title="Estimated audio usage for the selected provider, including overlap and retries">
              {usage.requests} {usage.requests === 1 ? "request" : "requests"} · ~{clockTime(usage.audioSeconds)} audio
            </span>}
          </div>
        </footer>
      </main>
    </div>
  );
}
