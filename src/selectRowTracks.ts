import type { TidalClient, TrackSummary } from './tidal/client.js';
import { createCryptoRng, sampleUnique } from './randomSample.js';
import { canonicalTrackTitle, dedupeTracksPreserveOrder } from './trackDedupe.js';

/**
 * Picks up to five tracks: two random from the deduped TIDAL “top five” slice, three random from
 * the ten most recent catalog tracks (excluding titles that duplicate the deduped top slice).
 * Backfills from remaining deduped-top then recent-filtered tracks until five unique ids or exhausted.
 */
export async function selectTracksForArtistRow(
  client: TidalClient,
  artistId: string,
  rawTopFive: TrackSummary[],
  rng: () => number = createCryptoRng(),
): Promise<TrackSummary[]> {
  const dedupedTop = dedupeTracksPreserveOrder(rawTopFive);
  if (dedupedTop.length === 0) return [];

  const fromTop = sampleUnique(dedupedTop, 2, rng);
  const topKeys = new Set(dedupedTop.map((t) => canonicalTrackTitle(t.title)));

  let recentRaw: TrackSummary[] = [];
  try {
    recentRaw = await client.getArtistRecentTracks(artistId, 10);
  } catch (e) {
    console.warn(`[recent-tracks] artist ${artistId}:`, e);
  }

  const recentDeduped = dedupeTracksPreserveOrder(recentRaw);
  const filteredRecent = recentDeduped.filter((t) => !topKeys.has(canonicalTrackTitle(t.title)));
  const fromRecent = sampleUnique(filteredRecent, 3, rng);

  const merged: TrackSummary[] = [];
  const seen = new Set<string>();
  const push = (t: TrackSummary) => {
    if (seen.has(t.id)) return;
    if (merged.length >= 5) return;
    seen.add(t.id);
    merged.push(t);
  };

  for (const t of fromTop) push(t);
  for (const t of fromRecent) push(t);
  for (const t of dedupedTop) push(t);
  for (const t of filteredRecent) push(t);

  return merged.slice(0, 5);
}
