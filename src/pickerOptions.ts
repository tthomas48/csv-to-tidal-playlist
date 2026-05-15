import type { ArtistSummary, TrackSummary } from './tidal/client.js';
import { dedupeTracksPreserveOrder } from './trackDedupe.js';

export function formatArtistOption(artist: ArtistSummary, previewTracks: TrackSummary[]): string {
  const titles = dedupeTracksPreserveOrder(previewTracks)
    .slice(0, 2)
    .map((t) => t.title)
    .join(' · ');
  const pop =
    artist.popularity != null ? ` [pop ${Math.round(artist.popularity * 100)}%]` : '';
  const preview = titles || '(no preview tracks)';
  return `${artist.name}${pop} — ${preview}`;
}
