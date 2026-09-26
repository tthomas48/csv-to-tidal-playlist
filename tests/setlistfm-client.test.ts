import { expect } from 'chai';
import { SetlistFmApiError, SetlistFmClient, parseSetlist } from '../src/setlistfm/client.js';

const BASE = 'https://api.setlist.fm/rest/1.0';

function client(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  return new SetlistFmClient(
    { apiKey: 'key-123', apiBase: BASE, minIntervalMs: 0 },
    fetchImpl as unknown as typeof fetch,
  );
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('SetlistFmClient', () => {
  it('searchArtists sends api key + JSON accept and parses artists', async () => {
    const c = client(async (url, init) => {
      expect(url).to.equal(`${BASE}/search/artists?artistName=Foo%20Fighters&p=1&sort=relevance`);
      const h = init?.headers as Record<string, string>;
      expect(h['x-api-key']).to.equal('key-123');
      expect(h.Accept).to.equal('application/json');
      return json({
        artist: [
          { mbid: 'm1', name: 'Foo Fighters', sortName: 'Foo Fighters' },
          { mbid: 'm2', name: 'Foo Fighters Tribute' },
          { name: 'no mbid' },
        ],
        total: 3,
        page: 1,
        itemsPerPage: 30,
      });
    });
    const artists = await c.searchArtists('Foo Fighters');
    expect(artists).to.deep.equal([
      { mbid: 'm1', name: 'Foo Fighters' },
      { mbid: 'm2', name: 'Foo Fighters Tribute' },
    ]);
  });

  it('searchArtists returns [] on 404 (no results)', async () => {
    const c = client(async () => new Response('{"code":404}', { status: 404 }));
    expect(await c.searchArtists('nobody')).to.deep.equal([]);
  });

  it('getArtistSetlists requests the page and parses sets.set', async () => {
    const c = client(async (url) => {
      expect(url).to.equal(`${BASE}/artist/m1/setlists?p=2`);
      return json({
        setlist: [
          {
            id: 's1',
            eventDate: '20-09-2026',
            sets: {
              set: [
                { song: [{ name: 'Intro', tape: true }, { name: 'Everlong' }] },
                { encore: 1, song: [{ name: 'Blitzkrieg Bop', cover: { mbid: 'x', name: 'Ramones' } }] },
              ],
            },
          },
          { id: 's2', eventDate: '01-10-2026', sets: { set: [] } },
        ],
        total: 2,
        page: 2,
        itemsPerPage: 20,
      });
    });
    const setlists = await c.getArtistSetlists('m1', 2);
    expect(setlists).to.have.length(2);
    expect(setlists[0]).to.deep.equal({
      id: 's1',
      eventDate: '20-09-2026',
      songs: [
        { name: 'Intro', tape: true },
        { name: 'Everlong', tape: false },
        { name: 'Blitzkrieg Bop', tape: false, coverArtist: 'Ramones' },
      ],
    });
    expect(setlists[1]!.songs).to.deep.equal([]);
  });

  it('getArtistSetlists throws SetlistFmApiError on 403', async () => {
    const c = client(async () => new Response('forbidden', { status: 403 }));
    try {
      await c.getArtistSetlists('m1');
      expect.fail('expected throw');
    } catch (e) {
      expect(e).to.be.instanceOf(SetlistFmApiError);
      expect((e as SetlistFmApiError).status).to.equal(403);
    }
  });

  it('retries 429 through the shared helper', async () => {
    let n = 0;
    const c = client(async () => {
      n += 1;
      if (n === 1) return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
      return json({ artist: [{ mbid: 'm1', name: 'A' }] });
    });
    expect(await c.searchArtists('A')).to.deep.equal([{ mbid: 'm1', name: 'A' }]);
    expect(n).to.equal(2);
  });
});

describe('parseSetlist', () => {
  it('accepts the documented top-level `set` array and skips blank song names', () => {
    const s = parseSetlist({
      id: 'x',
      eventDate: '01-01-2026',
      set: [{ song: [{ name: '  ' }, { name: 'Song A' }] }],
    });
    expect(s.songs).to.deep.equal([{ name: 'Song A', tape: false }]);
  });

  it('accepts a single set object instead of an array', () => {
    const s = parseSetlist({ id: 'y', eventDate: '', sets: { set: { song: { name: 'Solo' } } } });
    expect(s.songs).to.deep.equal([{ name: 'Solo', tape: false }]);
  });
});
