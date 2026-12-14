export const MAX_AUTO_RETRIES = 2;
export const MIN_BILLED_AUDIO_SECONDS = 10;

const minute = 60_000;
const hour = minute * 60;
const day = hour * 24;

export type Usage = { time: number; audioSeconds: number };

export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const input = value.trim();
  const dateLike = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(input);
  const seconds = /^\d+$/.test(input) ? Number(input) : dateLike ? Math.max(0, Math.ceil((Date.parse(input) - now) / 1000)) : NaN;
  return Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 7 * 86_400 ? seconds : undefined;
}

export function isRetryable(status: number) {
  return status === 0 || status === 408 || status === 502 || status === 503;
}

export function retryDelay(attempt: number, random = Math.random()) {
  return Math.round(1_000 * 2 ** attempt * (0.75 + random * 0.5));
}

export function billedAudio(duration: number) {
  return Math.max(MIN_BILLED_AUDIO_SECONDS, Math.ceil(duration));
}

export function localQuotaWait(history: Usage[], nextSeconds: number, now: number) {
  let wait = 0;
  for (const { interval, cap, audio } of [
    { interval: minute, cap: 20, audio: false },
    { interval: day, cap: 2_000, audio: false },
    { interval: hour, cap: 7_200, audio: true },
    { interval: day, cap: 28_800, audio: true },
  ]) {
    const recent = history.filter((request) => now - request.time < interval);
    const amount = (request: Usage) => audio ? request.audioSeconds : 1;
    let total = recent.reduce((sum, request) => sum + amount(request), audio ? nextSeconds : 1);
    for (const request of recent) {
      if (total <= cap) break;
      total -= amount(request);
      wait = Math.max(wait, request.time + interval - now);
    }
  }
  return wait;
}

export function abortableDelay(milliseconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}
