import fs from 'node:fs/promises';
import path from 'node:path';
import type { TokenBundle } from '../types.js';

export async function readTokens(filePath: string): Promise<TokenBundle | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as TokenBundle;
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') return null;
    throw e;
  }
}

export async function writeTokens(filePath: string, tokens: TokenBundle): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(tokens, null, 2), 'utf8');
  await fs.chmod(filePath, 0o600).catch(() => undefined);
}

export function isExpired(tokens: TokenBundle, skewSec = 60, nowMs = Date.now()): boolean {
  if (tokens.expires_at == null) return false;
  return nowMs >= tokens.expires_at - skewSec * 1000;
}
