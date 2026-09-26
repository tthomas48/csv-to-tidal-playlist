import type { Setlist, SetlistFmArtist } from './setlistfm/client.js';
import { songMatchKey } from './setlistMatch.js';

export type RankedSong = {
  /** Song name as written in the most recent show that played it. */
  name: string;
  key: string;
  /** Number of shows (in the window) that played it; reprises count once. */
  plays: number;
  /** Index of the most recent show that played it (0 = newest). */
  latestShowIndex: number;
  /** Position within that show's performed songs. */
  latestPosition: number;
  coverArtist?: string;
};

function normalizeArtistName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

/**
 * Exact (case-insensitive, whitespace-collapsed) name match only: TIDAL artist name first, then
 * the CSV cell. Returns `null` rather than guessing when neither matches.
 */
export function pickSetlistArtist(
  tidalArtistName: string,
  csvQuery: string,
  candidates: SetlistFmArtist[],
): SetlistFmArtist | null {
  for (const wanted of [tidalArtistName, csvQuery]) {
    const w = normalizeArtistName(wanted);
    if (!w) continue;
    const hit = candidates.find((c) => normalizeArtistName(c.name) === w);
    if (hit) return hit;
  }
  return null;
}

/** `dd-MM-yyyy` → epoch ms, or `null` if unparseable. */
export function parseSetlistDate(d: string): number | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(d.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return Number.isFinite(ms) ? ms : null;
}

/** Performed (non-tape) songs; empty when the setlist hasn't been filled in yet. */
export function performedSongs(setlist: Setlist): Setlist['songs'] {
  return setlist.songs.filter((s) => !s.tape);
}

/**
 * Newest-first setlists that have at least one performed song, capped at `maxShows`.
 * Sorted by event date descending (API order breaks ties / undated rows).
 */
export function recentNonEmptySetlists(setlists: Setlist[], maxShows: number): Setlist[] {
  return setlists
    .map((s, idx) => ({ s, idx, ms: parseSetlistDate(s.eventDate) ?? -Infinity }))
    .filter(({ s }) => performedSongs(s).length > 0)
    .sort((a, b) => b.ms - a.ms || a.idx - b.idx)
    .slice(0, Math.max(0, maxShows))
    .map(({ s }) => s);
}

/**
 * Ranks songs across the last `maxShows` non-empty setlists: most shows played first, then the
 * song seen in the most recent show, then its position in that show. Tape songs are excluded.
 */
export function rankSetlistSongs(setlists: Setlist[], maxShows: number): RankedSong[] {
  const shows = recentNonEmptySetlists(setlists, maxShows);
  const byKey = new Map<string, RankedSong>();
  shows.forEach((show, showIndex) => {
    const seenInShow = new Set<string>();
    performedSongs(show).forEach((song, position) => {
      const key = songMatchKey(song.name);
      if (!key || seenInShow.has(key)) return;
      seenInShow.add(key);
      const existing = byKey.get(key);
      if (existing) {
        existing.plays += 1;
        return;
      }
      byKey.set(key, {
        name: song.name,
        key,
        plays: 1,
        latestShowIndex: showIndex,
        latestPosition: position,
        ...(song.coverArtist ? { coverArtist: song.coverArtist } : {}),
      });
    });
  });
  return [...byKey.values()].sort(
    (a, b) =>
      b.plays - a.plays ||
      a.latestShowIndex - b.latestShowIndex ||
      a.latestPosition - b.latestPosition,
  );
}
