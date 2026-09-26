import { RequestGate, computeBackoffMs, parseRetryAfterMs, sleep } from './rateLimit.js';

export type HttpTextResponse = {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
};

export type RetryOptions = {
  gate: RequestGate;
  fetchImpl: typeof fetch;
  /** Retries after the first attempt (default 6). */
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
};

export function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

/**
 * Fetch through `gate`, retrying 429 / 5xx with `Retry-After` or exponential backoff + jitter,
 * and network errors (DNS failures, resets) with backoff; the last network error is rethrown.
 * Each attempt is scheduled on the gate separately so a retry never waits behind itself.
 * Returns the final response (possibly still non-ok); callers decide how to surface errors.
 */
export async function fetchTextWithRetry(
  url: string,
  init: RequestInit,
  opts: RetryOptions,
): Promise<HttpTextResponse> {
  const maxRetries = opts.maxRetries ?? 6;
  const baseMs = opts.baseBackoffMs ?? 500;
  const maxMs = opts.maxBackoffMs ?? 30_000;
  for (let attempt = 0; ; attempt++) {
    let res: HttpTextResponse;
    try {
      res = await opts.gate.schedule(async () => {
        const r = await opts.fetchImpl(url, init);
        return { status: r.status, ok: r.ok, headers: r.headers, text: await r.text() };
      });
    } catch (e) {
      if (attempt >= maxRetries) throw e;
      await sleep(computeBackoffMs(attempt, baseMs, maxMs));
      continue;
    }
    if (!isRetryableStatus(res.status) || attempt >= maxRetries) return res;
    const ra = parseRetryAfterMs(res.headers.get('retry-after'), Date.now());
    await sleep(ra ?? computeBackoffMs(attempt, baseMs, maxMs));
  }
}
