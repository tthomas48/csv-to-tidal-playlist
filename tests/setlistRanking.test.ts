import { expect } from 'chai';
import type { Setlist } from '../src/setlistfm/client.js';
import {
  parseSetlistDate,
  pickSetlistArtist,
  rankSetlistSongs,
  recentNonEmptySetlists,
} from '../src/setlistRanking.js';

function show(id: string, eventDate: string, names: string[], tape: string[] = []): Setlist {
  return {
    id,
    eventDate,
    songs: [
      ...tape.map((name) => ({ name, tape: true })),
      ...names.map((name) => ({ name, tape: false })),
    ],
  };
}

describe('pickSetlistArtist', () => {
  const candidates = [
    { mbid: 'm-tribute', name: 'The Band Tribute' },
    { mbid: 'm-band', name: 'The Band' },
    { mbid: 'm-csv', name: 'Band, The' },
  ];

  it('prefers exact case-insensitive match on TIDAL name', () => {
    expect(pickSetlistArtist('  the   BAND ', 'Band, The', candidates)?.mbid).to.equal('m-band');
  });

  it('falls back to exact match on CSV query', () => {
    expect(pickSetlistArtist('Unknown', 'band, the', candidates)?.mbid).to.equal('m-csv');
  });

  it('returns null instead of guessing', () => {
    expect(pickSetlistArtist('Band', 'Band', candidates)).to.equal(null);
  });
});

describe('parseSetlistDate', () => {
  it('parses dd-MM-yyyy', () => {
    expect(parseSetlistDate('23-08-1964')).to.equal(Date.UTC(1964, 7, 23));
  });
  it('returns null for garbage', () => {
    expect(parseSetlistDate('1964-08-23')).to.equal(null);
    expect(parseSetlistDate('')).to.equal(null);
  });
});

describe('recentNonEmptySetlists', () => {
  it('skips empty and tape-only shows, sorts newest first, caps count', () => {
    const out = recentNonEmptySetlists(
      [
        show('future', '30-12-2026', []),
        show('tape-only', '20-09-2026', [], ['Intro']),
        show('older', '01-09-2026', ['A']),
        show('newest', '15-09-2026', ['B']),
        show('oldest', '01-08-2026', ['C']),
      ],
      2,
    );
    expect(out.map((s) => s.id)).to.deep.equal(['newest', 'older']);
  });
});

describe('rankSetlistSongs', () => {
  it('ranks by play count across the window, ignoring shows beyond it', () => {
    const ranked = rankSetlistSongs(
      [
        show('s1', '10-09-2026', ['Opener', 'Hit', 'Deep Cut']),
        show('s2', '09-09-2026', ['Opener', 'Hit']),
        show('s3', '08-09-2026', ['Hit', 'Rarity']),
        show('s4', '01-01-2020', ['Old Song', 'Old Song 2', 'Old Song 3']),
      ],
      3,
    );
    expect(ranked.map((r) => [r.name, r.plays])).to.deep.equal([
      ['Hit', 3],
      ['Opener', 2],
      ['Deep Cut', 1],
      ['Rarity', 1],
    ]);
  });

  it('breaks ties by most recent show, then position in that show', () => {
    const ranked = rankSetlistSongs(
      [show('new', '02-09-2026', ['Second', 'First']), show('old', '01-09-2026', ['Older'])],
      5,
    );
    expect(ranked.map((r) => r.name)).to.deep.equal(['Second', 'First', 'Older']);
  });

  it('excludes tape songs and counts reprises once per show', () => {
    const ranked = rankSetlistSongs(
      [
        show('a', '02-09-2026', ['Song', 'Song (Reprise)', 'Other'], ['Walk-on Music']),
        show('b', '01-09-2026', ['Other']),
      ],
      5,
    );
    expect(ranked.find((r) => r.name === 'Walk-on Music')).to.equal(undefined);
    expect(ranked.find((r) => r.key === 'song')?.plays).to.equal(1);
    expect(ranked[0]!.name).to.equal('Other');
  });

  it('groups punctuation variants and keeps name from the newest show', () => {
    const ranked = rankSetlistSongs(
      [show('a', '02-09-2026', ["Don't Stop"]), show('b', '01-09-2026', ['Dont Stop'])],
      5,
    );
    expect(ranked).to.have.length(1);
    expect(ranked[0]!.name).to.equal("Don't Stop");
    expect(ranked[0]!.plays).to.equal(2);
  });

  it('carries cover artist through', () => {
    const ranked = rankSetlistSongs(
      [
        {
          id: 'c',
          eventDate: '01-09-2026',
          songs: [{ name: 'Blitzkrieg Bop', tape: false, coverArtist: 'Ramones' }],
        },
      ],
      5,
    );
    expect(ranked[0]!.coverArtist).to.equal('Ramones');
  });

  it('returns [] when no shows have songs', () => {
    expect(rankSetlistSongs([show('e', '01-09-2026', [])], 5)).to.deep.equal([]);
  });
});
