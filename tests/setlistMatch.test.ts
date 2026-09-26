import { expect } from 'chai';
import { findTrackForKey, matchSongsToTracks, songMatchKey } from '../src/setlistMatch.js';
import { TidalClient } from '../src/tidal/client.js';
import type { AppConfig } from '../src/config.js';

describe('songMatchKey', () => {
  it('ignores apostrophes, quotes and case', () => {
    expect(songMatchKey("Don't Stop Me Now")).to.equal(songMatchKey('DONT STOP ME NOW'));
    expect(songMatchKey('Don’t Stop Me Now')).to.equal('dont stop me now');
    expect(songMatchKey('"Heroes"')).to.equal('heroes');
  });

  it('treats & as and, and strips other punctuation', () => {
    expect(songMatchKey('Rock & Roll')).to.equal(songMatchKey('Rock and Roll'));
    expect(songMatchKey('Hello, Goodbye!')).to.equal('hello goodbye');
    expect(songMatchKey('Mr. Brightside')).to.equal('mr brightside');
  });

  it('strips live / remaster / feat. suffixes and diacritics', () => {
    expect(songMatchKey('Everlong (Live)')).to.equal('everlong');
    expect(songMatchKey('Everlong - Remastered 2011')).to.equal('everlong');
    expect(songMatchKey('Everlong - Live at Wembley')).to.equal('everlong');
    expect(songMatchKey('Song feat. Someone')).to.equal('song');
    expect(songMatchKey('Café Crème')).to.equal('cafe creme');
  });

  it('keeps meaningful dash titles', () => {
    expect(songMatchKey('Part One - The Beginning')).to.equal('part one the beginning');
  });
});

describe('matchSongsToTracks', () => {
  const song = (name: string) => ({ name, key: songMatchKey(name) });

  it('matches ranked songs to first catalog track per key, preserving rank order', () => {
    const catalog = [
      { id: 't-live', title: 'Hit (Live)' },
      { id: 't-hit', title: 'Hit' },
      { id: 't-other', title: 'Other Song' },
    ];
    const { matched, unmatched } = matchSongsToTracks(
      [song('Other Song'), song('Hit'), song('Missing')],
      catalog,
      5,
    );
    expect(matched.map((m) => m.track.id)).to.deep.equal(['t-other', 't-live']);
    expect(unmatched.map((s) => s.name)).to.deep.equal(['Missing']);
  });

  it('stops at limit and does not report later songs as unmatched', () => {
    const catalog = [
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B' },
    ];
    const { matched, unmatched } = matchSongsToTracks([song('A'), song('B'), song('Zzz')], catalog, 2);
    expect(matched).to.have.length(2);
    expect(unmatched).to.deep.equal([]);
  });

  it('covers only match when the artist catalog has a version', () => {
    const cover = { name: 'Blitzkrieg Bop', key: songMatchKey('Blitzkrieg Bop'), coverArtist: 'Ramones' };
    const withVersion = matchSongsToTracks([cover], [{ id: 'c1', title: 'Blitzkrieg Bop' }], 5);
    expect(withVersion.matched[0]!.track.id).to.equal('c1');
    const without = matchSongsToTracks([cover], [{ id: 'x', title: 'Own Song' }], 5);
    expect(without.matched).to.deep.equal([]);
    expect(without.unmatched).to.have.length(1);
  });
});

describe('findTrackForKey', () => {
  it('returns the first track with an equal key only', () => {
    const tracks = [
      { id: '1', title: 'Everlong (Acoustic)' },
      { id: '2', title: 'Everlong' },
      { id: '3', title: 'Everlong Forever' },
    ];
    expect(findTrackForKey('everlong', tracks)?.id).to.equal('1');
    expect(findTrackForKey('nope', tracks)).to.equal(undefined);
  });
});

describe('TidalClient.searchArtistTracks', () => {
  const cfg = {
    clientId: 't',
    countryCode: 'US',
    apiBase: 'https://openapi.tidal.com/v2',
    minIntervalMs: 0,
  } as AppConfig;

  it('uses relationship data from search when present', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({
          data: [
            { id: 't1', type: 'tracks' },
            { id: 't2', type: 'tracks' },
          ],
          included: [
            {
              id: 't1',
              type: 'tracks',
              attributes: { title: 'Song' },
              relationships: { artists: { data: [{ id: 'other', type: 'artists' }] } },
            },
            {
              id: 't2',
              type: 'tracks',
              attributes: { title: 'Song' },
              relationships: { artists: { data: [{ id: 'art-1', type: 'artists' }] } },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const c = new TidalClient(cfg, 'tok', 0, fetchImpl);
    const out = await c.searchArtistTracks('Band Song', 'art-1');
    expect(out).to.deep.equal([{ id: 't2', title: 'Song' }]);
    expect(urls).to.have.length(1);
    expect(urls[0]).to.include('/searchResults/Band%20Song/relationships/tracks');
  });

  it('batch-fetches artists via GET /tracks when search lacks relationship data', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      if (url.includes('/searchResults/')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 't1', type: 'tracks' },
              { id: 't2', type: 'tracks' },
            ],
            included: [
              { id: 't1', type: 'tracks', attributes: { title: 'Song A' } },
              { id: 't2', type: 'tracks', attributes: { title: 'Song B' } },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 't1',
              type: 'tracks',
              relationships: { artists: { data: [{ id: 'art-1', type: 'artists' }] } },
            },
            {
              id: 't2',
              type: 'tracks',
              relationships: { artists: { data: [{ id: 'nope', type: 'artists' }] } },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const c = new TidalClient(cfg, 'tok', 0, fetchImpl);
    const out = await c.searchArtistTracks('q', 'art-1');
    expect(out).to.deep.equal([{ id: 't1', title: 'Song A' }]);
    expect(urls[1]).to.include('/tracks?');
    expect(urls[1]).to.include('include=artists');
    expect(urls[1]).to.include('filter[id]=t1&filter[id]=t2');
  });

  it('returns [] without a second call when search has no tracks', async () => {
    let n = 0;
    const fetchImpl = (async () => {
      n += 1;
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const c = new TidalClient(cfg, 'tok', 0, fetchImpl);
    expect(await c.searchArtistTracks('q', 'a')).to.deep.equal([]);
    expect(n).to.equal(1);
  });
});
