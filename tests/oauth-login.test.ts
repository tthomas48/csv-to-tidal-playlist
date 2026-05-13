import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { loadConfig } from '../src/config.js';
import { exchangeCodeForTokens, refreshAccessToken } from '../src/oauth/login.js';

describe('oauth token POST body', () => {
  const savedFetch = globalThis.fetch;
  const savedClientId = process.env.TIDAL_CLIENT_ID;
  const savedClientSecret = process.env.TIDAL_CLIENT_SECRET;
  let lastBody: string | undefined;

  beforeEach(() => {
    process.env.TIDAL_CLIENT_ID = 'env-client';
    delete process.env.TIDAL_CLIENT_SECRET;
    lastBody = undefined;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      lastBody =
        typeof init?.body === 'string'
          ? init.body
          : init?.body != null
            ? await new Response(init.body as BodyInit).text()
            : undefined;
      expect(String(url)).to.equal('http://127.0.0.1:9/oauth-token');
      return new Response(
        JSON.stringify({
          access_token: 'at',
          refresh_token: 'rt',
          expires_in: 3600,
          token_type: 'Bearer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = savedFetch;
    if (savedClientId === undefined) delete process.env.TIDAL_CLIENT_ID;
    else process.env.TIDAL_CLIENT_ID = savedClientId;
    if (savedClientSecret === undefined) delete process.env.TIDAL_CLIENT_SECRET;
    else process.env.TIDAL_CLIENT_SECRET = savedClientSecret;
  });

  const cfg = () =>
    loadConfig({
      clientId: 'test-client',
      authTokenUrl: 'http://127.0.0.1:9/oauth-token',
      clientSecret: 'my-secret',
    });

  it('includes client_secret on authorization_code exchange when configured', async () => {
    await exchangeCodeForTokens(cfg(), 'the-code', 'verifier-value', 'http://127.0.0.1:8765/callback');
    const params = new URLSearchParams(lastBody);
    expect(params.get('grant_type')).to.equal('authorization_code');
    expect(params.get('client_id')).to.equal('test-client');
    expect(params.get('code')).to.equal('the-code');
    expect(params.get('redirect_uri')).to.equal('http://127.0.0.1:8765/callback');
    expect(params.get('code_verifier')).to.equal('verifier-value');
    expect(params.get('client_secret')).to.equal('my-secret');
  });

  it('includes client_secret on refresh_token when configured', async () => {
    await refreshAccessToken(cfg(), 'rt-1');
    const params = new URLSearchParams(lastBody);
    expect(params.get('grant_type')).to.equal('refresh_token');
    expect(params.get('refresh_token')).to.equal('rt-1');
    expect(params.get('client_id')).to.equal('test-client');
    expect(params.get('client_secret')).to.equal('my-secret');
  });

  it('omits client_secret when not configured', async () => {
    globalThis.fetch = (async (_url, init) => {
      lastBody = typeof init?.body === 'string' ? init.body : undefined;
      return new Response(
        JSON.stringify({
          access_token: 'at',
          refresh_token: 'rt',
          expires_in: 3600,
          token_type: 'Bearer',
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    await exchangeCodeForTokens(
      loadConfig({
        clientId: 'no-secret-client',
        authTokenUrl: 'http://127.0.0.1:9/oauth-token',
      }),
      'c',
      'v',
      'http://127.0.0.1:8765/callback',
    );
    const params = new URLSearchParams(lastBody);
    expect(params.has('client_secret')).to.equal(false);
  });
});
