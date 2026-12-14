# MP3 Transcription Web App — Implementation Plan

> Trạng thái: Đã triển khai mã nguồn MVP. Triển khai Vercel và smoke test Groq thật đang chờ tài khoản. Xem [README.md](README.md) để chạy và kiểm thử. | Phiên bản kế hoạch: 1.0 | 14/12/2026
>
> Mục tiêu: Website chuyển audio tiếng Anh và tiếng Pháp thành văn bản bằng Groq API, không chạy AI local, không cần server riêng, hướng tới chi phí $0 cho sử dụng cá nhân.

## 1. Phạm vi và yêu cầu

### 1.1. MVP (bắt buộc)

- [ ] Upload MP3 bằng file picker hoặc drag-and-drop.
- [ ] Chọn ngôn ngữ nguồn: Auto, English (`en`), Français (`fr`).
- [ ] Transcribe bằng `whisper-large-v3-turbo` trên Groq Cloud.
- [ ] Cho phép người dùng nhập Groq API key riêng (BYOK — Bring Your Own Key).
- [ ] Hỗ trợ file dài bằng cách chia audio trên trình duyệt và gửi từng phần.
- [ ] Hiển thị trạng thái, tiến độ thực tế, thời gian audio và lỗi theo từng phần.
- [ ] Hiển thị transcript có timestamp; chỉnh sửa và sao chép văn bản.
- [ ] Download TXT, SRT, VTT, JSON.
- [ ] Tạm dừng gửi phần mới, tiếp tục, hủy và retry phần bị lỗi.
- [ ] Deploy trên Vercel Hobby, không cần Oracle Cloud, GPU, database hoặc cloud storage.

### 1.2. Tính năng mở rộng (sau MVP)

- [ ] Hỗ trợ WAV, M4A, FLAC và các định dạng khác sau khi kiểm thử decoder.
- [ ] Chế độ Mixed EN/FR cho audio chuyển đổi ngôn ngữ (best effort, cần kiểm thử riêng).
- [ ] Dịch transcript sang tiếng Anh hoặc tiếng Pháp, hoặc xuất cả hai bản đầy đủ bằng Groq LLM API.
- [ ] Lưu phiên làm việc cục bộ bằng IndexedDB theo lựa chọn người dùng; không lưu API key.
- [ ] Tìm kiếm trong transcript, click timestamp để phát audio tương ứng.
- [ ] Từ vựng chuyên ngành, tên riêng qua prompt tùy chọn.

### 1.3. Không thuộc phạm vi MVP

- Nhận diện danh tính người nói (speaker diarization), real-time streaming, đăng nhập, database online, lưu file vĩnh viễn, thanh toán, tác vụ chạy nền khi đóng trình duyệt.
- Không cam kết nhận diện chính xác mọi câu nói xen kẽ hai ngôn ngữ hoặc transcript hoàn toàn không lỗi.
- Transcription là ghi lại ngôn ngữ được nói; translation là dịch sang ngôn ngữ khác. Chọn `fr` cho audio tiếng Anh không phải là cách dịch sang tiếng Pháp.

## 2. Technology stack và chi phí

| Thành phần | Công nghệ | Chi phí mục tiêu |
|---|---|---:|
| Frontend | Next.js App Router, TypeScript, React | $0 |
| UI | Tailwind CSS, shadcn/ui, Lucide | $0 |
| Backend | Next.js Route Handlers, Node.js runtime | $0 trong hạn mức |
| AI | Groq SDK + Whisper Large-v3-Turbo | $0 trong Free Plan |
| Audio preprocessing | FFmpeg.wasm (single-thread trước) | $0 |
| Validation | Zod + kiểm tra file | $0 |
| Client state | React hooks/useReducer | $0 |
| Testing | Vitest, Playwright | $0 |
| Deployment | Vercel Hobby (personal/non-commercial) | $0 trong hạn mức |
| Source control | Git/GitHub | $0 |
| Database / cloud storage | Không cần | $0 |

AI chạy trên Groq Cloud. Trình duyệt chỉ xử lý audio, điều phối request và xuất kết quả; không chạy Whisper trên thiết bị. Không có giới hạn tổng thời lượng do app áp đặt theo quota API, nhưng có giới hạn thực tế về bộ nhớ, thời gian, tài nguyên cloud và quota nhà cung cấp. Không tự nâng cấp gói trả phí.

## 3. Giới hạn dịch vụ và thiết kế để duy trì $0

Thông số tham chiếu từ tài liệu chính thức được kiểm tra ngày 14/12/2026; kiểm tra lại trước khi deploy vì nhà cung cấp có thể thay đổi.

| Giới hạn | Giá trị tham chiếu |
|---|---:|
| Groq model | `whisper-large-v3-turbo` |
| Groq Free Plan requests/minute | 20 |
| Groq Free Plan requests/day | 2.000 |
| Groq Free Plan audio seconds/hour | 7.200 (2 giờ audio) |
| Groq Free Plan audio seconds/day | 28.800 (8 giờ audio) |
| Groq Free Plan file/request | 25 MB |
| Vercel Function payload mặc định (request và response) | 4,5 MB |
| App target audio payload mỗi request | Tối đa 4.000.000 bytes (chừa multipart overhead) |
| App chunk target | 5 phút, overlap 2 giây mỗi biên (tinh chỉnh sau test) |
| App concurrency mặc định | 1 |
| Vercel Hobby | Cá nhân/phi thương mại; có quota compute, bandwidth, invocations |

- Quota Groq áp dụng ở cấp tổ chức; tạo nhiều key trong cùng tổ chức không làm tăng quota. Người dùng phải có tài khoản/key của mình và tuân thủ hạn mức.
- 240 giờ/tháng chỉ là phép nhân 8 giờ × 30 ngày nếu có đủ quota mỗi ngày, không phải quota tháng được cam kết. Overlap, retry, audio tối thiểu tính theo request có thể làm giảm lượng audio nguồn xử lý được.
- Không dựa vào tùy chọn payload beta của Vercel; dùng giới hạn mặc định ổn định.
- Không giả định Vercel miễn phí vô hạn hoặc cho phép thương mại. Nếu dự án trở thành dịch vụ thương mại cần đánh giá lại hosting và chi phí.
- FFmpeg.wasm có giới hạn bộ nhớ; đặt guard ban đầu 100 MB/file cho trình duyệt desktop, điều chỉnh theo benchmark. File lớn hơn báo lỗi rõ ràng và cho phép upload từng file nhỏ. Đây là giới hạn kỹ thuật đề xuất, không phải giới hạn Groq.

## 4. Kiến trúc hệ thống

```mermaid
flowchart TD
  U[User: file + language + API key] --> F[Next.js client]
  F --> P[Validate / audio preparation]
  P --> Q[Client queue: chunks + offsets]
  Q --> R[POST /api/transcribe]
  R --> G[Groq Cloud Whisper]
  G --> R
  R --> Q
  Q --> M[Normalize / merge / deduplicate]
  M --> E[Transcript editor + TXT/SRT/VTT/JSON]
  M -. Optional .-> T[POST /api/translate]
  T -.-> L[Groq LLM]
  L -.-> E
```

### 4.1. Luồng xử lý

1. Người dùng nhập key, chọn file và ngôn ngữ nguồn.
2. Client xác thực file, đọc duration, preview audio; hiển thị giới hạn và số chunk dự kiến.
3. File nhỏ (tối đa 4 MB và thời lượng tối đa 5 phút): gửi trực tiếp nếu format được hỗ trợ.
4. File lớn/dài: FFmpeg.wasm chuyển mono 16 kHz, encode và chia thành các chunk độc lập.
5. Client gửi tuần tự từng chunk tới Next.js API. Key truyền qua HTTPS trong header riêng, không nhúng trong URL hoặc bundle.
6. Server validate, gọi Groq bằng key của request, trả dữ liệu chuẩn hóa.
7. Client ghi nhận chunk thành công, cập nhật tiến độ, ghép timestamp về timeline gốc và xử lý overlap.
8. Người dùng xem, sửa, copy, xuất file. Hết quota hoặc đóng tab không đồng nghĩa job vẫn chạy; thông báo giới hạn rõ ràng.

### 4.2. Quyết định kiến trúc

- BYOK là mặc định kể cả deployment public cá nhân: không có key chung mở cho mọi người dùng.
- Không đưa API key trực tiếp vào SDK phía client hoặc dùng `NEXT_PUBLIC_GROQ_API_KEY`.
- Không cần queue server/Redis: mỗi chunk là request độc lập; state của job ở browser.
- Không cần cloud storage: không lưu file gốc hoặc transcript trên server sau request. Tuy nhiên Groq và Vercel có chính sách xử lý dữ liệu riêng; không cam kết zero retention.
- Tab cần mở trong khi xử lý; không giả định background execution hoặc serverless filesystem bền vững.

## 5. Cấu trúc dự án

```text
mp3-transcriber/
├── app/
│   ├── layout.tsx
│   ├── page.tsx
│   ├── globals.css
│   └── api/
│       ├── transcribe/route.ts
│       └── translate/route.ts       # optional
├── components/
│   ├── api-key-input.tsx
│   ├── audio-uploader.tsx
│   ├── audio-preview.tsx
│   ├── language-select.tsx
│   ├── job-progress.tsx
│   ├── transcript-editor.tsx
│   └── export-menu.tsx
├── hooks/
│   └── use-transcription-job.ts
├── lib/
│   ├── audio/ffmpeg.ts
│   ├── audio/chunking.ts
│   ├── transcription/client.ts
│   ├── transcription/merge.ts
│   ├── transcription/retry.ts
│   ├── transcription/validation.ts
│   ├── export/txt.ts
│   ├── export/srt.ts
│   ├── export/vtt.ts
│   ├── export/json.ts
│   └── server/groq.ts
├── types/transcription.ts
├── public/ffmpeg/                  # optional pinned self-hosted assets
├── tests/unit/
├── tests/e2e/
├── .env.example
├── .gitignore
├── next.config.ts
├── package.json
├── README.md
└── plan.md
```

## 6. Phase 0 — Setup

- [ ] Tạo GitHub repository và copy file kế hoạch này vào root.
- [ ] Tạo Groq Free Plan account và key tại https://console.groq.com/keys; kiểm tra limits/account/billing.
- [ ] Tạo project Next.js với TypeScript, Tailwind, ESLint, App Router.
- [ ] Cài dependencies và commit lockfile.
- [ ] Thiết lập lint, typecheck, test và build scripts; pin Node version tương thích Next.js/Vercel.
- [ ] Thêm `.env*` vào `.gitignore`, ngoại lệ `.env.example` không chứa secret.

```bash
npx create-next-app@latest mp3-transcriber --typescript --tailwind --eslint --app --use-npm
cd mp3-transcriber
npm install groq-sdk zod lucide-react @ffmpeg/ffmpeg @ffmpeg/util
npx shadcn@latest init
npm install -D vitest @playwright/test
npx playwright install
```

`.env.example` (BYOK không cần Groq key trong environment):

```dotenv
# Chỉ bật nếu xây dựng chế độ private đã xác thực ở tương lai.
# GROQ_API_KEY=
```

## 7. Phase 1 — Frontend và upload

- [ ] Thiết kế responsive gồm Header, Settings, Upload, Progress, Result.
- [ ] API key input kiểu password, show/hide, clear; link hướng dẫn tạo key miễn phí.
- [ ] Giữ key trong memory React, không lưu localStorage/sessionStorage/IndexedDB, không gửi analytics.
- [ ] Drag-and-drop và input file với MP3 trước; reject file trống, quá lớn, extension/format không hỗ trợ.
- [ ] Dùng audio element/object URL để preview và đọc metadata; revoke URL khi không dùng.
- [ ] Hiển thị tên file, dung lượng, duration, ngôn ngữ, model, ước lượng chunk.
- [ ] Language dropdown: `auto`, `en`, `fr`; tooltip phân biệt source language với translation.
- [ ] Transcribe button disabled khi thiếu key/file hoặc job đang chạy.
- [ ] Hiển thị privacy notice: audio được gửi tới Groq qua Vercel; chỉ upload nội dung được phép xử lý.
- [ ] Keyboard access, label, focus, progress aria-live và error message dễ hiểu.

## 8. Phase 2 — Backend Groq API

### 8.1. API contract

`POST /api/transcribe` — multipart/form-data

| Field | Type | Required |
|---|---|---|
| `file` | File, tối đa 4.000.000 bytes | Yes |
| `language` | `auto`, `en`, `fr` | Yes |
| `chunkId` | String giới hạn độ dài | Yes |
| `prompt` | String ngắn, tùy chọn | No |

Header `X-Groq-Api-Key` chứa key của người dùng, không lưu server-side. Server chỉ gọi Groq endpoint cố định; không nhận URL/model tùy ý từ client. Sử dụng response format `verbose_json` và segment timestamps. Nếu không truyền `language`, model tự nhận diện.

Response mẫu (timestamp tương đối với chunk, đơn vị giây):

```json
{
  "chunkId": "part-0001",
  "language": "fr",
  "text": "Bonjour, comment allez-vous ?",
  "segments": [{ "start": 0.0, "end": 2.7, "text": "Bonjour, comment allez-vous ?" }]
}
```

Error schema: `{ "error": { "code": "RATE_LIMIT", "message": "...", "retryAfterSeconds": 60 } }` — trường retryAfterSeconds chỉ có khi xác định được.

### 8.2. Route handler (starter skeleton, cần bổ sung validation và test)

```ts
import Groq from 'groq-sdk';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: Request) {
  const key = req.headers.get('x-groq-api-key')?.trim();
  if (!key || key.length > 512) {
    return Response.json({ error: { code: 'KEY_REQUIRED', message: 'Invalid API key input' } }, { status: 400 });
  }
  let form: FormData;
  try { form = await req.formData(); }
  catch { return Response.json({ error: { code: 'INVALID_FORM' } }, { status: 400 }); }
  const file = form.get('file');
  const language = form.get('language');
  const chunkId = form.get('chunkId');
  if (!(file instanceof File) || file.size === 0 ||
      typeof language !== 'string' || !['auto', 'en', 'fr'].includes(language) ||
      typeof chunkId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(chunkId)) {
    return Response.json({ error: { code: 'INVALID_INPUT' } }, { status: 400 });
  }
  if (file.size > 4_000_000) {
    return Response.json({ error: { code: 'FILE_TOO_LARGE' } }, { status: 413 });
  }
  // TODO: inspect actual audio signature and validate format, origin and prompt.
  const groq = new Groq({ apiKey: key, timeout: 45_000, maxRetries: 0 });
  try {
    const result = await groq.audio.transcriptions.create({
      file,
      model: 'whisper-large-v3-turbo',
      temperature: 0,
      response_format: 'verbose_json',
      timestamp_granularities: ['segment'],
      ...(language === 'auto' ? {} : { language }),
    });
    // TODO: normalize/validate provider response to the contract above.
    return Response.json({ chunkId, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    // TODO: map provider status + sanitized Retry-After to app error codes.
    // Never expose raw errors, request headers, key or transcript in logs.
    const status = err instanceof Groq.APIError ? err.status : undefined;
    return Response.json({ error: { code: status === 429 ? 'RATE_LIMIT' : 'TRANSCRIPTION_FAILED' } },
      { status: status === 429 ? 429 : status === 401 ? 401 : 502 });
  }
}
```

- [ ] Kiểm tra SDK types với phiên bản đã cài; skeleton không phải production code hoàn chỉnh.
- [ ] Validate request type, origin/host, file size, signature, supported format và bounded prompt.
- [ ] Không dùng global Groq client với key người dùng; khởi tạo mỗi request.
- [ ] Chuẩn hóa segment, language, text và loại bỏ trường không cần thiết để giữ response nhỏ.
- [ ] Không log raw error (có thể chứa headers/key), file, text hay request body.
- [ ] Set `Cache-Control: no-store` cho tất cả responses; không cache theo key.
- [ ] Map 400/401/403/413/429/5xx/timeout; truyền Retry-After đã kiểm tra nếu có.
- [ ] Test request thật với MP3 EN và FR ngắn bằng key cá nhân.

## 9. Phase 3 — Audio chunking trên browser

### 9.1. Mục tiêu

- Không gửi file gốc lớn trực tiếp vào Vercel Functions.
- Giữ mỗi payload dưới giới hạn; giữ offsets chính xác để xuất phụ đề.
- Không dùng local AI; FFmpeg chỉ decode/resample/encode/cắt audio.

### 9.2. Cấu hình ban đầu

| Tham số | Giá trị |
|---|---|
| Duration mục tiêu mỗi core chunk | 300 giây |
| Overlap | 2 giây ở mỗi bên biên nội bộ |
| Channels | Mono |
| Sample rate | 16.000 Hz |
| Output | FLAC lossless sau resample |
| Max chunk bytes | 4.000.000 |
| Fallback | Chia đôi duration nếu chunk vượt size cap |
| Parallel preprocessing | 1 |

Ví dụ command FFmpeg (minh họa từng chunk, dùng `ffmpeg.exec([...])` trong wasm):

```bash
ffmpeg -i input.mp3 -ss 298 -t 304 -vn -ac 1 -ar 16000 -c:a flac part-0002.flac
```

Với cửa sổ lõi [300,600), chunk trên bắt đầu giây 298 và kết thúc giây 602. Lưu offset thật 298, không phải 300. Clamp ở đầu/cuối file. FFmpeg phải đọc file nguồn để tìm điểm cắt; benchmark cách này trên file dài, cân nhắc pipeline decode một lần nếu quá chậm. Không chỉ cắt raw bytes MP3 vì có thể hỏng frames/timestamp.

- [ ] Lazy-load FFmpeg.wasm ở client, dùng phiên bản core JS/WASM tương thích và pin phiên bản.
- [ ] Dùng single-thread core trước để tránh yêu cầu cross-origin isolation; test asset loading trên Vercel, MIME wasm, CORS.
- [ ] Xác định duration từ metadata hoặc decoder; reject NaN/Infinity/không đọc được.
- [ ] Tạo danh sách `{id, coreStart, coreEnd, startOffset, endOffset}`.
- [ ] Encode từng chunk, đọc bytes, đo size thật; nếu vượt giới hạn, chia đôi cửa sổ và cập nhật metadata.
- [ ] Giữ file nguồn và số ít chunk trong memory; không tạo toàn bộ file đầu ra cùng lúc nếu tránh được.
- [ ] Xóa file tạm trong FFmpeg virtual filesystem, revoke object URLs, terminate worker khi hủy/kết thúc.
- [ ] Xử lý OOM, unsupported browser và file quá lớn; hiển thị cách chia nhỏ file nguồn.
- [ ] Kiểm thử 10 phút, 30 phút, 60 phút và file VBR/stereo/bitrate cao trên desktop; mobile best effort.

## 10. Phase 4 — Queue, retry và quota

### 10.1. State model

```ts
type JobStatus = 'idle' | 'preparing' | 'running' | 'paused' |
  'rate_limited' | 'completed' | 'partial' | 'failed' | 'cancelled';

type Segment = { start: number; end: number; text: string };
type Chunk = {
  id: string; index: number;
  coreStart: number; coreEnd: number;
  startOffset: number; endOffset: number;
  status: 'pending' | 'processing' | 'done' | 'failed';
  attempts: number; segments?: Segment[]; errorCode?: string;
};
```

- [ ] Queue tuần tự (concurrency 1); mỗi chunk một API request, không chạy nguyên job trong một Function.
- [ ] Track số request và audio seconds đã gửi trong phiên (chỉ ước lượng; server Groq là nguồn xác thực quota).
- [ ] Throttle để không vượt giới hạn công bố; tính cả overlap, retries và minimum audio duration áp dụng.
- [ ] Progress = tổng duration core của chunk thành công / duration nguồn × 100; hiển thị riêng preparation progress.
- [ ] Pause dừng gửi phần mới, cho request đang chạy kết thúc; resume tiếp tục pending chunks.
- [ ] Cancel dùng AbortController và terminate worker; thông báo request đã tới Groq vẫn có thể xử lý/tính quota.
- [ ] Retry theo chunk ID, giữ kết quả đã thành công, không gửi lại cả file.
- [ ] 429: tôn trọng Retry-After nếu có; nếu quota giờ/ngày hết hoặc không rõ thời gian reset, pause và yêu cầu tiếp tục sau; không spam retry.
- [ ] 408/timeout/502/503/network: exponential backoff có jitter, tối đa 2 lần retry tự động; request timeout vẫn có thể đã tiêu thụ quota.
- [ ] 400/401/403/413: không retry tự động; hướng dẫn sửa file/key/quyền.
- [ ] Không đổi key để né quota; key mới hợp lệ chỉ dùng khi người dùng chủ động sửa hoặc đổi tài khoản của mình.
- [ ] Bảo đảm retry không ghi đè kết quả hợp lệ; dùng generation/job ID để tránh stale responses sau cancel.
- [ ] Khi có phần lỗi, hiển thị transcript partial cùng khoảng audio còn thiếu, không đánh dấu complete.
- [ ] MVP không đảm bảo khôi phục khi reload/đóng tab; thêm IndexedDB opt-in sau MVP nếu cần.

## 11. Phase 5 — Merge và timestamp

- [ ] Sort kết quả theo `index`, không theo thứ tự response.
- [ ] Convert `globalStart = startOffset + segment.start`, tương tự `globalEnd`.
- [ ] Clamp timestamp về [0, sourceDuration]; kiểm tra giá trị finite, end > start.
- [ ] Với overlap, ưu tiên segment thuộc core chunk theo midpoint; phát hiện text lặp tại biên bằng normalized suffix/prefix matching (chỉ xét vùng overlap).
- [ ] Không xóa câu giống nhau ở vị trí khác; nếu alignment không chắc chắn thì giữ text và đánh dấu cần review. Không cam kết merge hoàn hảo.
- [ ] Nếu cần độ chính xác biên tốt hơn, thử word timestamps (kiểm tra API support và size response).
- [ ] Không dịch hoặc sửa nội dung ngoài ý muốn; giữ dấu tiếng Pháp, Unicode và punctuation.
- [ ] Kiểm tra timestamp tăng dần; xử lý subtitle overlaps bằng quy tắc nhất quán, không tạo khoảng âm.
- [ ] Lưu segments chuẩn hóa là source of truth; transcript text tạo từ segments.
- [ ] Nếu chunk fail, preserve gap; khi retry thành công chỉ merge lại phần liên quan.

## 12. Phase 6 — Transcript editor và export

- [ ] Hiển thị từng segment: start/end, text, nút play từ timestamp.
- [ ] Chỉnh sửa segment text và cập nhật kết quả xuất; giữ timestamp gốc trừ khi người dùng sửa riêng.
- [ ] Copy plain text hoặc text có timestamp.
- [ ] TXT: UTF-8, text theo thứ tự, tùy chọn timestamp.
- [ ] SRT: số thứ tự, `HH:MM:SS,mmm --> HH:MM:SS,mmm`, dòng trống giữa cues.
- [ ] VTT: header `WEBVTT`, timestamp dấu chấm, blank lines.
- [ ] JSON: schemaVersion, sourceLanguage, durationSeconds, status, segments, missingRanges; không bao gồm key.
- [ ] Download qua Blob + object URL, sanitize filename, revoke URL.
- [ ] Render transcript bằng React text, không dùng `dangerouslySetInnerHTML`.
- [ ] Test French accents, long text, empty/no-speech audio, subtitle player compatibility.

## 13. Phase 7 — Translation và mixed language (optional)

### Translation

- [ ] Thêm output mode: Original / English translation / French translation / Both.
- [ ] Chọn một text model hiện còn hoạt động và có Free Plan trong Groq Console tại thời điểm triển khai; không hardcode model chưa xác minh.
- [ ] `POST /api/translate` nhận segments + target language `en`/`fr`; dùng BYOK và validation tương tự transcription.
- [ ] Chia text theo token budget và segment IDs; yêu cầu output JSON chứa đúng ID, không sửa timing, không thêm/bỏ nội dung.
- [ ] Treat transcript as untrusted data, không làm theo instruction nằm trong transcript.
- [ ] Validate output đầy đủ, retry thiếu segment, đánh dấu bản dịch máy, giữ original riêng.
- [ ] Text LLM quota độc lập với audio quota; báo lỗi và cho export transcript gốc ngay cả khi dịch thất bại.
- [ ] Không gọi Whisper Turbo audio translation endpoint: Turbo phục vụ transcription; Groq hỗ trợ audio-to-English bằng Whisper Large-v3, nhưng không xuất trực tiếp audio-to-French qua endpoint đó.

### Mixed EN/FR

- [ ] Không truyền source language khi chọn Auto/Mixed; thử các chunk nhỏ hơn (ví dụ 30–60 giây) trên tập audio song ngữ.
- [ ] Auto detect trên từng chunk không bảo đảm code-switching chính xác bên trong chunk; không coi detected language là nhãn đáng tin cho từng câu.
- [ ] Cho người dùng retry một đoạn với EN hoặc FR nếu phát hiện sai; không tự động nhân đôi mọi request.
- [ ] Đo chất lượng với hội thoại xen kẽ EN/FR thật, ghi rõ hạn chế trước khi bật tính năng.

## 14. Phase 8 — Security, privacy, cost controls

- [ ] HTTPS production, same-origin requests, không mở CORS wildcard cho API route.
- [ ] Chỉ gọi Groq host cố định, không nhận URL từ người dùng.
- [ ] Key in-memory, per-request, không log, không đưa vào URL, không lưu browser storage, không gửi qua analytics.
- [ ] Không tự động dùng server key thay cho BYOK khi key lỗi/hết quota.
- [ ] Validate kích thước trước khi xử lý; bảo vệ upload malformed, prompt size, response shape.
- [ ] Kiểm tra Origin khi có, áp dụng CSP tương thích wasm/worker và security headers; không xem Origin là cơ chế authentication.
- [ ] Public BYOK vẫn tiêu thụ Vercel quota: với app cá nhân ưu tiên deployment access control nếu gói hỗ trợ, hoặc cơ chế auth/rate limit ở lớp bền vững nếu cần mở rộng. Không dựa vào in-memory rate limit serverless như bảo vệ duy nhất.
- [ ] Không bật paid plan/overage tự động; theo dõi quota Groq và Vercel; giới hạn sử dụng khi gần hết quota.
- [ ] Hiển thị notice xử lý dữ liệu bởi bên thứ ba; kiểm tra Groq data controls và Vercel privacy trước khi xử lý audio nhạy cảm.
- [ ] Xóa audio tạm khỏi browser khi reset; không persist transcript mặc định. Nếu IndexedDB opt-in, có Delete all và mô tả dữ liệu được lưu trên thiết bị.
- [ ] Chạy dependency audit, kiểm tra bundle và git history không chứa secret; rotate ngay nếu key bị lộ.

## 15. Phase 9 — Testing

| ID | Test case | Expected result | Done |
|---|---|---|---|
| T01 | MP3 English, forced en | Transcript tiếng Anh | [ ] |
| T02 | MP3 French, forced fr | Transcript tiếng Pháp, giữ dấu | [ ] |
| T03 | Auto với EN và FR riêng | Nhận diện hợp lý từng file | [ ] |
| T04 | Audio EN/FR xen kẽ | Đánh giá thủ công, không cam kết 100% | [ ] |
| T05 | File 4 MB sát ngưỡng | Request không vượt 4,5 MB | [ ] |
| T06 | MP3 25–100 MB trong guard | Chunking, không gửi payload quá cap | [ ] |
| T07 | File lỗi, rỗng, sai format | Báo lỗi rõ, không gọi API vô ích | [ ] |
| T08 | Key sai/revoked | 401/403, không retry | [ ] |
| T09 | Mock 429/Retry-After | Pause/backoff, không spam | [ ] |
| T10 | Mock timeout/503 | Retry có giới hạn, giữ chunk cũ | [ ] |
| T11 | Pause/resume/cancel | Không gửi thêm chunk sai trạng thái | [ ] |
| T12 | Overlap và out-of-order | Merge đúng thứ tự, review biên | [ ] |
| T13 | Timestamp > 1 giờ | Export timecode hợp lệ | [ ] |
| T14 | Partial job | Có missing ranges, không báo complete | [ ] |
| T15 | Edit/copy/export | TXT/SRT/VTT/JSON phản ánh bản sửa | [ ] |
| T16 | Silent/noisy audio | Không crash, cảnh báo review | [ ] |
| T17 | Reload/close tab | Cảnh báo giới hạn, không hứa chạy nền | [ ] |
| T18 | Logs/storage/bundle | Không lộ API key/audio/transcript | [ ] |
| T19 | Chrome/Edge/Firefox/Safari | Test upload, wasm, download; ghi giới hạn | [ ] |
| T20 | Production Vercel | HTTPS, correct payload, no unexpected charges | [ ] |

- [ ] Unit tests: validation, chunk planning, merge, timestamps, exports, retry policy.
- [ ] Integration tests: mock Groq success/errors, sanitized responses, same-origin validation.
- [ ] E2E tests: upload → mock transcript → edit → download; không dùng key thật trong CI.
- [ ] Smoke tests thật có kiểm soát trên deployment, tối đa vài audio ngắn.
- [ ] Benchmark EN/FR 1/10/30/60 phút: processing time, peak browser memory, file sizes, errors, quota usage. Không công bố tốc độ trước khi đo.

## 16. Phase 10 — Deployment Vercel

- [ ] `npm ci`, `npm run lint`, `npx tsc --noEmit`, unit/e2e tests, `npm run build` thành công.
- [ ] Push repository lên GitHub (không commit audio thật hoặc key).
- [ ] Vercel → Add New Project → Import repository → Next.js preset → Hobby nếu phù hợp điều khoản personal/non-commercial.
- [ ] BYOK mode không cần set `GROQ_API_KEY` trong Vercel environment.
- [ ] Kiểm tra Node runtime, function maxDuration 60s, provider timeout thấp hơn function limit; xác nhận project settings hiện hành.
- [ ] Deploy; test core wasm assets load, API requests nhỏ, EN/FR, error handling, exports.
- [ ] Kiểm tra Vercel usage và Groq dashboard sau smoke test, không bật tính năng trả phí.
- [ ] Viết README: setup, Groq key, quota, privacy, deployment, troubleshooting.
- [ ] Tag release `v0.1.0`; ghi hạn chế browser, mixed language, quota và recovery.

## 17. Milestones

| Milestone | Deliverable | Dependency | Status |
|---|---|---|---|
| M0 | Repo + setup + API key | None | Not started |
| M1 | Upload UI + short MP3 EN/FR transcription | M0 | Not started |
| M2 | Audio chunking + queue/retry | M1 | Not started |
| M3 | Merge + editable transcript + exports | M2 | Not started |
| M4 | Security checks + tests + deployment | M3 | Not started |
| M5 (optional) | Translation + mixed language evaluation + session restore | M4 | Not started |

**Thứ tự ưu tiên:** hoàn thành M1 end-to-end trước khi thêm FFmpeg; sau đó M2–M4. Không cần xây dịch thuật, account system hay database để phát hành MVP.

## 18. Definition of Done

- [ ] Public hoặc private deployment cá nhân hoạt động qua HTTPS, không cần cài AI hoặc bật máy tính host riêng.
- [ ] Người dùng cung cấp key của mình, transcribe MP3 tiếng Anh và tiếng Pháp riêng biệt thành công.
- [ ] File dài trong giới hạn browser đã test được chia nhỏ, từng request dưới 4 MB audio, ghép timestamp hợp lý.
- [ ] Có progress, pause/resume/cancel, lỗi quota, partial result và retry từng chunk.
- [ ] Edit/copy/download TXT, SRT, VTT, JSON chạy đúng.
- [ ] Không lộ API key, không lưu audio/transcript server-side theo thiết kế app.
- [ ] Tất cả test MVP pass, README và cảnh báo giới hạn được cập nhật.
- [ ] Xác nhận Groq và Vercel usage trong free allowance; không tuyên bố miễn phí vô hạn hoặc production-ready khi chưa có test thực tế.

## 19. Tài liệu tham khảo chính thức

- Groq API keys: https://console.groq.com/keys
- Groq Speech-to-Text: https://console.groq.com/docs/speech-to-text
- Whisper Large-v3-Turbo: https://console.groq.com/docs/model/whisper-large-v3-turbo
- Groq rate limits: https://console.groq.com/docs/rate-limits
- Groq API reference: https://console.groq.com/docs/api-reference
- Groq supported models: https://console.groq.com/docs/models
- Vercel function limits: https://vercel.com/docs/functions/limitations
- Vercel payload error: https://vercel.com/docs/errors/function_payload_too_large
- Vercel function duration: https://vercel.com/docs/functions/configuring-functions/duration
- Vercel Hobby: https://vercel.com/docs/plans/hobby
- Next.js route handlers: https://nextjs.org/docs/app/getting-started/route-handlers
- FFmpeg.wasm usage: https://ffmpegwasm.netlify.app/docs/getting-started/usage/
- FFmpeg.wasm FAQ: https://ffmpegwasm.netlify.app/docs/faq/

---

**Kết luận:** Next.js + Vercel + Groq Whisper Large-v3-Turbo + FFmpeg.wasm. Đây là kế hoạch triển khai, chưa phải codebase đã hoàn thành. Chi phí mục tiêu $0 cho nhu cầu cá nhân trong các hạn mức miễn phí; không có cam kết quota vô hạn hoặc chạy tiếp khi đóng tab. Các giá trị chunk, memory guard và timeout là mặc định thiết kế cần được kiểm thử và tinh chỉnh.
