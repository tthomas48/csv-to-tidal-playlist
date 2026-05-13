import { expect } from 'chai';
import { RequestGate, computeBackoffMs, parseRetryAfterMs } from '../src/rateLimit.js';

describe('parseRetryAfterMs', () => {
  it('parses seconds', () => {
    expect(parseRetryAfterMs('3', 0)).to.equal(3000);
  });
});

describe('computeBackoffMs', () => {
  it('grows with attempt and stays capped', () => {
    const a0 = computeBackoffMs(0, 100, 10_000);
    const a3 = computeBackoffMs(3, 100, 10_000);
    expect(a3).to.be.at.least(a0);
    expect(computeBackoffMs(20, 100, 500)).to.equal(500);
  });
});

describe('RequestGate', () => {
  it('spaces calls by minIntervalMs (wall clock)', async () => {
    const gate = new RequestGate(60);
    const t0 = Date.now();
    await gate.schedule(async () => undefined);
    await gate.schedule(async () => undefined);
    const dt = Date.now() - t0;
    expect(dt).to.be.at.least(55);
  });
});
