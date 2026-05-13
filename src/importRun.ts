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
};

export async function importArtistsFromCsv(opts: ImportOptions): Promise<void> {
  if (opts.saveDecisionsPath && opts.replayDecisionsPath) {
    if (path.resolve(opts.saveDecisionsPath) === path.resolve(opts.replayDecisionsPath)) {
      throw new Error('saveDecisionsPath and replayDecisionsPath must not be the same file');
    }
  }
  const cfg = loadConfig(
    opts.minIntervalMs != null ? { minIntervalMs: opts.minIntervalMs } : {},
  );
  const token = await loadOrRefreshAccessToken(cfg);
  const client = new TidalClient(cfg, token, opts.minIntervalMs);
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
      usedReplay = true;
      if (isResolvedDecision(replay)) {
        chosenId = replay.artistId;
        topFive = replay.trackIds.map((id, i) => ({
          id,
          title: replay.trackTitles[i] ?? '',
        }));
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

    const artistName =
      usedReplay && replay && isResolvedDecision(replay)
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

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        { dryRun: true, playlistName: name, trackCount: trackIds.length, rows },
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

  const pl = await client.createPlaylist(name, 'Created by csv-to-tidal-playlist');
  await client.addTracksToPlaylist(pl, trackIds);
  console.log(`Playlist "${name}" created (${pl}) with ${trackIds.length} tracks.`);
}
