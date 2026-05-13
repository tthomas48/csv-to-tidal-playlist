import { expect } from 'chai';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { rejects } from 'node:assert/strict';
import {
  appendDecision,
  decisionMatchesQuery,
  loadDecisionsByRowIndex,
  truncateDecisionsFile,
} from '../src/decisionsLog.js';

describe('decisionsLog', () => {
  it('append + load roundtrip', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'decisions-'));
    const file = path.join(dir, 'd.jsonl');
    await truncateDecisionsFile(file);
    await appendDecision(file, {
      version: 1,
      rowIndex: 0,
      query: 'A',
      artistId: 'id1',
      artistName: 'Artist A',
      trackIds: ['t1'],
      trackTitles: ['Song'],
    });
    await appendDecision(file, {
      version: 1,
      rowIndex: 1,
      query: 'B',
      skipped: true,
      reason: 'user',
    });
    const map = await loadDecisionsByRowIndex(file);
    expect(map.size).to.equal(2);
    expect(decisionMatchesQuery(map.get(0)!, 'A')).to.equal(true);
    expect(decisionMatchesQuery(map.get(1)!, 'B')).to.equal(true);
  });

  it('rejects invalid JSON line', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'decisions-'));
    const file = path.join(dir, 'bad.jsonl');
    await fs.writeFile(file, 'not json\n', 'utf8');
    await rejects(async () => loadDecisionsByRowIndex(file), /Invalid JSON/);
  });
});
