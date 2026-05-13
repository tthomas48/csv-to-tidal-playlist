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
});
