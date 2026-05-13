import fs from 'node:fs/promises';
import { parse } from 'csv-parse/sync';

export type ReadCsvArtistOptions = {
  /** 1-based column index as digits (e.g. "1", "4"), or header name when `skipFirstRow` is true. */
  column: string;
  /** When true, row 1 is headers only; data starts at row 2. */
  skipFirstRow: boolean;
};

function isAllDigits(s: string): boolean {
  return /^\d+$/.test(s.trim());
}

/** 0-based column index */
function resolveColumnIndex(column: string, skipFirstRow: boolean, headerRow: string[]): number {
  const trimmed = column.trim();
  if (isAllDigits(trimmed)) {
    const n = parseInt(trimmed, 10);
    if (n < 1) {
      throw new Error(`--column must be >= 1, got ${n}`);
    }
    return n - 1;
  }
  if (!skipFirstRow) {
    throw new Error(
      'Non-numeric --column requires --skip-first-row (first row must be headers with column names).',
    );
  }
  const headers = headerRow.map((c) => String(c).trim());
  const idx = headers.indexOf(trimmed);
  if (idx === -1) {
    throw new Error(`Column "${trimmed}" not in CSV header row. Found columns: ${headers.join(', ')}`);
  }
  return idx;
}

function fileLineNumber(skipFirstRow: boolean, dataRowIndex: number): number {
  return skipFirstRow ? dataRowIndex + 2 : dataRowIndex + 1;
}

export async function readArtistRows(csvPath: string, opts: ReadCsvArtistOptions): Promise<string[]> {
  const raw = await fs.readFile(csvPath, 'utf8');
  const records = parse(raw, {
    columns: false,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as string[][];
  if (records.length === 0) return [];

  let headerRow: string[];
  let dataRows: string[][];
  if (opts.skipFirstRow) {
    if (records.length < 2) return [];
    headerRow = records[0]!;
    dataRows = records.slice(1);
  } else {
    headerRow = records[0]!;
    dataRows = records;
  }

  const colIdx = resolveColumnIndex(opts.column, opts.skipFirstRow, headerRow);

  const out: string[] = [];
  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]!;
    if (row.length <= colIdx) {
      const lineNo = fileLineNumber(opts.skipFirstRow, i);
      throw new Error(
        `Row ${lineNo} has only ${row.length} column(s); need at least ${colIdx + 1} for --column ${opts.column.trim()}`,
      );
    }
    const v = row[colIdx];
    if (v == null || String(v).trim() === '') continue;
    out.push(String(v).trim());
  }
  return out;
}
