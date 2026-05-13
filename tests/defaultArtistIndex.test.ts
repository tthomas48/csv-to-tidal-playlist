import { expect } from 'chai';
import {
  DEFAULT_CURSOR_MIN_POPULARITY,
  findDefaultArtistListIndex,
  normalizeArtistNameForMatch,
} from '../src/defaultArtistIndex.js';
import type { ArtistSummary } from '../src/tidal/client.js';

describe('normalizeArtistNameForMatch', () => {
  it('trims and lowercases', () => {
    expect(normalizeArtistNameForMatch('  The Cure  ')).to.equal('the cure');
  });
});

describe('findDefaultArtistListIndex', () => {
  const a = (name: string, pop?: number): ArtistSummary => ({ id: 'x', name, popularity: pop });

  it('returns 0 when no exact match', () => {
    const artists = [a('Blur', 0.9), a('Oasis', 0.85)];
    expect(findDefaultArtistListIndex('Radiohead', artists)).to.equal(0);
  });

  it('returns 0 when exact match but popularity missing', () => {
    const artists = [a('Radiohead'), a('Other', 0.9)];
    expect(findDefaultArtistListIndex('Radiohead', artists)).to.equal(0);
  });

  it('returns 0 when exact match but popularity below threshold', () => {
    const artists = [a('Radiohead', 0.59), a('Other', 0.9)];
    expect(findDefaultArtistListIndex('Radiohead', artists)).to.equal(0);
  });

  it('returns index of exact match at or above 60% popularity', () => {
    const artists = [a('Blur', 0.5), a('Radiohead', 0.72), a('Radiohead UK', 0.9)];
    expect(findDefaultArtistListIndex('radiohead', artists)).to.equal(1);
  });

  it('prefers higher popularity among multiple exact name matches', () => {
    const artists = [
      { id: '1', name: 'Same', popularity: 0.65 },
      { id: '2', name: 'Same', popularity: 0.95 },
      { id: '3', name: 'Same', popularity: 0.7 },
    ];
    expect(findDefaultArtistListIndex('Same', artists)).to.equal(1);
  });

  it('respects custom min popularity', () => {
    const artists = [a('X', 0.5)];
    expect(findDefaultArtistListIndex('X', artists, 0.4)).to.equal(0);
    expect(findDefaultArtistListIndex('X', artists, 0.55)).to.equal(0);
  });

  it('exports default threshold 0.6', () => {
    expect(DEFAULT_CURSOR_MIN_POPULARITY).to.equal(0.6);
  });
});
