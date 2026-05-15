/**
 * Best-effort TIDAL user id from a JWT access token (no signature verification).
 * Returns undefined for opaque tokens or unrecognized payloads.
 */
export function tryTidalUserIdFromAccessToken(accessToken: string): string | undefined {
  const parts = accessToken.split('.');
  if (parts.length < 2) return undefined;
  const payloadB64 = parts[1];
  if (!payloadB64) return undefined;
  try {
    const json = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const p = JSON.parse(json) as Record<string, unknown>;
    const keys = ['userId', 'uid', 'sub', 'user_id', 'tid'] as const;
    for (const k of keys) {
      const v = p[k];
      if (typeof v === 'string' && v.length > 0) return v;
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    }
  } catch {
    return undefined;
  }
  return undefined;
}
