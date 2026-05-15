import { expect } from 'chai';
import type { TidalClient, TrackSummary } from '../src/tidal/client.js';
import { selectTracksForArtistRow } from '../src/selectRowTracks.js';

function mockClient(recent: TrackSummary[]): TidalClient {
  return {
    async getArtistRecentTracks() {
      return recent;
    },
  } as unknown as TidalClient;
}

describe('selectTracksForArtistRow', () => {
  const rngFirst = () => 0;

  it('returns at most 5 unique ids', async () => {
    const raw: TrackSummary[] = [
      { id: '1', title: 'A' },
      { id: '2', title: 'B' },
      { id: '3', title: 'C' },
      { id: '4', title: 'D' },
      { id: '5', title: 'E' },
    ];
    const recent: TrackSummary[] = Array.from({ length: 10 }, (_, i) => ({
      id: `r${i}`,
      title: `R${i}`,
    }));
    const out = await selectTracksForArtistRow(mockClient(recent), 'art', raw, rngFirst);
    expect(out.length).to.be.at.most(5);
    expect(new Set(out.map((t) => t.id)).size).to.equal(out.length);
  });

  it('excludes recent tracks whose canonical title matches deduped top slice', async () => {
    const raw: TrackSummary[] = [
      { id: 'top1', title: 'Same Song' },
      { id: 'top2', title: 'Other' },
      { id: 'top3', title: 'Third' },
      { id: 'top4', title: 'Fourth' },
      { id: 'top5', title: 'Fifth' },
    ];
    const recent: TrackSummary[] = [
      { id: 'recent-dup', title: 'Same Song (Taylor\'s Version)' },
      { id: 'recent-new', title: 'Brand New Single' },
      { id: 'r2', title: 'R2' },
      { id: 'r3', title: 'R3' },
      { id: 'r4', title: 'R4' },
      { id: 'r5', title: 'R5' },
      { id: 'r6', title: 'R6' },
      { id: 'r7', title: 'R7' },
      { id: 'r8', title: 'R8' },
      { id: 'r9', title: 'R9' },
    ];
    const out = await selectTracksForArtistRow(mockClient(recent), 'art', raw, rngFirst);
    const ids = new Set(out.map((t) => t.id));
    expect(ids.has('recent-dup')).to.equal(false);
  });

  it('dedupes raw top before sampling', async () => {
    const raw: TrackSummary[] = [
      { id: 'a', title: 'X' },
      { id: 'b', title: 'X (Remix)' },
      { id: 'c', title: 'Y' },
      { id: 'd', title: 'Z' },
      { id: 'e', title: 'W' },
    ];
    const recent: TrackSummary[] = [{ id: 'n1', title: 'N1' }];
    const out = await selectTracksForArtistRow(mockClient(recent), 'art', raw, rngFirst);
    const titles = out.map((t) => t.title);
    expect(titles.filter((t) => t.startsWith('X')).length).to.be.at.most(1);
  });
});
