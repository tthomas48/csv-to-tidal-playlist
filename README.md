# CSV → TIDAL playlist

CLI that reads artist names from a CSV (by default **no header row**; **column 1** is the name on each line), lets you pick the right TIDAL artist (with preview tracks), and builds **one** playlist with **up to five tracks per row**: two random picks from a **deduped** slice of the artist’s top five relationship tracks, plus three random picks from their **ten most recent** catalog tracks (by release/stream date when the API provides it), with title deduping against the top slice. With `--mix setlist`, rows instead start from the artist’s most-played songs across recent [setlist.fm](https://www.setlist.fm/) shows. Details: [docs/BUSINESS_LOGIC.md](docs/BUSINESS_LOGIC.md).

## Prerequisites

- [nvm](https://github.com/nvm-sh/nvm) and this repo’s [`.nvmrc`](.nvmrc) (e.g. `lts/*`)
- [pnpm](https://pnpm.io/) (version pinned via `packageManager` in `package.json`; enable with [Corepack](https://nodejs.org/api/corepack.html): `corepack enable`)

## Setup

```bash
nvm use
pnpm install
pnpm run build
```

Register an app at [TIDAL Developer](https://developer.tidal.com/). Under your app, add a redirect URI that matches **exactly** what the CLI sends (scheme, host, port, path):

- **Loopback default:** `http://127.0.0.1:8765/callback` (port from `TIDAL_REDIRECT_PORT`, default `8765`). If you registered `http://localhost:8765/callback` instead, set `TIDAL_REDIRECT_HOST=localhost` in `.env`.
- **Public HTTPS:** either set `TIDAL_REDIRECT_URI` to the full URL **or** use **`TUNNEL=true`** with **`NGROK_DOMAIN`** (see [OAuth with ngrok](#oauth-with-ngrok-wsl--public-https)); register that **exact** URL in TIDAL.

Enable the same OAuth scopes you pass in `TIDAL_SCOPES` (see [`.env.example`](.env.example)).

You can put variables in a **`.env` file in the current working directory** (typically the repo root). The CLI loads it on startup and does **not** override variables already set in your shell.

```bash
# Either export in the shell, or use .env with TIDAL_CLIENT_ID=...
pnpm run start -- login
# Headerless CSV: first column on each line is the artist name (default --column 1)
pnpm run start -- import --csv ./artists.csv
# CSV with a header row: skip it, then use the "artist" column by name
pnpm run start -- import --csv ./artists.csv --skip-first-row --column artist
# Fourth column (1-based), no header row
pnpm run start -- import --csv ./artists.csv --column 4
# Record each row outcome while picking (truncate import-decisions.jsonl at start)
pnpm run start -- import --csv ./artists.csv --save-decisions ./import-decisions.jsonl
# Recreate playlist from same CSV using saved picks (no TUI for matching rows)
pnpm run start -- import --csv ./artists.csv --replay-decisions ./import-decisions.jsonl
# Same artists, but new track picks (still no search / artist TUI when rows match)
pnpm run start -- import --csv ./artists.csv --replay-decisions ./import-decisions.jsonl --replay-regenerate-tracks
# Pick each artist's most-played songs from their last 5 setlist.fm shows (needs SETLISTFM_API_KEY)
pnpm run start -- import --csv ./artists.csv --mix setlist
# Same, but rank across the last 10 shows and re-use saved artist picks
pnpm run start -- import --csv ./artists.csv --replay-decisions ./import-decisions.jsonl --replay-regenerate-tracks --mix setlist --setlist-shows 10
```

Options:

- `--column <value>` — **1-based column index** (default `1`), or **header name** when combined with `--skip-first-row`.
- `--skip-first-row` — treat line 1 as headers only; data begins on line 2.
- `--auto-first` — non-interactive: take the first search hit (good for CI; risky for ambiguous names).
- `--dry-run` — resolve tracks, print JSON summary, do **not** create a playlist.
- `--candidates <n>` — max artists to load for the picker (default `6`).
- `--save-decisions <path>` — truncate then append one JSON line per resolved row (for replay after a crash or to avoid the TUI later).
- `--replay-decisions <path>` — reuse saved outcomes when row index and query match the CSV (combine with the same `--csv` / column flags as the original run).
- `--replay-regenerate-tracks` — with `--replay-decisions` only: keep each saved **artist** but re-fetch catalog and re-run track selection (new titles/ids); still no search or artist picker for matching rows.
- `--mix <default|setlist>` — track source per row. `default` (the default) is the top + recent mix above. `setlist` picks the songs played most often across the artist’s recent [setlist.fm](https://www.setlist.fm/) shows, matched to that artist’s TIDAL tracks, and fills any remaining slots from the default mix. Rows with no setlist.fm match fall back to the default mix.
- `--setlist-shows <n>` — with `--mix setlist`: how many recent shows (that have songs listed) to rank across (default `5`).

### setlist.fm API key (for `--mix setlist`)

1. Create a free [setlist.fm](https://www.setlist.fm/) account.
2. Apply for an API key at [setlist.fm/settings/api](https://www.setlist.fm/settings/api). The standard key is free for **non-commercial** use.
3. Put it in `.env` as `SETLISTFM_API_KEY=...` (see [`.env.example`](.env.example)).

setlist.fm is rate limited; the CLI waits `SETLISTFM_MIN_INTERVAL_MS` (default `600`) between calls and retries `429` responses. How ranking and matching work: [docs/SETLIST_MIX.md](docs/SETLIST_MIX.md).

Tokens are stored at `~/.config/csv-to-tidal-playlist/tokens.json` by default (`TIDAL_TOKEN_PATH` overrides). Treat that file as a secret.

## OAuth login issues (Edge, 400 on `/api/refreshlogin`)

**Microsoft Edge “Tracking Prevention blocked access to storage”** often breaks TIDAL’s login page: their SPA uses browser storage, and strict tracking prevention can block it. That commonly leads to **`POST …/api/refreshlogin` → 400** and “Please login again”.

Try, in order:

1. **Use Chrome or Firefox** for the `csv-to-tidal login` flow, or  
2. In Edge: **Settings → Privacy, search, and services → Tracking prevention** — set to *Balanced* temporarily, or add **exceptions** for `https://login.tidal.com` and `https://auth.tidal.com`, then retry.

Also confirm in the TIDAL developer portal:

- **Redirect URI** matches character-for-character (loopback: `TIDAL_REDIRECT_HOST`; manual public: `TIDAL_REDIRECT_URI`; embedded ngrok: `TUNNEL` + `NGROK_DOMAIN` → `https://{NGROK_DOMAIN}/callback`).
- **Scopes** your app allows include those in `TIDAL_SCOPES` (space-separated).

## OAuth with ngrok (WSL / public HTTPS)

Use this when the browser cannot reach a loopback URL on your machine (for example Windows browser vs callback server in WSL). OAuth still ends in **your browser** following a redirect; you need a public **HTTPS** URL that reaches the port where this CLI listens.

### Option A — Embedded ngrok (`@ngrok/ngrok`)

1. In [ngrok](https://ngrok.com/), reserve a **static domain** (or use a hostname you control) and note your **authtoken**.
2. In `.env`: `TUNNEL=true`, `NGROK_AUTHTOKEN=...`, `NGROK_DOMAIN=myapp.ngrok-free.app` (hostname only; scheme/path optional and will be stripped). The CLI sets **`TIDAL_REDIRECT_URI` to `https://{NGROK_DOMAIN}/callback`** for you and starts a tunnel to **`TIDAL_REDIRECT_PORT`** (default `8765`) before opening the browser.
3. Register **`https://{NGROK_DOMAIN}/callback`** exactly in the TIDAL app.
4. Run `pnpm run start -- login`. No separate `ngrok http` process required.

### Option B — External ngrok CLI

1. Install [ngrok](https://ngrok.com/) and authenticate (`ngrok config add-authtoken …`) per their docs.
2. Start a tunnel to the same port as **`TIDAL_REDIRECT_PORT`** (default `8765`):  
   `ngrok http 8765`
3. Copy the **HTTPS** forwarding URL (e.g. `https://abcd-12-34.ngrok-free.app`). Set in `.env`:  
   `TIDAL_REDIRECT_URI=https://abcd-12-34.ngrok-free.app/callback`  
   You can use a different path (e.g. `/oauth/callback`) as long as **the same path** is registered in TIDAL and appears in `TIDAL_REDIRECT_URI`.
4. In the TIDAL developer app, add that **exact** redirect URI. Free random URLs **change each time** you restart ngrok unless you use a **reserved domain**—when the URL changes, update TIDAL and `.env`.
5. Run `pnpm run start -- login`. The CLI listens on `TIDAL_REDIRECT_PORT`; ngrok forwards incoming requests there.

Do **not** set `TUNNEL=true` and `TIDAL_REDIRECT_URI` at the same time expecting both to apply: with `TUNNEL=true`, the redirect URI is always derived from **`NGROK_DOMAIN`**.

## Develop

```bash
nvm use
pnpm run dev -- import --csv ./sample.csv --skip-first-row --column artist --dry-run --auto-first
```

```bash
NODE_ENV=test pnpm run test
```
