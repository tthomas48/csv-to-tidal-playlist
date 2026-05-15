/**
 * Title normalization for deduping catalog variants (re-records, edits, feats).
 * Used only for grouping — display titles stay unchanged on `TrackSummary`.
 */

const TRAILING_BRACKET = /\s*[\(\[]([^\)\]]*)[\)\]]\s*$/;
const TRAILING_FEAT = /\s+((feat\.|ft\.|featuring)\s+.+)$/i;

function collapseWhitespace(s: string): string {
  return s.trim().replace(/\s+/g, ' ');
}

/** Strip trailing (…) / […] segments repeatedly (e.g. remasters, “Taylor’s Version”). */
export function stripTrailingBracketed(title: string, maxPasses = 8): string {
  let s = title;
  for (let i = 0; i < maxPasses; i++) {
    const next = s.replace(TRAILING_BRACKET, '').trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Remove a trailing `feat.` / `ft.` / `featuring` tail (case-insensitive). */
export function stripTrailingFeat(title: string): string {
  return title.replace(TRAILING_FEAT, '').trim();
}

/**
 * Canonical key for deduping: case-insensitive, collapsed whitespace,
 * no trailing bracket tags, no trailing feat. clause.
 */
export function canonicalTrackTitle(title: string): string {
  let s = collapseWhitespace(title);
  s = stripTrailingBracketed(s);
  s = stripTrailingFeat(s);
  s = stripTrailingBracketed(s);
  s = stripTrailingFeat(s);
  return s.toLocaleLowerCase('en-US');
}

/** First occurrence per canonical title wins (preserves popularity/API order). */
export function dedupeTracksPreserveOrder<T extends { id: string; title: string }>(tracks: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const t of tracks) {
    const key = canonicalTrackTitle(t.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}
