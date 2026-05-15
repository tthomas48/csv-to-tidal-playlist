import { expect } from 'chai';
import {
  canonicalTrackTitle,
  dedupeTracksPreserveOrder,
  stripTrailingBracketed,
  stripTrailingFeat,
} from '../src/trackDedupe.js';

describe('trackDedupe', () => {
  describe('stripTrailingBracketed', () => {
    it('removes one trailing parenthetical', () => {
      expect(stripTrailingBracketed('Shake It Off (Taylor\'s Version)')).to.equal('Shake It Off');
    });

    it('removes nested-style multiple passes', () => {
      expect(stripTrailingBracketed('Song (Remix) [Deluxe]')).to.equal('Song');
    });
  });

  describe('stripTrailingFeat', () => {
    it('removes feat. tail', () => {
      expect(stripTrailingFeat('Song feat. Some Artist')).to.equal('Song');
    });

    it('removes ft. tail', () => {
      expect(stripTrailingFeat('Song ft. X')).to.equal('Song');
    });

    it('removes featuring tail', () => {
      expect(stripTrailingFeat('Song featuring Y')).to.equal('Song');
    });
  });

  describe('canonicalTrackTitle', () => {
    it('treats Taylor’s Version as same core title', () => {
      const a = canonicalTrackTitle('Shake It Off');
      const b = canonicalTrackTitle('Shake It Off (Taylor\'s Version)');
      expect(a).to.equal(b);
    });

    it('case-folds', () => {
      expect(canonicalTrackTitle('ABC')).to.equal(canonicalTrackTitle('abc'));
    });

    it('collapses whitespace', () => {
      expect(canonicalTrackTitle('a  b')).to.equal('a b');
    });
  });

  describe('dedupeTracksPreserveOrder', () => {
    it('keeps first of duplicate canonical titles', () => {
      const tracks = [
        { id: '1', title: 'Shake It Off' },
        { id: '2', title: 'Shake It Off (Taylor\'s Version)' },
        { id: '3', title: 'Blank Space' },
      ];
      const d = dedupeTracksPreserveOrder(tracks);
      expect(d.map((t) => t.id)).to.deep.equal(['1', '3']);
    });
  });
});
