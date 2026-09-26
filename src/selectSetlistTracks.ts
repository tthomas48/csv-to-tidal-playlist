import { createCryptoRng } from './randomSample.js';
import { selectTracksForArtistRow } from './selectRowTracks.js';
import type { SetlistFmClient } from './setlistfm/client.js';
import { findTrackForKey, matchSongsToTracks, songMatchKey } from './setlistMatch.js';
import {
  pickSetlistArtist,
  rankSetlistSongs,
  recentNonEmptySetlists,
  type RankedSong,
} from './setlistRanking.js';
import { TidalApiError, type TidalClient, type TrackSummary } from './tidal/client.js';

export const ROW_TRACK_LIMIT = 5;
/** Max catalog tracks (paged, 20 per TIDAL page) used as the primary match pool. */
export const SETLIST_CATALOG_SIZE = 100;
/** Max per-song TIDAL searches for setlist songs missing from the catalog page. */
export const MAX_SETLIST_SEARCHES = 5;
const SETLISTS_PER_PAGE = 20;

export type SetlistSelectDeps = {
  tidal: TidalClient;
  setlistFm: SetlistFmClient;
  rng?: () => number;
};

export type SetlistSelectRow = {
  artistId: string;
  artistName: string;
  query: string;
  rawTopFive: TrackSummary[];
  /** How many recent non-empty shows to rank across. */
  shows: number;
};

type SetlistPick = { tracks: TrackSummary[]; showCount: number; note?: string };

async function findSetlistArtist(setlistFm: SetlistFmClient, artistName: string, query: string) {
  const byName = await setlistFm.searchArtists(artistName);
  const hit = pickSetlistArtist(artistName, query, byName);
  if (hit || query.trim().toLowerCase() === artistName.trim().toLowerCase()) return hit;
  return pickSetlistArtist(artistName, query, await setlistFm.searchArtists(query));
}

async function rankedSongsForArtist(
  setlistFm: SetlistFmClient,
  mbid: string,
  shows: number,
): Promise<{ ranked: RankedSong[]; showCount: number }> {
  let setlists = await setlistFm.getArtistSetlists(mbid, 1);
  if (recentNonEmptySetlists(setlists, shows).length < shows && setlists.length >= SETLISTS_PER_PAGE) {
    setlists = setlists.concat(await setlistFm.getArtistSetlists(mbid, 2));
  }
  return {
    ranked: rankSetlistSongs(setlists, shows),
    showCount: recentNonEmptySetlists(setlists, shows).length,
  };
}

/** Ranked setlist songs → TIDAL tracks (catalog first, then a bounded artist-filtered search). */
async function pickSetlistTracks(deps: SetlistSelectDeps, row: SetlistSelectRow): Promise<SetlistPick> {
  const artist = await findSetlistArtist(deps.setlistFm, row.artistName, row.query);
  if (!artist) return { tracks: [], showCount: 0, note: 'no exact setlist.fm artist match' };

  const { ranked, showCount } = await rankedSongsForArtist(deps.setlistFm, artist.mbid, row.shows);
  if (ranked.length === 0) return { tracks: [], showCount, note: 'no recent setlists with songs' };

  let catalog: TrackSummary[] = [];
  try {
    catalog = await deps.tidal.getArtistCatalogTracks(row.artistId, SETLIST_CATALOG_SIZE);
  } catch (e) {
    console.warn(`[setlist] ${row.artistName}: catalog fetch failed`, e);
  }

  const { matched, unmatched } = matchSongsToTracks(ranked, catalog, ROW_TRACK_LIMIT);
  const picks = matched.map(({ song, track }) => ({ rank: ranked.indexOf(song), track }));
  const usedIds = new Set(picks.map((p) => p.track.id));

  let searches = 0;
  for (const song of unmatched) {
    if (picks.length >= ROW_TRACK_LIMIT || searches >= MAX_SETLIST_SEARCHES) break;
    searches += 1;
    try {
      const hits = await deps.tidal.searchArtistTracks(
        `${row.artistName} ${song.name}`,
        row.artistId,
      );
      const track = findTrackForKey(song.key, hits);
      if (track && !usedIds.has(track.id)) {
        usedIds.add(track.id);
        picks.push({ rank: ranked.indexOf(song), track });
      }
    } catch (e) {
      if (e instanceof TidalApiError && e.status >= 400 && e.status < 500) {
        console.warn(
          `[setlist] ${row.artistName}: TIDAL track search rejected (${e.status}); skipping search for this row`,
        );
        break;
      }
      console.warn(`[setlist] ${row.artistName}: search for "${song.name}" failed`, e);
    }
  }

  picks.sort((a, b) => a.rank - b.rank);
  return { tracks: picks.slice(0, ROW_TRACK_LIMIT).map((p) => p.track), showCount };
}

/**
 * Up to five tracks from the artist's most-played songs across recent setlist.fm shows, backfilled
 * from the default top + recent mix. Any setlist.fm failure falls back to the default mix.
 */
export async function selectSetlistTracksForArtistRow(
  deps: SetlistSelectDeps,
  row: SetlistSelectRow,
): Promise<TrackSummary[]> {
  let pick: SetlistPick;
  try {
    pick = await pickSetlistTracks(deps, row);
  } catch (e) {
    console.warn(`[setlist] ${row.artistName}: setlist.fm lookup failed; using default mix`, e);
    pick = { tracks: [], showCount: 0, note: 'lookup failed' };
  }

  const out = [...pick.tracks];
  let fromMix = 0;
  if (out.length < ROW_TRACK_LIMIT) {
    const mix = await selectTracksForArtistRow(
      deps.tidal,
      row.artistId,
      row.rawTopFive,
      deps.rng ?? createCryptoRng(),
    );
    const ids = new Set(out.map((t) => t.id));
    const keys = new Set(out.map((t) => songMatchKey(t.title)));
    for (const t of mix) {
      if (out.length >= ROW_TRACK_LIMIT) break;
      const k = songMatchKey(t.title);
      if (ids.has(t.id) || keys.has(k)) continue;
      ids.add(t.id);
      keys.add(k);
      out.push(t);
      fromMix += 1;
    }
  }

  const note = pick.note ? ` (${pick.note})` : '';
  console.info(
    `[setlist] ${row.artistName}: ${pick.tracks.length} from setlist (${pick.showCount} shows), ${fromMix} from mix${note}`,
  );
  return out;
}
