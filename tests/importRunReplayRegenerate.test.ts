import { expect } from 'chai';
import { importArtistsFromCsv } from '../src/importRun.js';

describe('import replay-regenerate-tracks', () => {
  it('throws when replayRegenerateTracks is set without replayDecisionsPath', async () => {
    try {
      await importArtistsFromCsv({
        csvPath: 'any.csv',
        column: '1',
        skipFirstRow: false,
        autoFirst: true,
        dryRun: true,
        candidateCount: 6,
        replayRegenerateTracks: true,
      });
      expect.fail('expected importArtistsFromCsv to throw');
    } catch (e) {
      expect((e as Error).message).to.match(/replayRegenerateTracks requires replayDecisionsPath/);
    }
  });
});
