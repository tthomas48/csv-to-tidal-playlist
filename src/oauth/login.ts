import http from 'node:http';
import { URL } from 'node:url';
import open from 'open';
import { type AppConfig, getRedirectCallbackPathname } from '../config.js';
import type { TokenBundle } from '../types.js';
import { challengeS256, randomState, randomVerifier } from './pkce.js';
import { startNgrokTunnel, type NgrokTunnelHandle } from './ngrokTunnel.js';
import { writeTokens } from './tokenStore.js';

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
};

function formEncode(body: Record<string, string>): string {
  return new URLSearchParams(body).toString();
}

function tokenClientParams(cfg: AppConfig): Record<string, string> {
  if (!cfg.clientSecret) return {};
  return { client_secret: cfg.clientSecret };
}

async function postForm(url: string, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formEncode(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Token request failed ${res.status}: ${text}`);
  }
  return JSON.parse(text) as TokenResponse;
}

export async function exchangeCodeForTokens(
  cfg: AppConfig,
  code: string,
  codeVerifier: string,
  redirectUri: string,
): Promise<TokenBundle> {
  const tr = await postForm(cfg.authTokenUrl, {
    grant_type: 'authorization_code',
    client_id: cfg.clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    ...tokenClientParams(cfg),
  });
  return withExpiry(tr);
}

export async function refreshAccessToken(cfg: AppConfig, refreshToken: string): Promise<TokenBundle> {
  const tr = await postForm(cfg.authTokenUrl, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: cfg.clientId,
    ...tokenClientParams(cfg),
  });
  return withExpiry(tr, refreshToken);
}

function withExpiry(tr: TokenResponse, refreshOverride?: string): TokenBundle {
  const expiresIn = tr.expires_in ?? 3600;
  const expires_at = Date.now() + expiresIn * 1000;
  return {
    access_token: tr.access_token,
    refresh_token: tr.refresh_token ?? refreshOverride,
    expires_in: tr.expires_in,
    expires_at,
    token_type: tr.token_type,
    scope: tr.scope,
  };
}

function listenOnce(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.listen(port, () => resolve());
    server.once('error', reject);
  });
}

async function shutdownTunnel(tunnel: NgrokTunnelHandle | undefined): Promise<void> {
  if (!tunnel) return;
  try {
    await tunnel.close();
  } catch {
    /* ignore */
  }
}

export async function loginInteractive(cfg: AppConfig): Promise<TokenBundle> {
  const verifier = randomVerifier();
  const challenge = challengeS256(verifier);
  const state = randomState();
  const redirectUri = cfg.redirectUri;
  const callbackPath = getRedirectCallbackPathname(redirectUri);

  const authorize = new URL(cfg.authAuthorizeUrl);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('client_id', cfg.clientId);
  authorize.searchParams.set('redirect_uri', redirectUri);
  authorize.searchParams.set('scope', cfg.scopes);
  authorize.searchParams.set('code_challenge_method', 'S256');
  authorize.searchParams.set('code_challenge', challenge);
  authorize.searchParams.set('state', state);

  let resolveCode!: (code: string) => void;
  let rejectCode!: (err: Error) => void;
  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  const server = http.createServer((req, res) => {
    if (!req.url) {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }
    const u = new URL(req.url, redirectUri);
    if (u.pathname !== callbackPath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const err = u.searchParams.get('error');
    if (err) {
      const desc = u.searchParams.get('error_description') ?? '';
      res.writeHead(400);
      res.end(`Authorization failed: ${err} ${desc}`);
      server.close();
      rejectCode(new Error(`OAuth error: ${err} ${desc}`));
      return;
    }
    const returnedState = u.searchParams.get('state');
    if (returnedState !== state) {
      res.writeHead(400);
      res.end('Invalid state');
      server.close();
      console.error(
        '[oauth] state mismatch (expected callback from the same login attempt; stray requests are ignored for the session)',
      );
      rejectCode(new Error('OAuth state mismatch'));
      return;
    }
    const code = u.searchParams.get('code');
    if (!code) {
      res.writeHead(400);
      res.end('Missing code');
      server.close();
      rejectCode(new Error('Missing authorization code'));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<p>You can close this window and return to the terminal.</p>');
    server.close();
    resolveCode(code);
  });

  server.on('error', (err) =>
    rejectCode(err instanceof Error ? err : new Error(String(err))),
  );

  let tunnel: NgrokTunnelHandle | undefined;
  try {
    await listenOnce(server, cfg.redirectPort);
    if (cfg.tunnel) {
      tunnel = await startNgrokTunnel(cfg);
      console.info(`[ngrok] tunnel ${tunnel.url} -> http://127.0.0.1:${cfg.redirectPort}`);
    }
    void open(authorize.toString());
    const code = await codePromise;
    const tokens = await exchangeCodeForTokens(cfg, code, verifier, redirectUri);
    await writeTokens(cfg.tokenPath, tokens);
    return tokens;
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    try {
      rejectCode(err);
    } catch {
      /* codePromise may already be settled */
    }
    throw err;
  } finally {
    await shutdownTunnel(tunnel);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}
