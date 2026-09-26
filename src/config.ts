import path from 'node:path';
import os from 'node:os';

export type AppConfig = {
  clientId: string;
  /**
   * Optional client secret for the token endpoint (confidential clients).
   * TIDAL’s public auth-code + PKCE example uses only `client_id` and PKCE; set this if your app
   * registration or TIDAL requires authenticated client access on token exchange / refresh.
   */
  clientSecret?: string;
  countryCode: string;
  apiBase: string;
  authAuthorizeUrl: string;
  authTokenUrl: string;
  /** Space-separated OAuth scopes (must match app registration). */
  scopes: string;
  /** Host only (no scheme/path). Used when building default loopback redirect_uri. */
  redirectHost: string;
  /** Local port for the OAuth callback HTTP server (ngrok tunnels here when TUNNEL=true). */
  redirectPort: number;
  /**
   * Full redirect_uri for authorize + token exchange (must match TIDAL app registration exactly).
   * From TUNNEL + NGROK_DOMAIN, TIDAL_REDIRECT_URI, or default loopback.
   */
  redirectUri: string;
  /** When true, start @ngrok/ngrok to `redirectPort` before opening the browser. */
  tunnel: boolean;
  /**
   * Reserved ngrok hostname only (no scheme, path, or port), for `forward({ domain })`.
   * Required when `tunnel` is true.
   */
  ngrokDomain?: string;
  tokenPath: string;
  minIntervalMs: number;
  /** setlist.fm API key; only required for `--mix setlist`. */
  setlistFmApiKey?: string;
  setlistFmApiBase: string;
  setlistFmMinIntervalMs: number;
};

function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v != null && v !== '') return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable: ${name}`);
}

/** Strip scheme/path/port from NGROK_DOMAIN env so we get a bare hostname. */
export function normalizeNgrokDomainHost(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^https?:\/\//i, '');
  const hostPart = s.split('/')[0] ?? s;
  const host = hostPart.split(':')[0] ?? hostPart;
  if (!host) throw new Error('NGROK_DOMAIN is empty');
  return host;
}

/** Public or loopback redirect_uri registered with TIDAL (exact string for OAuth). */
export function normalizeRedirectUri(explicit: string): string {
  const trimmed = explicit.trim();
  const u = new URL(trimmed);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('TIDAL_REDIRECT_URI must use http:// or https://');
  }
  return trimmed;
}

export function buildDefaultRedirectUri(redirectHost: string, redirectPort: number): string {
  return `http://${redirectHost}:${redirectPort}/callback`;
}

/** Path segment(s) the local server accepts for the OAuth callback (from redirectUri). */
export function getRedirectCallbackPathname(redirectUri: string): string {
  const p = new URL(redirectUri).pathname;
  return p === '' ? '/' : p;
}

export function loadConfig(overrides?: Partial<AppConfig>): AppConfig {
  const tunnel = process.env.TUNNEL === 'true';
  const redirectHost = process.env.TIDAL_REDIRECT_HOST ?? '127.0.0.1';
  const redirectPort = Number(process.env.TIDAL_REDIRECT_PORT ?? '8765');
  const rawRedirect = process.env.TIDAL_REDIRECT_URI?.trim();
  const ngrokDomainRaw = process.env.NGROK_DOMAIN?.trim();

  let redirectUri: string;
  let ngrokDomain: string | undefined;
  try {
    if (tunnel) {
      if (!ngrokDomainRaw) {
        throw new Error('TUNNEL=true requires NGROK_DOMAIN (reserved ngrok hostname, e.g. myapp.ngrok-free.app)');
      }
      ngrokDomain = normalizeNgrokDomainHost(ngrokDomainRaw);
      redirectUri = `https://${ngrokDomain}/callback`;
    } else if (rawRedirect) {
      redirectUri = normalizeRedirectUri(rawRedirect);
    } else {
      redirectUri = buildDefaultRedirectUri(redirectHost, redirectPort);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (tunnel) throw new Error(`Tunnel / redirect config: ${msg}`);
    if (rawRedirect) throw new Error(`Invalid TIDAL_REDIRECT_URI: ${msg}`);
    throw new Error(`Redirect config: ${msg}`);
  }

  const clientSecretRaw = process.env.TIDAL_CLIENT_SECRET?.trim();
  const base: AppConfig = {
    clientId: env('TIDAL_CLIENT_ID', ''),
    clientSecret: clientSecretRaw !== undefined && clientSecretRaw !== '' ? clientSecretRaw : undefined,
    countryCode: process.env.TIDAL_COUNTRY ?? 'US',
    apiBase: process.env.TIDAL_API_BASE ?? 'https://openapi.tidal.com/v2',
    authAuthorizeUrl: process.env.TIDAL_AUTH_AUTHORIZE ?? 'https://login.tidal.com/authorize',
    authTokenUrl: process.env.TIDAL_AUTH_TOKEN ?? 'https://auth.tidal.com/v1/oauth2/token',
    scopes:
      process.env.TIDAL_SCOPES ??
      'playlists.read playlists.write recommendations.read search.read',
    redirectHost,
    redirectPort,
    redirectUri,
    tunnel,
    ngrokDomain,
    tokenPath:
      process.env.TIDAL_TOKEN_PATH ??
      path.join(os.homedir(), '.config', 'csv-to-tidal-playlist', 'tokens.json'),
    minIntervalMs: Number(process.env.TIDAL_MIN_INTERVAL_MS ?? '350'),
    setlistFmApiKey: process.env.SETLISTFM_API_KEY?.trim() || undefined,
    setlistFmApiBase: process.env.SETLISTFM_API_BASE ?? 'https://api.setlist.fm/rest/1.0',
    setlistFmMinIntervalMs: Number(process.env.SETLISTFM_MIN_INTERVAL_MS ?? '600'),
  };
  if (!base.clientId) {
    throw new Error('TIDAL_CLIENT_ID is required (export it or use a .env file).');
  }
  return { ...base, ...overrides };
}
