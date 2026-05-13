#!/usr/bin/env node
import { Command } from 'commander';
import path from 'node:path';
import { loadConfig } from './config.js';
import { loadEnvFile } from './loadEnvFile.js';
import { importArtistsFromCsv } from './importRun.js';
import { loginInteractive } from './oauth/login.js';

loadEnvFile();

const program = new Command();
program.name('csv-to-tidal').description('CSV artists → TIDAL playlist (top 5 tracks each)');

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
    '--save-decisions <path>',
    'Truncate then append one JSON line per row outcome (for --replay-decisions)',
  )
  .option('--replay-decisions <path>', 'Reuse saved row outcomes when row index and query match the CSV')
  .option('--candidates <n>', 'Max artist candidates to fetch', (v) => parseInt(v, 10), 6)
  .option('--min-interval-ms <n>', 'Min delay between TIDAL API calls', (v) => parseInt(v, 10))
  .action(async (opts: {
    csv: string;
    column: string;
    skipFirstRow?: boolean;
    playlistName?: string;
    autoFirst?: boolean;
    dryRun?: boolean;
    saveDecisions?: string;
    replayDecisions?: string;
    candidates: number;
    minIntervalMs?: number;
  }) => {
    if (opts.saveDecisions && opts.replayDecisions) {
      if (path.resolve(opts.saveDecisions) === path.resolve(opts.replayDecisions)) {
        throw new Error('--save-decisions and --replay-decisions must not be the same file');
      }
    }
    await importArtistsFromCsv({
      csvPath: opts.csv,
      column: opts.column,
      skipFirstRow: Boolean(opts.skipFirstRow),
      playlistName: opts.playlistName,
      autoFirst: Boolean(opts.autoFirst),
      dryRun: Boolean(opts.dryRun),
      minIntervalMs: opts.minIntervalMs,
      candidateCount: Number.isFinite(opts.candidates) ? opts.candidates : 6,
      saveDecisionsPath: opts.saveDecisions,
      replayDecisionsPath: opts.replayDecisions,
    });
  });

if (process.argv.length <= 2) {
  program.outputHelp();
  process.exitCode = 1;
} else {
  await program.parseAsync(process.argv);
}
