# Business logic — CSV → TIDAL playlist

## OAuth redirect URI

- **`TUNNEL=true`:** `redirect_uri` is always `https://{NGROK_DOMAIN}/callback` (hostname normalized from `NGROK_DOMAIN`). The CLI starts `@ngrok/ngrok` to `TIDAL_REDIRECT_PORT` before login. Set `NGROK_AUTHTOKEN` in the environment (read via `authtoken_from_env`). `TIDAL_REDIRECT_URI` is ignored in this mode.
- **`TUNNEL` unset / not `true` and `TIDAL_REDIRECT_URI` unset:** The CLI uses `http://{TIDAL_REDIRECT_HOST}:{TIDAL_REDIRECT_PORT}/callback` for authorize and token exchange. The local HTTP server listens on `TIDAL_REDIRECT_PORT` and only handles that path (`/callback` by default).
- **`TIDAL_REDIRECT_URI` set (and not tunnel mode):** That full string is used verbatim for authorize and token exchange (must match the TIDAL app registration). The pathname from that URL is what the local server matches; the server still binds to `TIDAL_REDIRECT_PORT` only (a separate ngrok or other tunnel forwards HTTPS to that port if you use a public URL).

## CSV

- **Default:** No header row; **every row is data**. The artist query is taken from **column 1** (first column), **1-based** (`--column` default is `1`).
- **`--column N`** (digits only): use the **Nth** column (1-based) on each data row. If any row has fewer than `N` columns, import fails with a row number in the error.
- **`--skip-first-row`:** Row 1 is **not** data (treated as headers). Data starts at row 2. If the file has only one line, the result is an empty artist list.
- **`--column <name>`** (non-numeric): allowed **only with `--skip-first-row`**. Row 1 cells (trimmed) are header names; the first column whose header **exactly** matches `<name>` is used for rows 2+.
- Empty lines are skipped; empty cells in the chosen column are skipped (no search for that row).
- Rows may have different column counts; if a **data** row is too short for the selected column index, import fails with that row’s line number.

## Search and matching

- Search uses TIDAL Open API `GET /v2/searchResults/{query}/relationships/artists?include=artists` with `countryCode` from `TIDAL_COUNTRY` (default `US`).
- Up to **`--candidates`** artists are loaded (default 6). Order is whatever TIDAL returns for that search relationship.

## Interactive vs `--auto-first`

- **Default (interactive):** For each CSV row, the CLI fetches up to five tracks per candidate (same source as the final pick), formats a short label (first two titles + optional popularity), and shows an Ink list. The user can choose an artist or **Skip this row**. If a candidate’s name is an **exact** match for the CSV cell (case-insensitive, trimmed) and **popularity is at least 60%** (TIDAL’s 0–1 `popularity` field), that row is **selected first** when the list opens; if several qualify, the highest popularity wins. Otherwise the cursor starts on the first search hit.
- **`--auto-first`:** Skips the TUI and uses the **first** search hit. Faster and script-friendly; wrong-artist risk if names collide.

## “Top five tracks”

- Tracks come from `GET /v2/artists/{id}/relationships/tracks?collapseBy=NONE&include=tracks`. The first **five** resources in the first page are used (TIDAL’s ordering; not user star ratings). Fewer than five may be returned for sparse catalogs.

## Playlist

- One playlist is created after all rows are processed, unless `--dry-run` is set.
- Tracks are appended in **CSV row order**; within a row, tracks keep API order.
- Items are added via repeated `POST …/relationships/items` calls; each request body’s `data` array may contain **at most 20** track references (TIDAL limit). The client splits larger playlists automatically.

## Row decisions file (`--save-decisions` / `--replay-decisions`)

- **`--save-decisions <path>`:** The file is **truncated** at import start, then one **JSON line** is appended per CSV row after resolution (picked tracks, user skip, no-results, or no-tracks). Rows that hit **search errors** are not recorded so a later run retries them.
- **`--replay-decisions <path>`:** For each row index, if a line exists and its `query` matches the current CSV cell, that outcome is reused (skips search and the artist TUI for that row). Mismatched query logs `[replay] … re-resolving`.
- Do not point **`--save-decisions` and `--replay-decisions` at the same file** in one run.

## Throttling and retries

- A **minimum interval** (default 350 ms) is enforced between completed TIDAL HTTP calls.
- On **429** or **5xx**, the client retries with exponential backoff and jitter, honoring **`Retry-After`** when parseable.
