/**
 * Serialize API calls with a minimum wall-clock gap between completions.
 */
export class RequestGate {
  private chain: Promise<unknown> = Promise.resolve();
  private lastEnd = 0;

  constructor(private readonly minIntervalMs: number) {}

  async schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const startWait = Date.now();
      const wait = Math.max(0, this.minIntervalMs - (startWait - this.lastEnd));
      if (wait > 0) await sleep(wait);
      try {
        return await fn();
      } finally {
        this.lastEnd = Date.now();
      }
    };

    const next = this.chain.then(run, run);
    this.chain = next.then(() => undefined, () => undefined);
    return next as Promise<T>;
  }
}

export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRetryAfterMs(header: string | null | undefined, nowMs: number): number | null {
  if (header == null || header === '') return null;
  const sec = Number(header);
  if (!Number.isNaN(sec) && sec >= 0) return sec * 1000;
  const d = Date.parse(header);
  if (!Number.isNaN(d)) return Math.max(0, d - nowMs);
  return null;
}

export function computeBackoffMs(
  attempt: number,
  baseMs: number,
  maxMs: number,
  jitterRatio = 0.2,
): number {
  const exp = Math.min(maxMs, baseMs * 2 ** attempt);
  const jitter = exp * jitterRatio * Math.random();
  return Math.floor(Math.min(maxMs, exp + jitter));
}
