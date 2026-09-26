import type { AppConfig } from '../config.js';
import type { JsonApiDocument, JsonApiResource } from '../types.js';
import { asArray, findIncluded, hydrateIdentifiers } from '../jsonapi.js';
import { fetchTextWithRetry } from '../httpRetry.js';
import { RequestGate } from '../rateLimit.js';

const JSON_HEADERS = {
  Accept: 'application/vnd.api+json',
  'Content-Type': 'application/vnd.api+json',
} as const;

/** TIDAL Open API limit for `POST …/playlists/{id}/relationships/items` `data` array size. */
export const PLAYLIST_ITEMS_MAX_PER_REQUEST = 20;

/** Same batch size for `DELETE …/relationships/items` (JSON:API `data` array). */
export const PLAYLIST_ITEMS_MAX_DELETE_PER_REQUEST = PLAYLIST_ITEMS_MAX_PER_REQUEST;

const PLAYLIST_LIST_PAGE_SIZE = 50;

/** Resource identifier for a playlist row (track or video, etc.). */
export type PlaylistItemRef = {
  type: string;
  id: string;
  /** Playlist-item row id from GET `…/relationships/items` (`meta.itemId`); required for DELETE. */
  itemId: string;
};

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

  private async requestJson(method: string, url: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {
      ...JSON_HEADERS,
      Authorization: `Bearer ${this.accessToken}`,
    };
    const res = await fetchTextWithRetry(
      url,
      { method, headers, body: body == null ? undefined : JSON.stringify(body) },
      { gate: this.gate, fetchImpl: this.fetchImpl },
    );
    if (!res.ok) {
      throw new TidalApiError(`TIDAL API ${method} ${url} → ${res.status}`, res.status, res.text);
    }
    if (!res.text) return null;
    return JSON.parse(res.text) as unknown;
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

  /** GET the first URL that isn't rejected with 400 (TIDAL has dropped params/includes over time). */
  private async getFirstAccepted(urls: string[]): Promise<JsonApiDocument> {
    for (let i = 0; ; i++) {
      try {
        return (await this.requestJson('GET', urls[i]!)) as JsonApiDocument;
      } catch (e) {
        if (!(e instanceof TidalApiError && e.status === 400) || i === urls.length - 1) throw e;
      }
    }
  }

  private artistTracksUrl(artistId: string, include: string): string {
    const cc = encodeURIComponent(this.cfg.countryCode);
    return `${this.cfg.apiBase}/artists/${encodeURIComponent(
      artistId,
    )}/relationships/tracks?countryCode=${cc}&collapseBy=NONE&include=${include}`;
  }

  /**
   * Up to `limit` tracks biased toward newest catalog releases.
   * Tries `include=tracks,albums` (with, then without `page[size]`), then `include=tracks` when
   * TIDAL rejects the albums include. Sorts by track `streamStartDate` / `releaseDate` /
   * `streamStartAt`, primary album `releaseDate`, then track `createdAt`.
   * If no dates are present, falls back to the relationship document order (same as top-tracks ordering).
   */
  async getArtistRecentTracks(artistId: string, limit: number): Promise<TrackSummary[]> {
    const withAlbums = this.artistTracksUrl(artistId, 'tracks,albums');
    const doc = await this.getFirstAccepted([
      `${withAlbums}&page[size]=100`,
      withAlbums,
      this.artistTracksUrl(artistId, 'tracks'),
    ]);
    return pickRecentTracksFromRelationshipDoc(doc, limit);
  }

  /** Up to `maxTracks` of the artist's tracks in relationship order, following `links.next`. */
  async getArtistCatalogTracks(artistId: string, maxTracks: number): Promise<TrackSummary[]> {
    const out: TrackSummary[] = [];
    const seen = new Set<string>();
    let url: string | undefined = this.artistTracksUrl(artistId, 'tracks');
    while (url && out.length < maxTracks) {
      const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
      for (const r of hydrateIdentifiers(doc, doc.included)) {
        if (r.type !== 'tracks' || seen.has(r.id)) continue;
        const t = parseTrack(r);
        if (!t) continue;
        seen.add(t.id);
        out.push(t);
      }
      url = doc.links?.next ? resolveJsonApiNextUrl(this.cfg.apiBase, doc.links.next) : undefined;
    }
    return out.slice(0, maxTracks);
  }

  /**
   * Track search restricted to tracks credited to `artistId`, in search-result order.
   * Search only supports `include=tracks`, so artist credits come from relationship data when
   * present, otherwise from one batched `GET /tracks?filter[id]=…&include=artists`.
   */
  async searchArtistTracks(query: string, artistId: string, limit = 10): Promise<TrackSummary[]> {
    const q = encodeURIComponent(query);
    const cc = encodeURIComponent(this.cfg.countryCode);
    const url = `${this.cfg.apiBase}/searchResults/${q}/relationships/tracks?countryCode=${cc}&include=tracks`;
    const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
    const hits = hydrateIdentifiers(doc, doc.included)
      .filter((r) => r.type === 'tracks')
      .slice(0, limit);
    if (hits.length === 0) return [];

    let artistIdsByTrack = new Map(hits.map((r) => [r.id, relationshipResourceIds(r, 'artists')]));
    if (hits.some((r) => artistIdsByTrack.get(r.id)!.length === 0)) {
      const ids = hits.map((r) => `filter[id]=${encodeURIComponent(r.id)}`).join('&');
      const tracksDoc = (await this.requestJson(
        'GET',
        `${this.cfg.apiBase}/tracks?countryCode=${cc}&include=artists&${ids}`,
      )) as JsonApiDocument;
      artistIdsByTrack = new Map(
        asArray(tracksDoc.data).map((r) => {
          const res = r as JsonApiResource;
          return [res.id, relationshipResourceIds(res, 'artists')];
        }),
      );
    }

    return hits
      .filter((r) => artistIdsByTrack.get(r.id)?.includes(artistId))
      .map(parseTrack)
      .filter(Boolean) as TrackSummary[];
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

  /**
   * Paginates GET `/playlists` with `filter[owners.id]`, returns playlist ids whose `name` equals `exactName`.
   * Pass the literal `"me"` for the authenticated user (TIDAL Open API); a concrete user id also works.
   */
  async findOwnedPlaylistIdsByName(ownerUserId: string, exactName: string): Promise<string[]> {
    const cc = encodeURIComponent(this.cfg.countryCode);
    const owner = encodeURIComponent(ownerUserId);
    const matches: string[] = [];
    const seen = new Set<string>();
    let url: string | undefined =
      `${this.cfg.apiBase}/playlists?countryCode=${cc}&filter[owners.id]=${owner}&page[size]=${PLAYLIST_LIST_PAGE_SIZE}`;
    while (url) {
      const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
      const rows = hydrateIdentifiers(doc, doc.included);
      for (const r of rows) {
        if (r.type !== 'playlists') continue;
        let plName = String(r.attributes?.name ?? '');
        if (!plName) {
          const full = await this.getPlaylistResource(r.id);
          plName = String(full?.attributes?.name ?? '');
        }
        if (plName === exactName && !seen.has(r.id)) {
          seen.add(r.id);
          matches.push(r.id);
        }
      }
      url = doc.links?.next ? resolveJsonApiNextUrl(this.cfg.apiBase, doc.links.next) : undefined;
    }
    return matches;
  }

  /** GET `/playlists/{id}` — used when collection responses are identifier-only stubs. */
  async getPlaylistResource(playlistId: string): Promise<JsonApiResource | null> {
    const cc = encodeURIComponent(this.cfg.countryCode);
    const url = `${this.cfg.apiBase}/playlists/${encodeURIComponent(playlistId)}?countryCode=${cc}`;
    const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
    const row = asArray(doc.data)[0] as JsonApiResource | undefined;
    if (!row || row.type !== 'playlists') return null;
    return findIncluded(doc.included, 'playlists', row.id) ?? row;
  }

  /**
   * All item resource identifiers (type + id) in playlist order, for DELETE payloads.
   */
  async getPlaylistItemResourceRefs(playlistId: string): Promise<PlaylistItemRef[]> {
    const cc = encodeURIComponent(this.cfg.countryCode);
    const refs: PlaylistItemRef[] = [];
    let url: string | undefined =
      `${this.cfg.apiBase}/playlists/${encodeURIComponent(
        playlistId,
      )}/relationships/items?countryCode=${cc}&page[size]=100`;
    while (url) {
      const doc = (await this.requestJson('GET', url)) as JsonApiDocument;
      for (const row of asArray(doc.data)) {
        const t = (row as { type?: string }).type;
        const id = (row as { id?: string }).id;
        const itemId = (row as { meta?: { itemId?: string } }).meta?.itemId;
        if (t && id && itemId) refs.push({ type: t, id, itemId });
      }
      url = doc.links?.next ? resolveJsonApiNextUrl(this.cfg.apiBase, doc.links.next) : undefined;
    }
    return refs;
  }

  async removePlaylistItems(playlistId: string, refs: PlaylistItemRef[]): Promise<void> {
    if (refs.length === 0) return;
    const cc = encodeURIComponent(this.cfg.countryCode);
    const baseUrl = `${this.cfg.apiBase}/playlists/${encodeURIComponent(
      playlistId,
    )}/relationships/items?countryCode=${cc}`;
    const max = PLAYLIST_ITEMS_MAX_DELETE_PER_REQUEST;
    for (let i = 0; i < refs.length; i += max) {
      const slice = refs.slice(i, i + max);
      const data = slice.map((ref) => {
        if (!ref.itemId) {
          throw new TidalApiError(
            `Playlist item DELETE requires meta.itemId (${ref.type}/${ref.id})`,
            400,
          );
        }
        return { type: ref.type, id: ref.id, meta: { itemId: ref.itemId } };
      });
      await this.requestJson('DELETE', baseUrl, { data });
    }
  }
}

/**
 * JSON:API `links.next` is sometimes a root-relative path (`/playlists?…`) while `apiBase` is
 * `https://host/…/v2`. Node `fetch` requires an absolute URL; join origin + api path prefix + href.
 */
function resolveJsonApiNextUrl(apiBase: string, href: string): string {
  const t = href.trim();
  if (!t) return t;
  if (t.startsWith('http://') || t.startsWith('https://')) return t;
  const base = apiBase.replace(/\/$/, '');
  if (t.startsWith('/')) {
    const root = new URL(base);
    const pathPrefix = root.pathname.replace(/\/+$/, '');
    return `${root.origin}${pathPrefix}${t}`;
  }
  return `${base}/${t}`;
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

function relationshipResourceIds(r: JsonApiResource, relationshipName: string): string[] {
  const data = (r as { relationships?: Record<string, { data?: unknown }> }).relationships?.[
    relationshipName
  ]?.data;
  return asArray(data)
    .map((d) => (d as { id?: unknown })?.id)
    .filter((id): id is string => typeof id === 'string');
}

function firstRelationshipResourceId(
  r: JsonApiResource,
  relationshipName: string,
): string | undefined {
  return relationshipResourceIds(r, relationshipName)[0];
}

function parseInstantMs(v: unknown): number {
  if (typeof v !== 'string' || !v.trim()) return 0;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : 0;
}

/** Best-effort release / stream time for sorting (newest first). */
function trackReleaseTimeMs(r: JsonApiResource, included: JsonApiResource[] | undefined): number {
  const attrs = r.attributes ?? {};
  for (const key of ['streamStartDate', 'releaseDate', 'streamStartAt'] as const) {
    const ms = parseInstantMs(attrs[key]);
    if (ms > 0) return ms;
  }
  const albumId = firstRelationshipResourceId(r, 'albums');
  if (albumId) {
    const album = findIncluded(included, 'albums', albumId);
    const ms = parseInstantMs(album?.attributes?.releaseDate);
    if (ms > 0) return ms;
  }
  return parseInstantMs(attrs.createdAt);
}

function dedupeTrackIdsPreserveOrder(tracks: TrackSummary[]): TrackSummary[] {
  const seen = new Set<string>();
  const out: TrackSummary[] = [];
  for (const t of tracks) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

function pickRecentTracksFromRelationshipDoc(doc: JsonApiDocument, limit: number): TrackSummary[] {
  const trackRefs = asArray(doc.data).filter((d) => (d as { type?: string }).type === 'tracks');
  type Row = { track: TrackSummary; ms: number; idx: number };
  const rows: Row[] = [];
  for (let idx = 0; idx < trackRefs.length; idx++) {
    const ref = trackRefs[idx]!;
    const id = (ref as { id: string }).id;
    const full = findIncluded(doc.included, 'tracks', id) ?? (ref as JsonApiResource);
    const track = parseTrack(full);
    if (!track) continue;
    rows.push({ track, ms: trackReleaseTimeMs(full, doc.included), idx });
  }
  if (rows.length === 0) return [];

  const allUndated = rows.every((r) => r.ms === 0);
  if (allUndated) {
    return dedupeTrackIdsPreserveOrder(rows.map((r) => r.track)).slice(0, limit);
  }

  rows.sort((a, b) => b.ms - a.ms || a.idx - b.idx);
  const out: TrackSummary[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.track.id)) continue;
    seen.add(r.track.id);
    out.push(r.track);
    if (out.length >= limit) break;
  }
  return out;
}
