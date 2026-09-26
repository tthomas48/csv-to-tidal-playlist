#!/usr/bin/env node
import { Command } from 'commander';
import path from 'node:path';
import { loadConfig } from './config.js';
import { loadEnvFile } from './loadEnvFile.js';
import { DEFAULT_SETLIST_SHOWS, importArtistsFromCsv, type TrackMix } from './importRun.js';
import { loginInteractive } from './oauth/login.js';

loadEnvFile();

const program = new Command();
program
  .name('csv-to-tidal')
  .description(
    'CSV artists → TIDAL playlist (deduped top + recent mix, or most-played live songs via setlist.fm; up to 5 tracks per row)',
  );

program
  .command('login')
  .description('OAuth in browser; save tokens to TIDAL_TOKEN_PATH')
  .action(async () => {
    const cfg = loadConfig();
    await loginInteractive(cfg);
    console.log(`Tokens saved to ${cfg.tokenPath}`);
  });

program
  .command('import')
  .requiredOption('--csv <path>', 'Path to CSV file')
  .option(
    '--column <value>',
    '1-based column index (default 1), or header name with --skip-first-row',
    '1',
  )
  .option('--skip-first-row', 'First row is headers only; data starts on row 2')
  .option('--playlist-name <name>', 'New playlist title')
  .option('--auto-first', 'Use first search hit (no TUI; risky for ambiguous names)')
  .option('--dry-run', 'Resolve tracks but do not create playlist')
  .option(
    '--on-duplicate <mode>',
    'If playlist title exists: replace (clear items then add), append, or skip (use with --auto-first or non-interactive)',
  )
  .option(
    '--save-decisions <path>',
    'Truncate then append one JSON line per row outcome (for --replay-decisions)',
  )
  .option('--replay-decisions <path>', 'Reuse saved row outcomes when row index and query match the CSV')
  .option(
    '--replay-regenerate-tracks',
    'With --replay-decisions only: keep saved artist per row but re-fetch top slice and re-run track selection (no search/TUI)',
  )
  .option('--candidates <n>', 'Max artist candidates to fetch', (v) => parseInt(v, 10), 6)
  .option('--min-interval-ms <n>', 'Min delay between TIDAL API calls', (v) => parseInt(v, 10))
  .option(
    '--mix <mode>',
    'Track source per row: default (top + recent) or setlist (most-played songs from recent setlist.fm shows, backfilled with default; needs SETLISTFM_API_KEY)',
    'default',
  )
  .option(
    '--setlist-shows <n>',
    'With --mix setlist: recent shows (with songs) to rank across',
    (v) => parseInt(v, 10),
    DEFAULT_SETLIST_SHOWS,
  )
  .action(async (opts: {
    csv: string;
    column: string;
    skipFirstRow?: boolean;
    playlistName?: string;
    autoFirst?: boolean;
    dryRun?: boolean;
    onDuplicate?: string;
    saveDecisions?: string;
    replayDecisions?: string;
    replayRegenerateTracks?: boolean;
    candidates: number;
    minIntervalMs?: number;
    mix: string;
    setlistShows: number;
  }) => {
    const mix = opts.mix.trim();
    if (mix !== 'default' && mix !== 'setlist') {
      throw new Error('--mix must be default or setlist');
    }
    if (!Number.isInteger(opts.setlistShows) || opts.setlistShows < 1) {
      throw new Error('--setlist-shows must be a positive integer');
    }
    if (opts.saveDecisions && opts.replayDecisions) {
      if (path.resolve(opts.saveDecisions) === path.resolve(opts.replayDecisions)) {
        throw new Error('--save-decisions and --replay-decisions must not be the same file');
      }
    }
    if (opts.replayRegenerateTracks && !opts.replayDecisions) {
      throw new Error('--replay-regenerate-tracks requires --replay-decisions');
    }
    const dup = opts.onDuplicate?.trim();
    if (dup != null && dup !== '') {
      if (!['replace', 'append', 'skip'].includes(dup)) {
        throw new Error('--on-duplicate must be replace, append, or skip');
      }
    }
    await importArtistsFromCsv({
      csvPath: opts.csv,
      column: opts.column,
      skipFirstRow: Boolean(opts.skipFirstRow),
      playlistName: opts.playlistName,
      autoFirst: Boolean(opts.autoFirst),
      dryRun: Boolean(opts.dryRun),
      onDuplicate:
        dup != null && dup !== ''
          ? (dup as 'replace' | 'append' | 'skip')
          : undefined,
      minIntervalMs: opts.minIntervalMs,
      candidateCount: Number.isFinite(opts.candidates) ? opts.candidates : 6,
      saveDecisionsPath: opts.saveDecisions,
      replayDecisionsPath: opts.replayDecisions,
      replayRegenerateTracks: Boolean(opts.replayRegenerateTracks),
      mix: mix as TrackMix,
      setlistShows: opts.setlistShows,
    });
  });

if (process.argv.length <= 2) {
  program.outputHelp();
  process.exitCode = 1;
} else {
  await program.parseAsync(process.argv);
}
