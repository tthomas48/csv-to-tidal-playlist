import { expect } from 'chai';
import { createCryptoRng, sampleUnique } from '../src/randomSample.js';

describe('randomSample', () => {
  it('sampleUnique returns k items when enough elements', () => {
    const rng = (() => {
      let i = 0;
      const seq = [0.0, 0.99, 0.5];
      return () => seq[i++] ?? 0.1;
    })();
    const out = sampleUnique(['a', 'b', 'c', 'd'], 2, rng);
    expect(out).to.have.length(2);
    expect(new Set(out).size).to.equal(2);
  });

  it('sampleUnique shuffles all when k >= length', () => {
    const rng = (() => {
      let i = 0;
      return () => (i++ === 0 ? 0.99 : 0.01);
    })();
    const out = sampleUnique(['a', 'b'], 5, rng);
    expect(out).to.have.length(2);
    expect(out.sort()).to.deep.equal(['a', 'b']);
  });

  it('sampleUnique returns empty for empty input or k=0', () => {
    expect(sampleUnique([], 3, () => 0.5)).to.deep.equal([]);
    expect(sampleUnique(['a'], 0, () => 0.5)).to.deep.equal([]);
  });

  it('createCryptoRng returns values in [0,1)', () => {
    const rng = createCryptoRng();
    for (let i = 0; i < 20; i++) {
      const x = rng();
      expect(x).to.be.at.least(0);
      expect(x).to.be.below(1);
    }
  });
});
