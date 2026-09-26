import type { TrackSummary } from './tidal/client.js';
import { canonicalTrackTitle } from './trackDedupe.js';

const VERSION_DASH_SUFFIX =
  /\s+-\s+[^-]*\b(remaster(ed)?|live|version|edit|mono|stereo|demo|acoustic|single|radio)\b[^-]*$/i;

/**
 * Looser key than `canonicalTrackTitle` for matching fan-entered setlist song names to catalog
 * titles: also drops ` - Remastered 2011` style suffixes, diacritics, apostrophes/quotes and other
 * punctuation, and treats `&` as `and`.
 */
export function songMatchKey(title: string): string {
  let s = title.replace(VERSION_DASH_SUFFIX, '');
  s = canonicalTrackTitle(s);
  s = s.normalize('NFKD').replace(/\p{M}/gu, '');
  s = s.replace(/['’‘`´"“”]/g, '');
  s = s.replace(/&/g, ' and ');
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return s.trim().replace(/\s+/g, ' ');
}
