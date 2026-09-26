import type { TrackSummary } from './tidal/client.js';
import { canonicalTrackTitle } from './trackDedupe.js';

const VERSION_DASH_SUFFIX =
  /\s+-\s+[^-]*\b(remaster(ed)?|live|version|edit|mono|stereo|demo|acoustic|single|radio)\b[^-]*$/i;

/**
 * Looser key than `canonicalTrackTitle` for matching fan-entered setlist song names to catalog
 * titles: also drops ` - Remastered 2011` style suffixes, diacritics, apostrophes/quotes and other
 * punctuation, and treats `&` as `and`.
 */
export function songMatchKey(title: string): string {
  let s = title.replace(VERSION_DASH_SUFFIX, '');
  s = canonicalTrackTitle(s);
  s = s.normalize('NFKD').replace(/\p{M}/gu, '');
  s = s.replace(/['’‘`´"“”]/g, '');
  s = s.replace(/&/g, ' and ');
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return s.trim().replace(/\s+/g, ' ');
}

/** First track (in the given order) whose `songMatchKey` equals `key`. */
export function findTrackForKey(key: string, tracks: TrackSummary[]): TrackSummary | undefined {
  return tracks.find((t) => songMatchKey(t.title) === key);
}

export type SongMatchResult<S extends { key: string }> = {
  matched: Array<{ song: S; track: TrackSummary }>;
  unmatched: S[];
};

/**
 * Walks `ranked` in order, matching each song to the first catalog track with the same key,
 * until `limit` distinct tracks are matched. Songs past the limit are not reported as unmatched.
 */
export function matchSongsToTracks<S extends { key: string }>(
  ranked: S[],
  catalog: TrackSummary[],
  limit: number,
): SongMatchResult<S> {
  const firstByKey = new Map<string, TrackSummary>();
  for (const t of catalog) {
    const k = songMatchKey(t.title);
    if (k && !firstByKey.has(k)) firstByKey.set(k, t);
  }
  const matched: SongMatchResult<S>['matched'] = [];
  const unmatched: S[] = [];
  const usedIds = new Set<string>();
  for (const song of ranked) {
    if (matched.length >= limit) break;
    const track = firstByKey.get(song.key);
    if (track && !usedIds.has(track.id)) {
      usedIds.add(track.id);
      matched.push({ song, track });
    } else if (!track) {
      unmatched.push(song);
    }
  }
  return { matched, unmatched };
}
