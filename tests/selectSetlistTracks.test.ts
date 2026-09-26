import { expect } from 'chai';
import type { Setlist, SetlistFmArtist, SetlistFmClient } from '../src/setlistfm/client.js';
import { selectSetlistTracksForArtistRow } from '../src/selectSetlistTracks.js';
import { TidalApiError, type TidalClient, type TrackSummary } from '../src/tidal/client.js';

type FakeTidalOpts = {
  catalog?: TrackSummary[];
  search?: (query: string) => TrackSummary[];
};

function fakeTidal(opts: FakeTidalOpts = {}) {
  const searches: string[] = [];
  const client = {
    async getArtistRecentTracks(_artistId: string, limit: number) {
      return (opts.catalog ?? []).slice(0, limit);
    },
    async getArtistCatalogTracks(_artistId: string, maxTracks: number) {
      return (opts.catalog ?? []).slice(0, maxTracks);
    },
    async searchArtistTracks(query: string) {
      searches.push(query);
      return opts.search?.(query) ?? [];
    },
  } as unknown as TidalClient;
  return { client, searches };
}

type FakeSetlistOpts = {
  artists?: SetlistFmArtist[];
  pages?: Setlist[][];
  fail?: boolean;
};

function fakeSetlistFm(opts: FakeSetlistOpts) {
  const pagesRequested: number[] = [];
  const client = {
    async searchArtists() {
      if (opts.fail) throw new Error('setlist.fm down');
      return opts.artists ?? [];
    },
    async getArtistSetlists(_mbid: string, page = 1) {
      pagesRequested.push(page);
      return opts.pages?.[page - 1] ?? [];
    },
  } as unknown as SetlistFmClient;
  return { client, pagesRequested };
}

function show(id: string, eventDate: string, names: string[]): Setlist {
  return { id, eventDate, songs: names.map((name) => ({ name, tape: false })) };
}

const rawTopFive: TrackSummary[] = [
  { id: 'top1', title: 'Top One' },
  { id: 'top2', title: 'Top Two' },
  { id: 'top3', title: 'Top Three' },
];

const row = {
  artistId: 'art-1',
  artistName: 'The Band',
  query: 'The Band',
  rawTopFive,
  shows: 5,
};

describe('selectSetlistTracksForArtistRow', () => {
  const rng = () => 0;
  let origInfo: typeof console.info;
  let origWarn: typeof console.warn;
  beforeEach(() => {
    origInfo = console.info;
    origWarn = console.warn;
    console.info = () => {};
    console.warn = () => {};
  });
  afterEach(() => {
    console.info = origInfo;
    console.warn = origWarn;
  });

  it('returns five setlist tracks in play-count order when fully matched', async () => {
    const songs = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
    const tidal = fakeTidal({
      catalog: [...songs].reverse().map((s) => ({ id: `t-${s}`, title: s })),
    });
    const sf = fakeSetlistFm({
      artists: [{ mbid: 'm1', name: 'The Band' }],
      pages: [
        [
          show('a', '03-09-2026', ['S3', 'S1', 'S2', 'S4', 'S5', 'S6']),
          show('b', '02-09-2026', ['S1', 'S2', 'S3']),
          show('c', '01-09-2026', ['S1', 'S2']),
        ],
      ],
    });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(out.map((t) => t.id)).to.deep.equal(['t-S1', 't-S2', 't-S3', 't-S4', 't-S5']);
    expect(tidal.searches).to.deep.equal([]);
  });

  it('searches TIDAL for songs missing from the catalog page, keeping rank order', async () => {
    const tidal = fakeTidal({
      catalog: [{ id: 't-b', title: 'B Song' }],
      search: (q) => (q.includes('A Song') ? [{ id: 't-a', title: 'A Song (Live)' }] : []),
    });
    const sf = fakeSetlistFm({
      artists: [{ mbid: 'm1', name: 'The Band' }],
      pages: [[show('a', '02-09-2026', ['A Song', 'B Song']), show('b', '01-09-2026', ['A Song'])]],
    });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(out.slice(0, 2).map((t) => t.id)).to.deep.equal(['t-a', 't-b']);
    expect(tidal.searches).to.deep.equal(['The Band A Song']);
  });

  it('stops searching for the row after a 4xx search error', async () => {
    const tidal = fakeTidal({
      search: () => {
        throw new TidalApiError('bad search', 400);
      },
    });
    const sf = fakeSetlistFm({
      artists: [{ mbid: 'm1', name: 'The Band' }],
      pages: [[show('a', '01-09-2026', ['X1', 'X2', 'X3'])]],
    });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(tidal.searches).to.deep.equal(['The Band X1']);
    expect(out.map((t) => t.id).sort()).to.deep.equal(['top1', 'top2', 'top3']);
  });

  it('backfills from the default mix without duplicating titles', async () => {
    const tidal = fakeTidal({
      catalog: [
        { id: 'live-top1', title: 'Top One' },
        { id: 't-new', title: 'New Song' },
      ],
    });
    const sf = fakeSetlistFm({
      artists: [{ mbid: 'm1', name: 'The Band' }],
      pages: [[show('a', '01-09-2026', ['Top One', 'New Song'])]],
    });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(out.slice(0, 2).map((t) => t.id)).to.deep.equal(['live-top1', 't-new']);
    expect(out.map((t) => t.id)).to.not.include('top1');
    expect(out.map((t) => t.id)).to.include.members(['top2', 'top3']);
    expect(out.length).to.be.at.most(5);
  });

  it('uses the default mix when no setlist.fm artist matches exactly', async () => {
    const tidal = fakeTidal();
    const sf = fakeSetlistFm({ artists: [{ mbid: 'm-x', name: 'The Band Tribute' }] });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(sf.pagesRequested).to.deep.equal([]);
    expect(out.map((t) => t.id).sort()).to.deep.equal(['top1', 'top2', 'top3']);
  });

  it('falls back to the CSV query when the TIDAL name has no exact match', async () => {
    const tidal = fakeTidal({ catalog: [{ id: 't1', title: 'Hit' }] });
    let calls = 0;
    const setlistFm = {
      async searchArtists(name: string) {
        calls += 1;
        return name === 'Band CSV' ? [{ mbid: 'm1', name: 'Band CSV' }] : [];
      },
      async getArtistSetlists() {
        return [show('a', '01-09-2026', ['Hit'])];
      },
    } as unknown as SetlistFmClient;
    const out = await selectSetlistTracksForArtistRow(
      { tidal: tidal.client, setlistFm, rng },
      { ...row, query: 'Band CSV' },
    );
    expect(calls).to.equal(2);
    expect(out[0]!.id).to.equal('t1');
  });

  it('falls back to the default mix when setlist.fm throws', async () => {
    const tidal = fakeTidal();
    const sf = fakeSetlistFm({ fail: true });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(out.map((t) => t.id).sort()).to.deep.equal(['top1', 'top2', 'top3']);
  });

  it('fetches page 2 only when page 1 is full but has too few non-empty shows', async () => {
    const emptyPage = Array.from({ length: 20 }, (_, i) =>
      show(`e${i}`, `${String(20 - i).padStart(2, '0')}-09-2026`, []),
    );
    const tidal = fakeTidal({ catalog: [{ id: 't1', title: 'Hit' }] });
    const sf = fakeSetlistFm({
      artists: [{ mbid: 'm1', name: 'The Band' }],
      pages: [emptyPage, [show('old', '01-08-2026', ['Hit'])]],
    });
    const out = await selectSetlistTracksForArtistRow({ tidal: tidal.client, setlistFm: sf.client, rng }, row);
    expect(sf.pagesRequested).to.deep.equal([1, 2]);
    expect(out[0]!.id).to.equal('t1');
  });
});
