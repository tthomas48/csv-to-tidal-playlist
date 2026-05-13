import fs from 'node:fs/promises';

export const DECISIONS_FILE_VERSION = 1 as const;

/** One CSV row outcome, written as a single JSON line (--save-decisions). */
export type SavedRowDecision =
  | {
      version: typeof DECISIONS_FILE_VERSION;
      rowIndex: number;
      query: string;
      skipped: true;
      reason: 'user' | 'no-results' | 'no-tracks';
    }
  | {
      version: typeof DECISIONS_FILE_VERSION;
      rowIndex: number;
      query: string;
      artistId: string;
      artistName: string;
      trackIds: string[];
      trackTitles: string[];
    };

export function isResolvedDecision(
  d: SavedRowDecision,
): d is Extract<SavedRowDecision, { artistId: string }> {
  return 'artistId' in d && typeof d.artistId === 'string';
}

export async function truncateDecisionsFile(filePath: string): Promise<void> {
  await fs.writeFile(filePath, '', 'utf8');
}

export async function appendDecision(filePath: string, row: SavedRowDecision): Promise<void> {
  await fs.appendFile(filePath, `${JSON.stringify(row)}\n`, 'utf8');
}

/** Last entry wins if duplicate rowIndex. */
export async function loadDecisionsByRowIndex(filePath: string): Promise<Map<number, SavedRowDecision>> {
  const raw = await fs.readFile(filePath, 'utf8');
  const map = new Map<number, SavedRowDecision>();
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let row: SavedRowDecision;
    try {
      row = JSON.parse(trimmed) as SavedRowDecision;
    } catch {
      throw new Error(`Invalid JSON in decisions file: ${trimmed.slice(0, 80)}…`);
    }
    if (row.version !== DECISIONS_FILE_VERSION) {
      throw new Error(`Unsupported decisions version: ${String((row as { version?: unknown }).version)}`);
    }
    if (typeof row.rowIndex !== 'number' || row.rowIndex < 0) {
      throw new Error(`Invalid rowIndex in decisions line: ${trimmed.slice(0, 80)}…`);
    }
    if (typeof row.query !== 'string') {
      throw new Error(`Invalid query in decisions line for row ${row.rowIndex}`);
    }
    if ('skipped' in row && row.skipped === true) {
      const r = row as { reason?: string };
      if (r.reason !== 'user' && r.reason !== 'no-results' && r.reason !== 'no-tracks') {
        throw new Error(`Invalid skipped reason at row ${row.rowIndex}: ${String(r.reason)}`);
      }
    } else if (isResolvedDecision(row as SavedRowDecision)) {
      const r = row as { trackIds?: unknown; trackTitles?: unknown };
      if (!Array.isArray(r.trackIds) || !Array.isArray(r.trackTitles)) {
        throw new Error(`Invalid resolved decision at row ${row.rowIndex}: missing trackIds/trackTitles`);
      }
    } else {
      throw new Error(`Invalid decision shape at row ${row.rowIndex} (expected artistId or skipped)`);
    }
    map.set(row.rowIndex, row);
  }
  return map;
}

export function decisionMatchesQuery(d: SavedRowDecision, query: string): boolean {
  return d.query.trim() === query.trim();
}
