import { expect } from 'chai';
import { rejects } from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readArtistRows } from '../src/csv.js';

describe('readArtistRows', () => {
  it('no header: reads first column from every row', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'a.csv');
    await fs.writeFile(file, 'Radiohead\nBlur\n', 'utf8');
    const rows = await readArtistRows(file, { column: '1', skipFirstRow: false });
    expect(rows).to.deep.equal(['Radiohead', 'Blur']);
  });

  it('no header: column 2 is 1-based second column', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'b.csv');
    await fs.writeFile(file, 'a,b\nc,d\n', 'utf8');
    const rows = await readArtistRows(file, { column: '2', skipFirstRow: false });
    expect(rows).to.deep.equal(['b', 'd']);
  });

  it('skip first row: column 1 uses data rows only', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'c.csv');
    await fs.writeFile(file, 'artist,note\nThe Cure,ok\n', 'utf8');
    const rows = await readArtistRows(file, { column: '1', skipFirstRow: true });
    expect(rows).to.deep.equal(['The Cure']);
  });

  it('skip first row: resolves header name to column index', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'd.csv');
    await fs.writeFile(
      file,
      `name,band
x,The Smiths
y,New Order
`,
      'utf8',
    );
    const rows = await readArtistRows(file, { column: 'band', skipFirstRow: true });
    expect(rows).to.deep.equal(['The Smiths', 'New Order']);
  });

  it('throws when non-numeric column without skip-first-row', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'e.csv');
    await fs.writeFile(file, 'a,b\n', 'utf8');
    await rejects(
      async () => readArtistRows(file, { column: 'band', skipFirstRow: false }),
      /--skip-first-row/,
    );
  });

  it('throws when header name missing with skip-first-row', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'f.csv');
    await fs.writeFile(file, 'name,band\nx,y\n', 'utf8');
    await rejects(
      async () => readArtistRows(file, { column: 'missing', skipFirstRow: true }),
      /not in CSV header row/,
    );
  });

  it('throws when row is too short for column index', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'g.csv');
    await fs.writeFile(file, 'a,b\nonly-one\n', 'utf8');
    await rejects(async () => readArtistRows(file, { column: '2', skipFirstRow: false }), /Row 2/);
  });

  it('throws when --column digit is less than 1', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'h.csv');
    await fs.writeFile(file, 'a\n', 'utf8');
    await rejects(async () => readArtistRows(file, { column: '0', skipFirstRow: false }), />= 1/);
  });

  it('returns empty array for empty file', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'i.csv');
    await fs.writeFile(file, '', 'utf8');
    const rows = await readArtistRows(file, { column: '1', skipFirstRow: false });
    expect(rows).to.deep.equal([]);
  });

  it('skip-first-row with only header line returns empty', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'j.csv');
    await fs.writeFile(file, 'a,b\n', 'utf8');
    const rows = await readArtistRows(file, { column: '1', skipFirstRow: true });
    expect(rows).to.deep.equal([]);
  });

  it('skips blank cells in chosen column', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-tidal-'));
    const file = path.join(dir, 'k.csv');
    await fs.writeFile(
      file,
      `one
two

three
`,
      'utf8',
    );
    const rows = await readArtistRows(file, { column: '1', skipFirstRow: false });
    expect(rows).to.deep.equal(['one', 'two', 'three']);
  });
});
