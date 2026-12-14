"use client";

import { CircleAlert, CircleCheck, LoaderCircle, Pause, Play, RotateCcw, Square } from "lucide-react";
import { useEffect, useState } from "react";
import type { useTranscriptionJob } from "@/hooks/use-transcription-job";
import { clockTime } from "@/lib/export/transcript";
import type { JobStatus } from "@/types/transcription";
import { Button } from "./ui/button";

const labels: Record<JobStatus, string> = {
  idle: "Ready", preparing: "Preparing audio", running: "Transcribing", paused: "Paused",
  rate_limited: "Rate limited", completed: "Complete", partial: "Partial transcript",
  failed: "Transcription failed", cancelled: "Cancelled",
};

export function jobIsActive(status: JobStatus) {
  return status === "preparing" || status === "running" || status === "paused" || status === "rate_limited";
}

function ResumeButton({ at, onResume }: { at?: number; onResume: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [at]);
  const remaining = at === undefined ? 0 : Math.max(0, Math.ceil((at - now) / 1000));
  return <Button disabled={remaining > 0} onClick={onResume}><Play size={15} />
    {remaining ? `Resume in ${clockTime(remaining)}` : "Resume"}
  </Button>;
}

export function JobProgress({
  job, duration, apiKey,
}: { job: ReturnType<typeof useTranscriptionJob>; duration: number; apiKey: string }) {
  if (job.status === "idle") return null;
  const active = jobIsActive(job.status);
  const paused = job.status === "paused" || job.status === "rate_limited";
  const complete = job.chunks.filter((chunk) => chunk.status === "done");
  const seconds = complete.reduce((sum, chunk) => sum + chunk.coreEnd - chunk.coreStart, 0);
  const percentage = duration ? Math.min(100, seconds / duration * 100) : 0;
  const prepared = duration ? Math.min(100, job.preparedSeconds / duration * 100) : 0;
  const pending = !active && job.chunks.some((chunk) => chunk.status === "pending");
  const Icon = job.status === "completed" ? CircleCheck : !active || paused ? CircleAlert : LoaderCircle;

  return (
    <section className="progress-section" aria-label="Transcription progress">
      <div className="progress-heading" aria-live="polite">
        <div><Icon size={16} className={active && !paused ? "spin" : ""} /><strong>{labels[job.status]}</strong></div>
        <span>{job.status === "completed" ? 100 : Math.min(99, Math.floor(percentage))}%</span>
      </div>
      <progress className="progress-track" value={percentage} max={100} aria-label="Transcribed audio" />
      <p className="progress-meta">{complete.length} of {job.chunks.length} parts · {clockTime(seconds)} of {clockTime(duration)}</p>
      {job.status === "preparing" && <>
        <progress className="progress-track preparation-track" value={prepared} max={100} aria-label="Prepared audio" />
        <p className="progress-meta">{clockTime(job.preparedSeconds)} prepared</p>
      </>}
      {job.message && <p className="progress-notice" role="status">{job.message}</p>}
      <div className="progress-actions">
        {active && (paused
          ? <ResumeButton key={job.resumeAt ?? "manual"} at={job.resumeAt} onResume={job.resume} />
          : <Button onClick={job.pause}><Pause size={15} /> Pause</Button>)}
        {active && <Button variant="ghost" onClick={job.cancel}><Square size={14} /> Cancel</Button>}
        {pending && <Button onClick={() => job.retry(apiKey)} disabled={!apiKey.trim()}><Play size={15} /> Continue remaining</Button>}
      </div>
      {job.chunks.some((chunk) => chunk.error) && <ul className="part-errors">
        {job.chunks.map((chunk, index) => chunk.error && (
          <li key={chunk.id}>
            <strong>Part {index + 1} · {clockTime(chunk.coreStart)}–{clockTime(chunk.coreEnd)}</strong>
            <span>{chunk.error}</span>
            {!active && <Button onClick={() => job.retry(apiKey, chunk.id)} disabled={!apiKey.trim()}>
              <RotateCcw size={14} /> Retry part {index + 1}
            </Button>}
          </li>
        ))}
      </ul>}
    </section>
  );
}
