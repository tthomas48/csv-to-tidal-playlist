import type { AppConfig } from '../config.js';
import type { JsonApiDocument, JsonApiResource } from '../types.js';
import { asArray, findIncluded, hydrateIdentifiers } from '../jsonapi.js';
import { RequestGate, computeBackoffMs, parseRetryAfterMs, sleep } from '../rateLimit.js';

const JSON_HEADERS = {
  Accept: 'application/vnd.api+json',
  'Content-Type': 'application/vnd.api+json',
} as const;

/** TIDAL Open API limit for `POST …/playlists/{id}/relationships/items` `data` array size. */
export const PLAYLIST_ITEMS_MAX_PER_REQUEST = 20;

export type ArtistSummary = {
  id: string;
  name: string;
  popularity?: number;
};

export type TrackSummary = {
  id: string;
  title: string;
};

export class TidalApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = 'TidalApiError';
  }
}

export class TidalClient {
  private gate: RequestGate;
  private accessToken: string;

  constructor(
    private readonly cfg: AppConfig,
    accessToken: string,
    minIntervalMs?: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.accessToken = accessToken;
    this.gate = new RequestGate(minIntervalMs ?? cfg.minIntervalMs);
  }

  setAccessToken(token: string): void {
    this.accessToken = token;
  }

  private async requestJson(
    method: string,
    url: string,
    body?: unknown,
    attempt = 0,
  ): Promise<unknown> {
    return this.gate.schedule(async () => {
      const headers: Record<string, string> = {
        ...JSON_HEADERS,
        Authorization: `Bearer ${this.accessToken}`,
      };
      const res = await this.fetchImpl(url, {
        method,
        headers,
        body: body == null ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        const ra = parseRetryAfterMs(res.headers.get('retry-after'), Date.now());
        const backoff = ra ?? computeBackoffMs(attempt, 500, 30_000);
        if (attempt < 6) {
          await sleep(backoff);
          return this.requestJson(method, url, body, attempt + 1);
        }
      }
      if (!res.ok) {
        throw new TidalApiError(`TIDAL API ${method} ${url} → ${res.status}`, res.status, text);
      }
      if (!text) return null;
      return JSON.parse(text) as unknown;
    });
  }

  /** Returns artist hits for a free-text query (search results order). */
  async searchArtists(query: string, limit: number): Promise<ArtistSummary[]> {
    const q = encodeURIComponent(query);
    const cc = encodeURIComponent(this.cfg.countryCode);
    const url = `${this.cfg.apiBase}/searchResults/${q}/relationships/artists?countryCode=${cc}&include=artists`;
    const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
    const artists = hydrateIdentifiers(doc, doc.included).filter((a) => a.type === 'artists');
    return artists.slice(0, limit).map(parseArtist);
  }

  async getArtistTopTracks(artistId: string, limit: number): Promise<TrackSummary[]> {
    const cc = encodeURIComponent(this.cfg.countryCode);
    const url = `${this.cfg.apiBase}/artists/${encodeURIComponent(
      artistId,
    )}/relationships/tracks?countryCode=${cc}&collapseBy=NONE&include=tracks`;
    const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
    const trackRefs = asArray(doc.data).filter((d) => (d as { type?: string }).type === 'tracks');
    const fromIncluded = trackRefs
      .map((t) => {
        const id = (t as { id: string }).id;
        const full = findIncluded(doc.included, 'tracks', id) ?? (t as JsonApiResource);
        return parseTrack(full);
      })
      .filter(Boolean) as TrackSummary[];
    return fromIncluded.slice(0, limit);
  }

  async createPlaylist(name: string, description?: string): Promise<string> {
    const cc = encodeURIComponent(this.cfg.countryCode);
    const url = `${this.cfg.apiBase}/playlists?countryCode=${cc}`;
    const payload = {
      data: {
        type: 'playlists',
        attributes: {
          name,
          description: description ?? '',
          accessType: 'PUBLIC',
        },
      },
    };
    const doc = (await this.requestJson('POST', url, payload)) as JsonApiDocument;
    const id = (asArray(doc.data)[0] as { id?: string })?.id;
    if (!id) throw new TidalApiError('Playlist create: missing id in response', 500);
    return id;
  }

  async addTracksToPlaylist(playlistId: string, trackIds: string[]): Promise<void> {
    if (trackIds.length === 0) return;
    const cc = encodeURIComponent(this.cfg.countryCode);
    const baseUrl = `${this.cfg.apiBase}/playlists/${encodeURIComponent(
      playlistId,
    )}/relationships/items?countryCode=${cc}`;
    const max = PLAYLIST_ITEMS_MAX_PER_REQUEST;
    for (let i = 0; i < trackIds.length; i += max) {
      const slice = trackIds.slice(i, i + max);
      const payload = {
        data: slice.map((id) => ({ type: 'tracks', id })),
      };
      await this.requestJson('POST', baseUrl, payload);
    }
  }
}

function parseArtist(r: JsonApiResource): ArtistSummary {
  const name = String(r.attributes?.name ?? r.id);
  const popularity = r.attributes?.popularity as number | undefined;
  return { id: r.id, name, popularity };
}

function parseTrack(r: JsonApiResource): TrackSummary | null {
  const title = r.attributes?.title;
  if (title == null) return null;
  return { id: r.id, title: String(title) };
}
