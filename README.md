# Soundscript

Soundscript transcribes English and French MP3 recordings using Groq Whisper Large v3 Turbo. Upload or drop an MP3, select its spoken language, and supply your own Groq API key. Edit the timestamped transcript, play from a segment, copy text, or download TXT, SRT, VTT, and JSON. Copy and TXT support optional timestamps.

## Local setup

Use Node.js 22.12 or later in the 22.x series and npm. Installation copies the pinned single-thread FFmpeg.wasm assets into `public/ffmpeg/`.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Create a key in the [Groq console](https://console.groq.com/keys), then paste it into the app. The app requires zero environment variables.

## Audio and quota

- The browser accepts MP3s up to 100 MB. It sends files up to five minutes and 4,000,000 bytes as MP3. It prepares larger or longer recordings in a single browser worker as 16 kHz mono FLAC. Five-minute core ranges extend two seconds on each side of internal boundaries. Oversize FLAC parts are bisected before upload.
- The app processes one part at a time. Completion percentage measures the duration of successfully transcribed core ranges. Pause lets the current request finish. Cancel stops work in the tab. Groq may continue or count requests it already received. Retry uses the original part and keeps completed text and edits.
- The app estimates usage for the current tab, including overlap, retries, and the ten-second minimum billed audio duration per request. Groq lists 20 requests per minute, 2,000 per day, 7,200 audio seconds per hour, and 28,800 per day for Whisper Large v3 Turbo on the Free Plan. Groq enforces limits across the organization. A rate-limited job waits for an explicit resume and honors a known retry time. See [Groq speech-to-text limits](https://console.groq.com/docs/speech-to-text) and [Groq organization limits](https://console.groq.com/docs/rate-limits).
- Auto detects language per part. Choose English or French when the recording uses one known language. Recordings that switch languages within a part can produce inconsistent results. Review flagged joins, quiet or noisy sections, and ranges omitted from partial exports.

## Privacy

The browser holds the key, selected audio and transcript in memory. The same-origin transcription endpoint receives each part and its key, forwards it to Groq over HTTPS, and returns the normalized result. The app has no account system, analytics, or permanent audio or transcript storage. Reloading or closing the tab ends the session. Only upload recordings you have permission to process. For hosting and provider handling, see [Groq data controls](https://console.groq.com/docs/your-data) and the [Vercel privacy policy](https://vercel.com/legal/privacy-policy).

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

The integration and browser tests use mock Groq responses and generated silent MP3 fixtures. For the wider matrix, install Firefox and WebKit with Playwright as well as the installed Chrome and Edge channels. Set `PLAYWRIGHT_ALL_BROWSERS=1` before running the browser suite. Set `PLAYWRIGHT_BENCHMARK=1` to include 10-, 30-, and 60-minute synthetic recordings, with timing and request byte sizes attached to test results. WebKit tests use Playwright’s WebKit build. Check Apple Safari and mobile devices separately with recordings suitable for those devices.

## Vercel deployment

1. Push the source and npm lockfile to your GitHub repository. Import the repo into Vercel using the Next.js preset and set Node.js to 22.x.
2. Use Hobby for eligible personal, non-commercial projects. Keep the default payload limit and use standard build settings. The route configures a 60-second function duration and a 45-second Groq timeout. The 4 MB audio cap leaves room for multipart fields under the 4.5 MB default function payload limit. See [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Vercel function limits](https://vercel.com/docs/functions/limitations).
3. Open the HTTPS deployment. In the browser, enter a personal Groq key and transcribe short English and French samples with their respective language settings and Auto. Check timestamps, downloads, and worker asset loading with a longer MP3.
4. Check Groq and Vercel usage dashboards after smoke testing. Vercel usage applies to public BYOK requests. Groq and Vercel quotas and account settings determine whether usage fits the free allowances. Tag `v0.1.0` after deployment verification.

## Troubleshooting

- If the key is rejected, check its permissions and replace it in the app, then retry the failed part. A resumed job uses its original source language. Remove or replace the recording to start over with a different language.
- If the browser cannot read MP3 metadata, the app tries again with FFmpeg. Preview and segment playback still depend on the browser's MP3 support. If preparation fails on a mobile or memory-constrained browser, try a desktop browser or split the source into smaller MP3s. On Vercel, check that the worker, core JS, and WASM URLs under `/ffmpeg/` load from the same origin and that the WASM file is served as `application/wasm`.
- If the transcript contains a missing range, retry the affected part or use **Continue remaining** for queued parts. JSON exports include the job status and missing ranges.

The app uses the pinned [FFmpeg.wasm wrapper and single-thread core](https://github.com/ffmpegwasm/ffmpeg.wasm) for browser audio preparation.
