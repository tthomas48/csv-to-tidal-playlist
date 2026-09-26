import { expect } from 'chai';
import { importArtistsFromCsv, type ImportOptions } from '../src/importRun.js';

const base: ImportOptions = {
  csvPath: 'any.csv',
  column: '1',
  skipFirstRow: false,
  autoFirst: true,
  dryRun: true,
  candidateCount: 6,
};

async function expectRejects(opts: ImportOptions, pattern: RegExp) {
  try {
    await importArtistsFromCsv(opts);
    expect.fail('expected importArtistsFromCsv to throw');
  } catch (e) {
    expect((e as Error).message).to.match(pattern);
  }
}

describe('import --mix setlist validation', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of ['TIDAL_CLIENT_ID', 'SETLISTFM_API_KEY']) saved[k] = process.env[k];
    process.env.TIDAL_CLIENT_ID = 'test-client';
    delete process.env.SETLISTFM_API_KEY;
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('throws when mix is setlist and SETLISTFM_API_KEY is unset', async () => {
    await expectRejects({ ...base, mix: 'setlist' }, /requires SETLISTFM_API_KEY/);
  });

  it('throws on a non-positive setlistShows', async () => {
    await expectRejects({ ...base, mix: 'setlist', setlistShows: 0 }, /setlistShows must be a positive integer/);
  });
});
