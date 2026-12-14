# Soundscript

Soundscript transcribes English and French MP3 recordings with Groq Whisper Large v3 or ElevenLabs Scribe v3. Upload or drop an MP3, select the model and spoken language, and supply an API key for that provider. Edit the timestamped transcript, play from a segment, copy text, or download TXT, SRT, VTT, and JSON. Copy and TXT support optional timestamps.

## Local setup

Use Node.js 22.12 or later in the 22.x series and npm. Installation copies the pinned single-thread FFmpeg.wasm assets into `public/ffmpeg/`.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Choose a model and paste a key from the [Groq console](https://console.groq.com/keys) or [ElevenLabs API keys](https://elevenlabs.io/app/api/api-keys). ElevenLabs keys need Speech to Text access. The app requires zero environment variables.

## Audio and quota

- The browser accepts MP3s up to 100 MB. It sends files up to five minutes and 4,000,000 bytes as MP3. It prepares larger or longer recordings in a single browser worker as 16 kHz mono FLAC. Five-minute core ranges extend two seconds on each side of internal boundaries. Oversize FLAC parts are bisected before upload.
- The app processes one part at a time. Completion percentage measures the duration of successfully transcribed core ranges. Pause lets the current request finish. Cancel stops work in the tab. The selected provider may continue or count requests it already received. Retry uses the original part and keeps completed text and edits.
- The app estimates usage separately for each provider, including overlap and retries. Groq estimates include the ten-second billing minimum. Groq lists 20 requests per minute, 2,000 per day, 7,200 audio seconds per hour, and 28,800 per day for Whisper Large v3 on the Free Plan. A rate-limited job waits for an explicit resume and honors a known retry time. See [Groq speech-to-text limits](https://console.groq.com/docs/speech-to-text) and [Groq organization limits](https://console.groq.com/docs/rate-limits).
- ElevenLabs lists 4.5 hours of Scribe batch use on its free API tier. ElevenLabs enforces the account's available credits. Scribe v3 uses verbatim transcription and Soundscript groups its word-level timestamps into editable subtitle cues. See [ElevenLabs API pricing](https://elevenlabs.io/pricing/api) and the [Scribe API reference](https://elevenlabs.io/docs/api-reference/speech-to-text/convert).
- Auto detects language per part. Choose English or French when the recording uses one known language. Recordings that switch languages within a part can produce inconsistent results. Review flagged joins, quiet or noisy sections, and ranges omitted from partial exports.

## Privacy

The browser holds provider keys, selected audio and the transcript in memory. The same-origin endpoint sends each audio part and its matching key to the selected provider over HTTPS. The app has no account system, analytics, or permanent audio or transcript storage. Reloading or closing the tab ends the session. Only upload recordings you have permission to process. For hosting and provider handling, see [Groq data controls](https://console.groq.com/docs/your-data), the [ElevenLabs privacy policy](https://elevenlabs.io/privacy-policy), and the [Vercel privacy policy](https://vercel.com/legal/privacy-policy).

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm audit
```

The integration and browser tests use mock provider responses and generated silent MP3 fixtures. For the wider matrix, install Firefox and WebKit with Playwright as well as the installed Chrome and Edge channels. Set `PLAYWRIGHT_ALL_BROWSERS=1` before running the browser suite. Set `PLAYWRIGHT_BENCHMARK=1` to include 10-, 30-, and 60-minute synthetic recordings, with timing and request byte sizes attached to test results. WebKit tests use Playwright’s WebKit build. Check Apple Safari and mobile devices separately with recordings suitable for those devices.

## Vercel deployment

1. Push the source and npm lockfile to your GitHub repository. Import the repo into Vercel using the Next.js preset and set Node.js to 22.x.
2. Use Hobby for eligible personal, non-commercial projects. Keep the default payload limit and use standard build settings. The route configures a 60-second function duration and a 45-second provider timeout. The 4 MB audio cap leaves room for multipart fields under the 4.5 MB default function payload limit. See [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Vercel function limits](https://vercel.com/docs/functions/limitations).
3. Open the HTTPS deployment. Select each model and use its matching key to transcribe short English and French samples. Check timestamps, downloads, and worker asset loading with a longer MP3.
4. Check provider and Vercel usage dashboards after smoke testing. Vercel usage applies to public BYOK requests. The providers and Vercel set their own quotas. Tag `v0.1.0` after deployment verification.

## Troubleshooting

- If the key is rejected, check its permissions and replace it in the app, then retry the failed part. A resumed job uses its original model and language. Remove or replace the recording to start over with a different model or language.
- If the browser cannot read MP3 metadata, the app tries again with FFmpeg. Preview and segment playback still depend on the browser's MP3 support. If preparation fails on a mobile or memory-constrained browser, try a desktop browser or split the source into smaller MP3s. On Vercel, check that the worker, core JS, and WASM URLs under `/ffmpeg/` load from the same origin and that the WASM file is served as `application/wasm`.
- If the transcript contains a missing range, retry the affected part or use **Continue remaining** for queued parts. JSON exports include the job status and missing ranges.

The app uses the pinned [FFmpeg.wasm wrapper and single-thread core](https://github.com/ffmpegwasm/ffmpeg.wasm) for browser audio preparation.
