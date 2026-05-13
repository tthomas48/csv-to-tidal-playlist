import type { ArtistSummary } from './tidal/client.js';

/** Minimum popularity (0–1 from TIDAL) to prefer an exact-name match as the default list cursor. */
export const DEFAULT_CURSOR_MIN_POPULARITY = 0.6;

export function normalizeArtistNameForMatch(s: string): string {
  return s.trim().toLowerCase();
}

/**
 * Index into the candidate list (same order as search) for ink-select-input `initialIndex`.
 * Picks an **exact** name match (case-insensitive trimmed) with popularity >= `minPopularity`;
 * if several qualify, the highest popularity wins. Otherwise returns 0.
 */
export function findDefaultArtistListIndex(
  query: string,
  artists: ArtistSummary[],
  minPopularity: number = DEFAULT_CURSOR_MIN_POPULARITY,
): number {
  const q = normalizeArtistNameForMatch(query);
  let bestIdx = 0;
  let bestPop = -1;
  for (let i = 0; i < artists.length; i++) {
    const a = artists[i]!;
    if (normalizeArtistNameForMatch(a.name) !== q) continue;
    const p = a.popularity;
    if (p == null || p < minPopularity) continue;
    if (p > bestPop) {
      bestPop = p;
      bestIdx = i;
    }
  }
  return bestPop >= minPopularity ? bestIdx : 0;
}
