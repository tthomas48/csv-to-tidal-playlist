import crypto from 'node:crypto';

function base64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function randomVerifier(length = 64): string {
  return base64Url(crypto.randomBytes(length));
}

export function challengeS256(verifier: string): string {
  const hash = crypto.createHash('sha256').update(verifier).digest();
  return base64Url(hash);
}

export function randomState(): string {
  return base64Url(crypto.randomBytes(16));
}
