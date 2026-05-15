import { expect } from 'chai';
import { tryTidalUserIdFromAccessToken } from '../src/oauth/userIdFromToken.js';

function jwt(payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify({ alg: 'none' }), 'utf8').toString('base64url');
  const p = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${h}.${p}.sig`;
}

describe('tryTidalUserIdFromAccessToken', () => {
  it('returns userId string claim', () => {
    expect(tryTidalUserIdFromAccessToken(jwt({ userId: '12345' }))).to.equal('12345');
  });

  it('returns uid when userId absent', () => {
    expect(tryTidalUserIdFromAccessToken(jwt({ uid: '99' }))).to.equal('99');
  });

  it('returns sub when earlier claims absent', () => {
    expect(tryTidalUserIdFromAccessToken(jwt({ sub: 'abc' }))).to.equal('abc');
  });

  it('coerces numeric userId', () => {
    expect(tryTidalUserIdFromAccessToken(jwt({ userId: 42 }))).to.equal('42');
  });

  it('returns undefined for opaque token', () => {
    expect(tryTidalUserIdFromAccessToken('not-a-jwt')).to.be.undefined;
  });

  it('returns undefined for invalid JSON payload', () => {
    const h = Buffer.from('{}', 'utf8').toString('base64url');
    const p = Buffer.from('not-json', 'utf8').toString('base64url');
    expect(tryTidalUserIdFromAccessToken(`${h}.${p}.x`)).to.be.undefined;
  });
});
