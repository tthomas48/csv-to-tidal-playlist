import { expect } from 'chai';
import { rejects } from 'node:assert/strict';
import {
  buildDefaultRedirectUri,
  getRedirectCallbackPathname,
  loadConfig,
  normalizeNgrokDomainHost,
  normalizeRedirectUri,
} from '../src/config.js';

describe('normalizeRedirectUri', () => {
  it('accepts https and trims', () => {
    expect(normalizeRedirectUri('  https://ex.ngrok.app/callback  ')).to.equal(
      'https://ex.ngrok.app/callback',
    );
  });

  it('rejects non-http(s)', () => {
    expect(() => normalizeRedirectUri('ftp://x/callback')).to.throw(/http/);
  });
});

describe('getRedirectCallbackPathname', () => {
  it('returns pathname from redirect URI', () => {
    expect(getRedirectCallbackPathname('https://ex.ngrok.app/oauth/cb')).to.equal('/oauth/cb');
    expect(getRedirectCallbackPathname('http://127.0.0.1:8765/callback')).to.equal('/callback');
  });
});

describe('buildDefaultRedirectUri', () => {
  it('builds loopback callback URL', () => {
    expect(buildDefaultRedirectUri('localhost', 9)).to.equal('http://localhost:9/callback');
  });
});

describe('normalizeNgrokDomainHost', () => {
  it('strips scheme path and port', () => {
    expect(normalizeNgrokDomainHost('https://Foo.ngrok.app/extra')).to.equal('Foo.ngrok.app');
    expect(normalizeNgrokDomainHost('bar.dev:443')).to.equal('bar.dev');
  });
});

describe('loadConfig redirectUri', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of [
      'TIDAL_CLIENT_ID',
      'TIDAL_REDIRECT_URI',
      'TIDAL_REDIRECT_HOST',
      'TIDAL_REDIRECT_PORT',
      'TUNNEL',
      'NGROK_DOMAIN',
    ]) {
      saved[k] = process.env[k];
    }
    process.env.TIDAL_CLIENT_ID = 'test-client';
    delete process.env.TIDAL_REDIRECT_URI;
    delete process.env.TIDAL_REDIRECT_HOST;
    delete process.env.TUNNEL;
    delete process.env.NGROK_DOMAIN;
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('defaults redirectUri from host and port', () => {
    process.env.TIDAL_REDIRECT_HOST = '127.0.0.1';
    process.env.TIDAL_REDIRECT_PORT = '9999';
    const c = loadConfig();
    expect(c.redirectUri).to.equal('http://127.0.0.1:9999/callback');
  });

  it('uses TIDAL_REDIRECT_URI when set', () => {
    process.env.TIDAL_REDIRECT_URI = 'https://example.ngrok.app/custom/callback';
    const c = loadConfig();
    expect(c.redirectUri).to.equal('https://example.ngrok.app/custom/callback');
  });

  it('throws on invalid TIDAL_REDIRECT_URI', async () => {
    process.env.TIDAL_REDIRECT_URI = 'not-a-url';
    await rejects(async () => loadConfig(), /Invalid TIDAL_REDIRECT_URI/);
  });

  it('TUNNEL=true sets https redirect from NGROK_DOMAIN', () => {
    process.env.TUNNEL = 'true';
    process.env.NGROK_DOMAIN = 'https://my-tunnel.ngrok-free.app/';
    const c = loadConfig();
    expect(c.tunnel).to.equal(true);
    expect(c.ngrokDomain).to.equal('my-tunnel.ngrok-free.app');
    expect(c.redirectUri).to.equal('https://my-tunnel.ngrok-free.app/callback');
  });

  it('TUNNEL=true requires NGROK_DOMAIN', async () => {
    process.env.TUNNEL = 'true';
    await rejects(async () => loadConfig(), /NGROK_DOMAIN/);
  });

  it('TUNNEL=true ignores TIDAL_REDIRECT_URI for redirect host', () => {
    process.env.TUNNEL = 'true';
    process.env.NGROK_DOMAIN = 'x.ngrok.app';
    process.env.TIDAL_REDIRECT_URI = 'https://other.example/callback';
    const c = loadConfig();
    expect(c.redirectUri).to.equal('https://x.ngrok.app/callback');
  });
});
