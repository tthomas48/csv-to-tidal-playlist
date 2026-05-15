import { webcrypto } from 'node:crypto';

/** Uniform in [0, 1) from crypto. */
export function createCryptoRng(): () => number {
  return () => {
    const u = new Uint32Array(1);
    webcrypto.getRandomValues(u);
    return u[0]! * 2 ** -32;
  };
}

/**
 * Random subset of size `k` without replacement. If `items.length <= k`, returns a shuffled
 * copy of all items. `rng` must return uniform [0, 1).
 */
export function sampleUnique<T>(items: T[], k: number, rng: () => number): T[] {
  if (k <= 0 || items.length === 0) return [];
  const copy = [...items];
  const n = copy.length;
  const take = Math.min(k, n);
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(rng() * (n - i));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy.slice(0, take);
}
