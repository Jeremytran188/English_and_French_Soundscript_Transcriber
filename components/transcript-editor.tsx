"use client";

import { ChevronDown, Clipboard, Download, FileText, Play } from "lucide-react";
import { useState } from "react";
import { clockTime, downloadTranscript, plainText, type ExportData, type ExportFormat } from "@/lib/export/transcript";
import { Button } from "./ui/button";

const formats: ExportFormat[] = ["txt", "srt", "vtt", "json"];
const bars = [13, 21, 13, 31, 43, 28, 51, 61, 40, 26, 42, 66, 48, 26, 34, 54, 64, 42, 26, 48, 37, 18, 29, 14, 22, 13];

export function TranscriptEditor({
  data, filename, hasResults, onEdit, onPlay,
}: {
  data: ExportData;
  filename: string;
  hasResults: boolean;
  onEdit: (id: string, text: string) => void;
  onPlay?: (time: number) => void;
}) {
  const [timestamps, setTimestamps] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const active = ["preparing", "running", "paused", "rate_limited"].includes(data.status);
  const ready = data.segments.length > 0;
  const detected = data.sourceLanguage === "en" ? "English" : data.sourceLanguage === "fr" ? "French" : data.sourceLanguage;

  async function copy() {
    try {
      await navigator.clipboard.writeText(plainText(data.segments, timestamps));
      setCopyStatus("Copied to clipboard.");
    } catch {
      setCopyStatus("Clipboard access was unavailable. Select the text or download a TXT file.");
    }
  }

  return (
    <section className="panel transcript-panel" aria-labelledby="transcript-heading">
      <header className="transcript-heading">
        <div className="panel-heading">
          <div className="panel-icon"><FileText size={18} /></div>
          <div>
            <h2 id="transcript-heading">Transcript</h2>
            <p>{ready ? `${data.segments.length} ${data.segments.length === 1 ? "segment" : "segments"}${detected ? ` · ${detected}` : ""}` : "Editable text and subtitles"}</p>
          </div>
        </div>
        {hasResults && <div className="export-actions">
          <Button onClick={copy} disabled={!ready}><Clipboard size={15} /> Copy</Button>
          <details className="export-menu">
            <summary className="button button--secondary"><Download size={15} /> Download <ChevronDown size={13} /></summary>
            <div className="export-options">
              {formats.map((format) => (
                <Button variant="ghost" key={format} onClick={(event) => {
                  downloadTranscript(format, filename, data, timestamps);
                  event.currentTarget.closest("details")?.removeAttribute("open");
                }}>Download {format.toUpperCase()}</Button>
              ))}
            </div>
          </details>
        </div>}
      </header>
      {!ready ? (
        <div className="transcript-empty">
          <div className="waveform" aria-hidden="true">
            {bars.map((height, index) => <span key={index} style={{ height }} />)}
          </div>
          <h3>{hasResults ? "No speech detected" : active ? "Waiting for the first part" : "Your transcript will appear here"}</h3>
          <p>{hasResults ? "Play the audio to review quiet or unclear sections." : active
            ? "Text appears as each part finishes."
            : "Upload an MP3 and start transcribing to get editable text with timestamps."}</p>
        </div>
      ) : (
        <div className="transcript-content">
          {data.segments.map((segment, index) => (
            <div className="segment" key={segment.id}>
              <div className="segment-timing">
                {onPlay
                  ? <Button variant="ghost" onClick={() => onPlay(segment.start)} aria-label={`Play segment ${index + 1} from ${clockTime(segment.start)}`}>
                    <Play size={13} /> {clockTime(segment.start)}
                  </Button>
                  : <strong>{clockTime(segment.start)}</strong>}
                <span>to {clockTime(segment.end)}</span>
              </div>
              <div>
                <textarea rows={1} aria-label={`Segment ${index + 1} text`} value={segment.text} onChange={(event) => {
                  setCopyStatus("");
                  onEdit(segment.id, event.currentTarget.value);
                }} />
                {segment.review && <span className="review">Review this audio boundary</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {!active && data.missingRanges.length > 0 && (
        <div className="missing" role="status">
          <strong>Untranscribed audio</strong>
          <span>{data.missingRanges.map((range) => `${clockTime(range.start)}–${clockTime(range.end)}`).join(", ")}</span>
        </div>
      )}
      {hasResults && (
        <div className="transcript-footer">
          <label><input type="checkbox" checked={timestamps} onChange={(event) => {
            setTimestamps(event.currentTarget.checked);
            setCopyStatus("");
          }} /> Include timestamps in copy and TXT</label>
          <span role="status">{copyStatus}</span>
        </div>
      )}
    </section>
  );
}
