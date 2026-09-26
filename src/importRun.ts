import path from 'node:path';
import { loadConfig } from './config.js';
import { readArtistRows } from './csv.js';
import {
  appendDecision,
  decisionMatchesQuery,
  isResolvedDecision,
  loadDecisionsByRowIndex,
  truncateDecisionsFile,
  type SavedRowDecision,
} from './decisionsLog.js';
import { findDefaultArtistListIndex } from './defaultArtistIndex.js';
import { loadOrRefreshAccessToken } from './oauth/session.js';
import { formatArtistOption } from './pickerOptions.js';
import { selectTracksForArtistRow } from './selectRowTracks.js';
import { selectSetlistTracksForArtistRow } from './selectSetlistTracks.js';
import { SetlistFmClient } from './setlistfm/client.js';
import { TidalClient, type ArtistSummary, type TrackSummary } from './tidal/client.js';

export type ImportOptions = {
  csvPath: string;
  column: string;
  /** When true, first CSV row is headers only (not artist data). */
  skipFirstRow: boolean;
  playlistName?: string;
  autoFirst: boolean;
  dryRun: boolean;
  minIntervalMs?: number;
  candidateCount: number;
  /** Truncate then append one JSON line per resolved row (see `--save-decisions`). */
  saveDecisionsPath?: string;
  /** Use saved decisions when row index and query match the CSV. */
  replayDecisionsPath?: string;
  /**
   * With `--replay-decisions` only: reuse saved artist per row but fetch catalog again and
   * re-run track selection (dedupe + random mix). Implies API calls per resolved row.
   */
  replayRegenerateTracks?: boolean;
  /** When a playlist with the same title already exists: replace, append, or skip (non-interactive / --auto-first). */
  onDuplicate?: 'replace' | 'append' | 'skip';
  /** Track source per row: default top + recent mix, or setlist.fm most-played with mix backfill. */
  mix?: TrackMix;
  /** With `mix: 'setlist'`: number of recent non-empty shows to rank across (default 5). */
  setlistShows?: number;
};

export type TrackMix = 'default' | 'setlist';
export const DEFAULT_SETLIST_SHOWS = 5;

export async function importArtistsFromCsv(opts: ImportOptions): Promise<void> {
  if (opts.saveDecisionsPath && opts.replayDecisionsPath) {
    if (path.resolve(opts.saveDecisionsPath) === path.resolve(opts.replayDecisionsPath)) {
      throw new Error('saveDecisionsPath and replayDecisionsPath must not be the same file');
    }
  }
  if (opts.replayRegenerateTracks && !opts.replayDecisionsPath) {
    throw new Error('replayRegenerateTracks requires replayDecisionsPath (--replay-decisions)');
  }
  const setlistShows = opts.setlistShows ?? DEFAULT_SETLIST_SHOWS;
  if (!Number.isInteger(setlistShows) || setlistShows < 1) {
    throw new Error('setlistShows must be a positive integer');
  }
  const cfg = loadConfig(
    opts.minIntervalMs != null ? { minIntervalMs: opts.minIntervalMs } : {},
  );
  if (opts.mix === 'setlist' && !cfg.setlistFmApiKey) {
    throw new Error(
      'mix "setlist" requires SETLISTFM_API_KEY (free key: https://www.setlist.fm/settings/api)',
    );
  }
  const token = await loadOrRefreshAccessToken(cfg);
  const client = new TidalClient(cfg, token, opts.minIntervalMs);
  const setlistFm =
    opts.mix === 'setlist'
      ? new SetlistFmClient({
          apiKey: cfg.setlistFmApiKey!,
          apiBase: cfg.setlistFmApiBase,
          minIntervalMs: cfg.setlistFmMinIntervalMs,
        })
      : null;

  const selectTracks = (
    query: string,
    artistId: string,
    artistName: string,
    rawTopFive: TrackSummary[],
  ): Promise<TrackSummary[]> =>
    setlistFm
      ? selectSetlistTracksForArtistRow(
          { tidal: client, setlistFm },
          { artistId, artistName, query, rawTopFive, shows: setlistShows },
        )
      : selectTracksForArtistRow(client, artistId, rawTopFive);
  const queries = await readArtistRows(opts.csvPath, {
    column: opts.column,
    skipFirstRow: opts.skipFirstRow,
  });

  const decisionsByRow = opts.replayDecisionsPath
    ? await loadDecisionsByRowIndex(opts.replayDecisionsPath)
    : null;

  if (opts.saveDecisionsPath) {
    await truncateDecisionsFile(opts.saveDecisionsPath);
  }

  if (opts.replayRegenerateTracks) {
    console.info(
      '[replay] Regenerating tracks from saved artists (--replay-regenerate-tracks); search/TUI skipped for matching rows.',
    );
  }

  const trackIds: string[] = [];
  const rows: Array<{ query: string; artist: string; tracks: string[] }> = [];

  const persist = async (row: SavedRowDecision) => {
    if (opts.saveDecisionsPath) {
      await appendDecision(opts.saveDecisionsPath, row);
    }
  };

  for (let rowIndex = 0; rowIndex < queries.length; rowIndex++) {
    const query = queries[rowIndex]!;
    const replay = decisionsByRow?.get(rowIndex);
    let usedReplay = false;
    let chosenId: string;
    let topFive: TrackSummary[];
    let candidates: ArtistSummary[] | undefined;

    if (replay && decisionMatchesQuery(replay, query)) {
      if (isResolvedDecision(replay)) {
        chosenId = replay.artistId;
        if (opts.replayRegenerateTracks) {
          topFive = await client.getArtistTopTracks(chosenId, 5);
          topFive = await selectTracks(query, chosenId, replay.artistName, topFive);
          if (topFive.length === 0) {
            console.warn(`[no-tracks] ${query} (artist ${chosenId}, replay-regenerate-tracks)`);
            await persist({
              version: 1,
              rowIndex,
              query,
              skipped: true,
              reason: 'no-tracks',
            });
            continue;
          }
        } else {
          usedReplay = true;
          topFive = replay.trackIds.map((id, i) => ({
            id,
            title: replay.trackTitles[i] ?? '',
          }));
        }
      } else {
        if (replay.reason === 'user') console.warn(`[skipped] ${query}`);
        else if (replay.reason === 'no-results') console.warn(`[no-results] ${query}`);
        else console.warn(`[no-tracks] ${query} (replayed)`);
        continue;
      }
    } else {
      if (replay && !decisionMatchesQuery(replay, query)) {
        console.warn(
          `[replay] row ${rowIndex} query mismatch; re-resolving (file="${replay.query}" csv="${query}")`,
        );
      }

      try {
        candidates = await client.searchArtists(query, opts.candidateCount);
      } catch (e) {
        console.error(`[search-error] ${query}:`, e);
        continue;
      }
      if (candidates.length === 0) {
        console.warn(`[no-results] ${query}`);
        await persist({
          version: 1,
          rowIndex,
          query,
          skipped: true,
          reason: 'no-results',
        });
        continue;
      }

      if (opts.autoFirst) {
        chosenId = candidates[0]!.id;
        topFive = await client.getArtistTopTracks(chosenId, 5);
      } else {
        const loaded: Array<{ artist: (typeof candidates)[0]; tracks: TrackSummary[] }> = [];
        for (const c of candidates) {
          const tracks = await client.getArtistTopTracks(c.id, 5);
          loaded.push({ artist: c, tracks });
        }
        const { pickArtistInteractive } = await import('./tui/artistPicker.js');
        const items = loaded.map(({ artist, tracks }) => ({
          value: artist.id,
          label: formatArtistOption(artist, tracks),
        }));
        items.push({ value: '__skip__', label: 'Skip this row' });
        const initialIndex = findDefaultArtistListIndex(
          query,
          loaded.map((x) => x.artist),
        );
        const picked = await pickArtistInteractive({ query, items, initialIndex });
        if (picked === '__skip__') {
          console.warn(`[skipped] ${query}`);
          await persist({
            version: 1,
            rowIndex,
            query,
            skipped: true,
            reason: 'user',
          });
          continue;
        }
        chosenId = picked;
        const match = loaded.find((x) => x.artist.id === picked);
        topFive = match?.tracks ?? [];
      }

      topFive = await selectTracks(
        query,
        chosenId,
        candidates.find((c) => c.id === chosenId)?.name ?? query,
        topFive,
      );

      if (topFive.length === 0) {
        console.warn(`[no-tracks] ${query} (artist ${chosenId})`);
        await persist({
          version: 1,
          rowIndex,
          query,
          skipped: true,
          reason: 'no-tracks',
        });
        continue;
      }
    }

    const replayResolved =
      replay && decisionMatchesQuery(replay, query) && isResolvedDecision(replay);
    const artistName = replayResolved
      ? replay.artistName
      : (candidates?.find((c) => c.id === chosenId)?.name ?? chosenId);

    trackIds.push(...topFive.map((t) => t.id));
    rows.push({
      query,
      artist: artistName,
      tracks: topFive.map((t) => t.title),
    });
    console.info(
      `[ok] ${query} → ${artistName}: ${topFive.map((t) => `"${t.title}"`).join(', ')}`,
    );

    if (!usedReplay) {
      await persist({
        version: 1,
        rowIndex,
        query,
        artistId: chosenId,
        artistName,
        trackIds: topFive.map((t) => t.id),
        trackTitles: topFive.map((t) => t.title),
      });
    }
  }

  const name =
    opts.playlistName ?? `CSV import ${new Date().toISOString().slice(0, 10)}`;

  const playlistDescription = 'Created by csv-to-tidal-playlist';

  /** TIDAL `GET /playlists` accepts `filter[owners.id]=me` for the authenticated user (no JWT parsing). */
  let existingPlaylistIds: string[] = [];
  try {
    existingPlaylistIds = await client.findOwnedPlaylistIdsByName('me', name);
  } catch (e) {
    console.warn('[playlist-lookup] Failed to list playlists:', e);
  }

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          playlistName: name,
          trackCount: trackIds.length,
          rows,
          existingPlaylistIds,
          duplicateNameCollision: existingPlaylistIds.length > 0,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (trackIds.length === 0) {
    console.warn('No tracks collected; skipping playlist create.');
    return;
  }

  if (existingPlaylistIds.length === 0) {
    const pl = await client.createPlaylist(name, playlistDescription);
    await client.addTracksToPlaylist(pl, trackIds);
    console.log(`Playlist "${name}" created (${pl}) with ${trackIds.length} tracks.`);
    return;
  }

  const canPrompt = process.stdin.isTTY === true && process.stdout.isTTY === true;

  let chosenPlaylistId: string;
  if (existingPlaylistIds.length > 1) {
    if (!(canPrompt && !opts.autoFirst)) {
      throw new Error(
        `Multiple playlists named "${name}" exist (ids: ${existingPlaylistIds.join(', ')}). Run without --auto-first in an interactive terminal to choose one, or remove duplicates.`,
      );
    }
    const { pickPlaylistIdInteractive } = await import('./tui/playlistDuplicatePrompt.js');
    chosenPlaylistId = await pickPlaylistIdInteractive({
      playlistName: name,
      ids: existingPlaylistIds,
    });
  } else {
    chosenPlaylistId = existingPlaylistIds[0]!;
  }

  let action: 'replace' | 'append' | 'skip';
  if (opts.onDuplicate) {
    action = opts.onDuplicate;
  } else if (canPrompt && !opts.autoFirst) {
    const { pickDuplicatePlaylistActionInteractive } = await import(
      './tui/playlistDuplicatePrompt.js'
    );
    action = await pickDuplicatePlaylistActionInteractive({
      playlistName: name,
      playlistId: chosenPlaylistId,
    });
  } else {
    throw new Error(
      `A playlist named "${name}" already exists (id: ${chosenPlaylistId}). Set --on-duplicate replace|append|skip (required in non-interactive mode or with --auto-first).`,
    );
  }

  if (action === 'skip') {
    console.log(`Left existing playlist "${name}" unchanged (${chosenPlaylistId}).`);
    return;
  }

  if (action === 'replace') {
    const refs = await client.getPlaylistItemResourceRefs(chosenPlaylistId);
    await client.removePlaylistItems(chosenPlaylistId, refs);
  }
  await client.addTracksToPlaylist(chosenPlaylistId, trackIds);
  if (action === 'replace') {
    console.log(`Playlist "${name}" replaced (${chosenPlaylistId}) with ${trackIds.length} tracks.`);
  } else {
    console.log(`Playlist "${name}" (${chosenPlaylistId}): appended ${trackIds.length} tracks.`);
  }
}
