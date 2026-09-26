import { expect } from 'chai';
import { TidalClient } from '../src/tidal/client.js';
import type { AppConfig } from '../src/config.js';

function cfg(): AppConfig {
  return {
    clientId: 'test',
    countryCode: 'US',
    apiBase: 'https://openapi.tidal.com/v2',
    authAuthorizeUrl: 'https://login.tidal.com/authorize',
    authTokenUrl: 'https://auth.tidal.com/v1/oauth2/token',
    scopes: 'x',
    redirectHost: '127.0.0.1',
    redirectPort: 8765,
    redirectUri: 'http://127.0.0.1:8765/callback',
    tunnel: false,
    tokenPath: '/tmp/tokens.json',
    minIntervalMs: 0,
    setlistFmApiBase: 'https://api.setlist.fm/rest/1.0',
    setlistFmMinIntervalMs: 0,
  };
}

describe('TidalClient (mock fetch)', () => {
  it('searchArtists parses relationship + included', async () => {
    const mockFetch = async (url: string) => {
      expect(url).to.include('/searchResults/');
      expect(url).to.include('relationships/artists');
      return new Response(
        JSON.stringify({
          data: [
            { id: '1', type: 'artists' },
            { id: '2', type: 'artists' },
          ],
          included: [
            { id: '1', type: 'artists', attributes: { name: 'A', popularity: 0.5 } },
            { id: '2', type: 'artists', attributes: { name: 'B', popularity: 0.6 } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const artists = await c.searchArtists('q', 1);
    expect(artists).to.have.length(1);
    expect(artists[0]!.name).to.equal('A');
  });

  it('getArtistTopTracks maps included tracks', async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: 't1', type: 'tracks' },
            { id: 't2', type: 'tracks' },
          ],
          included: [
            { id: 't1', type: 'tracks', attributes: { title: 'One' } },
            { id: 't2', type: 'tracks', attributes: { title: 'Two' } },
          ],
        }),
        { status: 200 },
      );
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const tracks = await c.getArtistTopTracks('artist', 2);
    expect(tracks.map((t) => t.title)).to.deep.equal(['One', 'Two']);
  });

  it('getArtistRecentTracks requests tracks+albums, sorts by releaseDate desc', async () => {
    const mockFetch = async (url: string) => {
      expect(String(url)).to.include('/artists/artist-1/relationships/tracks');
      expect(String(url)).to.include('include=tracks,albums');
      expect(String(url)).to.include('page[size]=100');
      return new Response(
        JSON.stringify({
          data: [
            { id: 't-old', type: 'tracks' },
            { id: 't-new', type: 'tracks' },
            { id: 't-mid', type: 'tracks' },
          ],
          included: [
            {
              id: 't-old',
              type: 'tracks',
              attributes: { title: 'Old Hit' },
              relationships: {
                albums: { data: [{ type: 'albums', id: 'a-old' }] },
              },
            },
            {
              id: 't-new',
              type: 'tracks',
              attributes: { title: 'New Single' },
              relationships: {
                albums: { data: [{ type: 'albums', id: 'a-new' }] },
              },
            },
            {
              id: 't-mid',
              type: 'tracks',
              attributes: { title: 'Mid' },
              relationships: {
                albums: { data: [{ type: 'albums', id: 'a-mid' }] },
              },
            },
            { id: 'a-old', type: 'albums', attributes: { releaseDate: '2020-01-01T00:00:00.000Z' } },
            { id: 'a-new', type: 'albums', attributes: { releaseDate: '2024-06-01T00:00:00.000Z' } },
            { id: 'a-mid', type: 'albums', attributes: { releaseDate: '2022-03-15T00:00:00.000Z' } },
          ],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const tracks = await c.getArtistRecentTracks('artist-1', 2);
    expect(tracks.map((t) => t.id)).to.deep.equal(['t-new', 't-mid']);
  });

  it('getArtistRecentTracks falls back to relationship order when no dates', async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: 'x', type: 'tracks' },
            { id: 'y', type: 'tracks' },
          ],
          included: [
            { id: 'x', type: 'tracks', attributes: { title: 'A' } },
            { id: 'y', type: 'tracks', attributes: { title: 'B' } },
          ],
        }),
        { status: 200 },
      );
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const tracks = await c.getArtistRecentTracks('a', 5);
    expect(tracks.map((t) => t.title)).to.deep.equal(['A', 'B']);
  });

  it('getArtistRecentTracks retries without page[size] on 400', async () => {
    let n = 0;
    const mockFetch = async (url: string) => {
      n += 1;
      if (n === 1) {
        expect(String(url)).to.include('page[size]=100');
        return new Response('bad', { status: 400 });
      }
      expect(String(url)).to.include('include=tracks,albums');
      expect(String(url)).to.not.include('page[size]');
      return new Response(
        JSON.stringify({
          data: [{ id: 'z', type: 'tracks' }],
          included: [{ id: 'z', type: 'tracks', attributes: { title: 'Z' } }],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const tracks = await c.getArtistRecentTracks('a', 3);
    expect(tracks.map((t) => t.title)).to.deep.equal(['Z']);
    expect(n).to.equal(2);
  });

  it('getArtistRecentTracks falls back to include=tracks and sorts by createdAt when albums include is rejected', async () => {
    const urls: string[] = [];
    const mockFetch = async (url: string) => {
      urls.push(String(url));
      if (String(url).includes('include=tracks,albums')) {
        return new Response(
          '{"errors":[{"detail":"Invalid include path \'albums\'"}]}',
          { status: 400 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            { id: 'old', type: 'tracks' },
            { id: 'new', type: 'tracks' },
          ],
          included: [
            { id: 'old', type: 'tracks', attributes: { title: 'Old', createdAt: '2008-09-03T09:41:38Z' } },
            { id: 'new', type: 'tracks', attributes: { title: 'New', createdAt: '2025-05-01T00:00:00Z' } },
          ],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const tracks = await c.getArtistRecentTracks('a', 5);
    expect(tracks.map((t) => t.id)).to.deep.equal(['new', 'old']);
    expect(urls).to.have.length(3);
    expect(urls[2]).to.match(/include=tracks$/);
  });

  it('getArtistCatalogTracks follows links.next up to maxTracks', async () => {
    let n = 0;
    const page = (ids: string[], next?: string) =>
      new Response(
        JSON.stringify({
          data: ids.map((id) => ({ id, type: 'tracks' })),
          included: ids.map((id) => ({ id, type: 'tracks', attributes: { title: `T${id}` } })),
          links: next ? { next } : {},
        }),
        { status: 200 },
      );
    const mockFetch = async (url: string) => {
      n += 1;
      if (n === 1) {
        expect(String(url)).to.include('/artists/a/relationships/tracks');
        expect(String(url)).to.match(/include=tracks$/);
        return page(['1', '2'], '/artists/a/relationships/tracks?page%5Bcursor%5D=c1');
      }
      expect(String(url)).to.equal('https://openapi.tidal.com/v2/artists/a/relationships/tracks?page%5Bcursor%5D=c1');
      return page(['2', '3', '4'], '/artists/a/relationships/tracks?page%5Bcursor%5D=c2');
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const tracks = await c.getArtistCatalogTracks('a', 3);
    expect(tracks.map((t) => t.id)).to.deep.equal(['1', '2', '3']);
    expect(n).to.equal(2);
  });

  it('createPlaylist returns id', async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          data: { id: 'pl-1', type: 'playlists', attributes: { name: 'N' } },
        }),
        { status: 200 },
      );
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const id = await c.createPlaylist('N');
    expect(id).to.equal('pl-1');
  });

  it('addTracksToPlaylist sends chunks of at most 20 track ids per request', async () => {
    const batchSizes: number[] = [];
    const mockFetch = async (url: string, init?: RequestInit) => {
      if (String(url).includes('/relationships/items')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { data: { id: string }[] };
        batchSizes.push(body.data.length);
        return new Response('', { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const ids = Array.from({ length: 45 }, (_, i) => `t${i}`);
    await c.addTracksToPlaylist('pl-1', ids);
    expect(batchSizes).to.deep.equal([20, 20, 5]);
  });

  it('findOwnedPlaylistIdsByName paginates and filters exact title', async () => {
    let page = 0;
    const mockFetch = async (url: string) => {
      page += 1;
      if (page === 1) {
        expect(String(url)).to.include('/playlists?');
        expect(String(url)).to.include('owner-1');
        return new Response(
          JSON.stringify({
            data: [{ id: 'pl-a', type: 'playlists' }],
            included: [{ id: 'pl-a', type: 'playlists', attributes: { name: 'Other' } }],
            links: {
              next: 'https://openapi.tidal.com/v2/playlists?countryCode=US&page%5Bcursor%5D=c1',
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [{ id: 'pl-b', type: 'playlists' }],
          included: [{ id: 'pl-b', type: 'playlists', attributes: { name: 'Target' } }],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const ids = await c.findOwnedPlaylistIdsByName('owner-1', 'Target');
    expect(ids).to.deep.equal(['pl-b']);
    expect(page).to.equal(2);
  });

  it('findOwnedPlaylistIdsByName uses filter[owners.id]=me for authenticated-user listing', async () => {
    const mockFetch = async (url: string) => {
      expect(String(url)).to.match(/filter\[owners\.id\]=me|filter%5Bowners\.id%5D=me/);
      return new Response(
        JSON.stringify({
          data: [{ id: 'pl-x', type: 'playlists' }],
          included: [{ id: 'pl-x', type: 'playlists', attributes: { name: 'My Mix' } }],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const ids = await c.findOwnedPlaylistIdsByName('me', 'My Mix');
    expect(ids).to.deep.equal(['pl-x']);
  });

  it('findOwnedPlaylistIdsByName matches names on primary data without included', async () => {
    const mockFetch = async (url: string) => {
      expect(String(url)).to.include('/playlists?');
      return new Response(
        JSON.stringify({
          data: [
            { id: 'p1', type: 'playlists', attributes: { name: 'Alpha' } },
            { id: 'p2', type: 'playlists', attributes: { name: 'Beta' } },
          ],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const ids = await c.findOwnedPlaylistIdsByName('me', 'Beta');
    expect(ids).to.deep.equal(['p2']);
  });

  it('findOwnedPlaylistIdsByName GETs each playlist when collection returns identifier-only stubs', async () => {
    let detailGets = 0;
    const mockFetch = async (url: string) => {
      if (String(url).includes('/playlists?')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'stub-1', type: 'playlists' },
              { id: 'stub-2', type: 'playlists' },
            ],
          }),
          { status: 200 },
        );
      }
      if (String(url).includes('/playlists/stub-1?')) {
        detailGets += 1;
        return new Response(
          JSON.stringify({
            data: { id: 'stub-1', type: 'playlists', attributes: { name: 'Skip Me' } },
          }),
          { status: 200 },
        );
      }
      if (String(url).includes('/playlists/stub-2?')) {
        detailGets += 1;
        return new Response(
          JSON.stringify({
            data: { id: 'stub-2', type: 'playlists', attributes: { name: 'Wanted Title' } },
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const ids = await c.findOwnedPlaylistIdsByName('me', 'Wanted Title');
    expect(ids).to.deep.equal(['stub-2']);
    expect(detailGets).to.equal(2);
  });

  it('findOwnedPlaylistIdsByName resolves root-relative links.next against apiBase', async () => {
    let page = 0;
    const mockFetch = async (url: string) => {
      page += 1;
      if (page === 1) {
        return new Response(
          JSON.stringify({
            data: [],
            included: [],
            links: {
              next: '/playlists?countryCode=US&filter%5Bowners.id%5D=1&page%5Bsize%5D=50&page%5Bcursor%5D=abc',
            },
          }),
          { status: 200 },
        );
      }
      expect(String(url)).to.match(/^https:\/\/openapi\.tidal\.com\/v2\/playlists\?/);
      expect(String(url)).to.include('page%5Bcursor%5D=abc');
      return new Response(JSON.stringify({ data: [], included: [] }), { status: 200 });
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    await c.findOwnedPlaylistIdsByName('1', 'None');
    expect(page).to.equal(2);
  });

  it('getPlaylistItemResourceRefs follows links.next', async () => {
    let n = 0;
    const mockFetch = async (url: string) => {
      n += 1;
      if (n === 1) {
        expect(String(url)).to.include('/relationships/items');
        return new Response(
          JSON.stringify({
            data: [{ id: 't1', type: 'tracks', meta: { itemId: 'pi-1' } }],
            links: {
              next: 'https://openapi.tidal.com/v2/playlists/pl-x/relationships/items?page%5Bcursor%5D=n',
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            { id: 'v1', type: 'videos', meta: { itemId: 'pi-2' } },
            { id: 't2', type: 'tracks', meta: { itemId: 'pi-3' } },
          ],
        }),
        { status: 200 },
      );
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const refs = await c.getPlaylistItemResourceRefs('pl-x');
    expect(refs).to.deep.equal([
      { type: 'tracks', id: 't1', itemId: 'pi-1' },
      { type: 'videos', id: 'v1', itemId: 'pi-2' },
      { type: 'tracks', id: 't2', itemId: 'pi-3' },
    ]);
  });

  it('getPlaylistItemResourceRefs resolves root-relative links.next', async () => {
    let n = 0;
    const mockFetch = async (url: string) => {
      n += 1;
      if (n === 1) {
        return new Response(
          JSON.stringify({
            data: [{ id: 't1', type: 'tracks', meta: { itemId: 'pi-1' } }],
            links: {
              next: '/playlists/pl-x/relationships/items?page%5Bcursor%5D=n',
            },
          }),
          { status: 200 },
        );
      }
      expect(String(url)).to.equal(
        'https://openapi.tidal.com/v2/playlists/pl-x/relationships/items?page%5Bcursor%5D=n',
      );
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const refs = await c.getPlaylistItemResourceRefs('pl-x');
    expect(refs).to.deep.equal([{ type: 'tracks', id: 't1', itemId: 'pi-1' }]);
    expect(n).to.equal(2);
  });

  it('removePlaylistItems sends DELETE chunks of at most 20 refs', async () => {
    const batchSizes: number[] = [];
    const deleteBodies: { data: { id: string; meta: { itemId: string } }[] }[] = [];
    const methods: string[] = [];
    const mockFetch = async (url: string, init?: RequestInit) => {
      if (String(url).includes('/relationships/items')) {
        methods.push(init?.method ?? 'GET');
        if (init?.method === 'DELETE') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            data: { id: string; meta: { itemId: string } }[];
          };
          batchSizes.push(body.data.length);
          deleteBodies.push(body);
        }
        return new Response('', { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };
    const c = new TidalClient(cfg(), 'tok', 0, mockFetch as typeof fetch);
    const refs = Array.from({ length: 25 }, (_, i) => ({
      type: 'tracks',
      id: `t${i}`,
      itemId: `pi-${i}`,
    }));
    await c.removePlaylistItems('pl-1', refs);
    expect(methods.filter((m) => m === 'DELETE')).to.have.length(2);
    expect(batchSizes).to.deep.equal([20, 5]);
    expect(deleteBodies[0]!.data[0]).to.deep.equal({
      type: 'tracks',
      id: 't0',
      meta: { itemId: 'pi-0' },
    });
    expect(deleteBodies[1]!.data[0]).to.deep.equal({
      type: 'tracks',
      id: 't20',
      meta: { itemId: 'pi-20' },
    });
  });
});
