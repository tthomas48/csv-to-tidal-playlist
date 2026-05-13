import type { AppConfig } from '../config.js';
import type { TokenBundle } from '../types.js';
import { isExpired, readTokens, writeTokens } from './tokenStore.js';
import { refreshAccessToken } from './login.js';

export async function loadOrRefreshAccessToken(cfg: AppConfig): Promise<string> {
  let tokens = await readTokens(cfg.tokenPath);
  if (!tokens?.access_token) {
    throw new Error(
      `No saved tokens at ${cfg.tokenPath}. Run: csv-to-tidal login (after setting TIDAL_CLIENT_ID).`,
    );
  }
  if (!isExpired(tokens)) {
    return tokens.access_token;
  }
  if (!tokens.refresh_token) {
    throw new Error('Access token expired and no refresh_token; run csv-to-tidal login again.');
  }
  tokens = await refreshAccessToken(cfg, tokens.refresh_token);
  await writeTokens(cfg.tokenPath, tokens);
  return tokens.access_token;
}
