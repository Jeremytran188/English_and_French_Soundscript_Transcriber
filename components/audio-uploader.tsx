"use client";

import { FileAudio, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { clockTime } from "@/lib/export/transcript";
import { Button } from "./ui/button";

type Props = {
  file: File | null;
  duration: number | null;
  url: string | null;
  disabled: boolean;
  validating: boolean;
  estimatedParts: number;
  error: string;
  audio: React.RefObject<HTMLAudioElement | null>;
  onSelect: (file: File) => void;
  onClear: () => void;
  onDuration: (duration: number, url: string) => void;
  onDecodeError: (url: string) => void;
};

export function AudioUploader({
  file, duration, url, disabled, validating, estimatedParts, error, audio,
  onSelect, onClear, onDuration, onDecodeError,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept=".mp3,audio/mpeg"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose MP3 file"
        disabled={disabled}
        onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          if (selected) onSelect(selected);
          event.currentTarget.value = "";
        }}
      />
      <div
        className={`dropzone${dragging && !disabled ? " dropzone--active" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          if (event.dataTransfer.types.includes("Files")) {
            depth.current += 1;
            setDragging(true);
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? "none" : "copy";
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          depth.current = Math.max(0, depth.current - 1);
          if (!depth.current) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          depth.current = 0;
          setDragging(false);
          const selected = event.dataTransfer.files[0];
          if (selected && !disabled) onSelect(selected);
        }}
      >
        {file ? (
          <div className="selected-file">
            <div className="upload-icon"><FileAudio size={20} /></div>
            <div className="file-details">
              <strong title={file.name}>{file.name}</strong>
              <span>{`${(file.size / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 })} MB`}
                {duration !== null && ` · ${clockTime(duration)} · ${estimatedParts} estimated ${estimatedParts === 1 ? "part" : "parts"}`}
              </span>
            </div>
            <Button variant="ghost" aria-label="Remove audio" title="Remove audio" className="square-button" disabled={disabled} onClick={onClear}>
              <X size={16} />
            </Button>
          </div>
        ) : (
          <div className="dropzone-placeholder">
            <div className="upload-icon"><Upload size={20} /></div>
            <p>{validating ? "Checking audio…" : "Drop an MP3 here"}</p>
            <span>MP3 up to 100 MB</span>
            <Button className="browse-button" disabled={disabled} onClick={() => input.current?.click()}>Browse files</Button>
          </div>
        )}
      </div>
      {url && (
        <audio
          key={url}
          ref={audio}
          src={url}
          controls
          preload="metadata"
          aria-label="Audio preview"
          className="audio-preview"
          onLoadedMetadata={(event) => onDuration(event.currentTarget.duration, url)}
          onDurationChange={(event) => {
            if (event.currentTarget.readyState >= 1 && Number.isFinite(event.currentTarget.duration)) {
              onDuration(event.currentTarget.duration, url);
            }
          }}
          onError={() => onDecodeError(url)}
        />
      )}
      {file && <Button variant="ghost" className="replace-button" onClick={() => input.current?.click()} disabled={disabled}>Replace file</Button>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
