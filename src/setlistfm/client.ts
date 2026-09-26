import { fetchTextWithRetry } from '../httpRetry.js';
import { RequestGate } from '../rateLimit.js';

export type SetlistFmArtist = {
  mbid: string;
  name: string;
};

export type SetlistSong = {
  name: string;
  /** Played from a recording, not performed live. */
  tape: boolean;
  /** Original artist name when the song is a cover. */
  coverArtist?: string;
};

export type Setlist = {
  id: string;
  /** `dd-MM-yyyy` as returned by setlist.fm. */
  eventDate: string;
  /** Main set(s) then encores, flattened in performance order. */
  songs: SetlistSong[];
};

export type SetlistFmClientConfig = {
  apiKey: string;
  apiBase: string;
  minIntervalMs: number;
};

export class SetlistFmApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = 'SetlistFmApiError';
  }
}

export class SetlistFmClient {
  private gate: RequestGate;

  constructor(
    private readonly cfg: SetlistFmClientConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.gate = new RequestGate(cfg.minIntervalMs);
  }

  /** Returns `null` on 404 (setlist.fm answers "no results" with 404). */
  private async getJson(url: string): Promise<unknown | null> {
    const res = await fetchTextWithRetry(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json', 'x-api-key': this.cfg.apiKey },
      },
      { gate: this.gate, fetchImpl: this.fetchImpl },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new SetlistFmApiError(`setlist.fm GET ${url} → ${res.status}`, res.status, res.text);
    }
    return res.text ? (JSON.parse(res.text) as unknown) : null;
  }

  async searchArtists(name: string): Promise<SetlistFmArtist[]> {
    const q = encodeURIComponent(name);
    const doc = (await this.getJson(
      `${this.cfg.apiBase}/search/artists?artistName=${q}&p=1&sort=relevance`,
    )) as { artist?: unknown } | null;
    return asList(doc?.artist)
      .map((a) => {
        const r = a as { mbid?: unknown; name?: unknown };
        return typeof r.mbid === 'string' && typeof r.name === 'string'
          ? { mbid: r.mbid, name: r.name }
          : null;
      })
      .filter((a): a is SetlistFmArtist => a != null);
  }

  /** Newest first, 20 per page. */
  async getArtistSetlists(mbid: string, page = 1): Promise<Setlist[]> {
    const doc = (await this.getJson(
      `${this.cfg.apiBase}/artist/${encodeURIComponent(mbid)}/setlists?p=${page}`,
    )) as { setlist?: unknown } | null;
    return asList(doc?.setlist).map(parseSetlist);
  }
}

function asList(v: unknown): unknown[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

export function parseSetlist(raw: unknown): Setlist {
  const r = raw as {
    id?: unknown;
    eventDate?: unknown;
    sets?: { set?: unknown };
    set?: unknown;
  };
  const sets = asList(r.sets?.set ?? r.set);
  const songs: SetlistSong[] = [];
  for (const s of sets) {
    for (const song of asList((s as { song?: unknown }).song)) {
      const sg = song as { name?: unknown; tape?: unknown; cover?: { name?: unknown } };
      const name = typeof sg.name === 'string' ? sg.name.trim() : '';
      if (!name) continue;
      const coverArtist = typeof sg.cover?.name === 'string' ? sg.cover.name : undefined;
      songs.push({ name, tape: sg.tape === true, ...(coverArtist ? { coverArtist } : {}) });
    }
  }
  return {
    id: String(r.id ?? ''),
    eventDate: String(r.eventDate ?? ''),
    songs,
  };
}
