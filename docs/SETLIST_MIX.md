# Setlist mix design

`--mix setlist` builds each row from the songs an artist is actually playing live right now, using [setlist.fm](https://www.setlist.fm/) as the source. The default top + recent mix stays the default and is the backup for every row. Exact rules live in [BUSINESS_LOGIC.md](BUSINESS_LOGIC.md#setlist-mix---mix-setlist).

## Why setlist.fm

It is the only public API with per-show song lists. Songkick and Bandsintown expose tour dates but not songs; TIDAL, Spotify, and MusicBrainz have no setlists. The [setlist.fm API](https://api.setlist.fm/docs/1.0/index.html) is free for non-commercial use with an API key and is rate limited.

## Flow

```mermaid
flowchart TD
  pickArtist["TIDAL artist chosen (TUI or auto-first)"] --> mixMode{"--mix setlist?"}
  mixMode -->|no| defaultMix["selectTracksForArtistRow"]
  mixMode -->|yes| sfSearch["setlist.fm artist search, exact name"]
  sfSearch -->|no match or error| defaultMix
  sfSearch --> sfSetlists["Last N non-empty setlists"]
  sfSetlists --> rank["Rank by play count"]
  rank --> match["Match to artist TIDAL tracks"]
  match -->|"fewer than 5"| backfill["Backfill from default mix"]
  match -->|"5 found"| done["Row tracks"]
  backfill --> done
  defaultMix --> done
```

## Choices

- **Most-played across several shows, not the single latest show.** Setlists are entered by fans, so the newest show is often empty or partial, and one-off shows (festival short sets, special guests) skew a single list. Counting plays across the last N shows (default 5) reflects the current tour rotation and degrades gracefully.
- **Exact artist-name match only.** TIDAL does not expose MusicBrainz IDs, so the TIDAL artist and the setlist.fm artist can only be linked by name. A wrong guess would silently fill the playlist with another band's songs, so anything short of an exact name match falls back to the default mix.
- **Covers only when this artist has a version.** Matching never leaves the chosen TIDAL artist, so a live cover is included only if the artist recorded it.
- **Catalog first, bounded search second.** One catalog page (100 tracks) covers most setlists in a single call. Up to 5 artist-filtered searches pick up older songs not in that page, keeping per-row API cost small.
- **Opt-in and non-fatal.** Any setlist.fm problem logs a warning and the row uses the default mix.

## Modules

| Module | Role |
| --- | --- |
| `src/setlistfm/client.ts` | setlist.fm HTTP client (artist search, artist setlists, parsing `sets.set[].song[]`) |
| `src/setlistRanking.ts` | `pickSetlistArtist`, show window, `rankSetlistSongs` |
| `src/setlistMatch.ts` | `songMatchKey`, `matchSongsToTracks`, `findTrackForKey` |
| `src/selectSetlistTracks.ts` | Per-row orchestration, search fallback, default-mix backfill, logging |
| `src/httpRetry.ts` | Shared gate + 429/5xx retry used by both TIDAL and setlist.fm clients |

## Limitations

- Crowd-sourced data: recent shows may be missing or incomplete; smaller or local artists may have no setlists at all.
- Name matching is heuristic: medleys, "Intro", jams, and heavily renamed live versions won't match a studio track. The match key can also merge two different songs whose titles normalize the same.
- Artists sharing a name on setlist.fm can still collide if the exact name matches the wrong one (setlist.fm's relevance order decides).
- Adds 2 to 4 setlist.fm calls per row (one or two artist searches, one or two setlist pages), plus up to 5 TIDAL searches when songs aren't in the first catalog page.
