import { expect } from 'chai';
import { fetchTextWithRetry, isRetryableStatus } from '../src/httpRetry.js';
import { RequestGate } from '../src/rateLimit.js';
import { TidalClient } from '../src/tidal/client.js';
import type { AppConfig } from '../src/config.js';

function sequenceFetch(responses: Array<() => Response>): { fetchImpl: typeof fetch; calls: () => number } {
  let n = 0;
  const fetchImpl = (async () => {
    const make = responses[Math.min(n, responses.length - 1)]!;
    n += 1;
    return make();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls: () => n };
}

describe('isRetryableStatus', () => {
  it('retries 429 and 5xx only', () => {
    expect(isRetryableStatus(429)).to.equal(true);
    expect(isRetryableStatus(500)).to.equal(true);
    expect(isRetryableStatus(503)).to.equal(true);
    expect(isRetryableStatus(400)).to.equal(false);
    expect(isRetryableStatus(404)).to.equal(false);
    expect(isRetryableStatus(200)).to.equal(false);
  });
});

describe('fetchTextWithRetry', () => {
  it('retries 429 honoring Retry-After then returns success', async () => {
    const { fetchImpl, calls } = sequenceFetch([
      () => new Response('slow down', { status: 429, headers: { 'Retry-After': '0' } }),
      () => new Response('ok', { status: 200 }),
    ]);
    const res = await fetchTextWithRetry('https://x/y', { method: 'GET' }, {
      gate: new RequestGate(0),
      fetchImpl,
    });
    expect(res.ok).to.equal(true);
    expect(res.text).to.equal('ok');
    expect(calls()).to.equal(2);
  });

  it('retries 5xx with backoff', async () => {
    const { fetchImpl, calls } = sequenceFetch([
      () => new Response('', { status: 502 }),
      () => new Response('', { status: 503 }),
      () => new Response('done', { status: 200 }),
    ]);
    const res = await fetchTextWithRetry('https://x/y', { method: 'GET' }, {
      gate: new RequestGate(0),
      fetchImpl,
      baseBackoffMs: 1,
      maxBackoffMs: 2,
    });
    expect(res.text).to.equal('done');
    expect(calls()).to.equal(3);
  });

  it('does not retry 4xx other than 429', async () => {
    const { fetchImpl, calls } = sequenceFetch([() => new Response('nope', { status: 404 })]);
    const res = await fetchTextWithRetry('https://x/y', { method: 'GET' }, {
      gate: new RequestGate(0),
      fetchImpl,
    });
    expect(res.status).to.equal(404);
    expect(calls()).to.equal(1);
  });

  it('retries network errors, then rethrows after maxRetries', async () => {
    let n = 0;
    const flaky = (async () => {
      n += 1;
      if (n < 3) throw new TypeError('fetch failed');
      return new Response('back', { status: 200 });
    }) as unknown as typeof fetch;
    const res = await fetchTextWithRetry('https://x/y', { method: 'GET' }, {
      gate: new RequestGate(0),
      fetchImpl: flaky,
      baseBackoffMs: 1,
      maxBackoffMs: 2,
    });
    expect(res.text).to.equal('back');
    expect(n).to.equal(3);

    let m = 0;
    const down = (async () => {
      m += 1;
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    try {
      await fetchTextWithRetry('https://x/y', { method: 'GET' }, {
        gate: new RequestGate(0),
        fetchImpl: down,
        maxRetries: 2,
        baseBackoffMs: 1,
        maxBackoffMs: 2,
      });
      expect.fail('expected throw');
    } catch (e) {
      expect((e as Error).message).to.equal('fetch failed');
      expect(m).to.equal(3);
    }
  });

  it('returns the last response after maxRetries', async () => {
    const { fetchImpl, calls } = sequenceFetch([
      () => new Response('busy', { status: 429, headers: { 'Retry-After': '0' } }),
    ]);
    const res = await fetchTextWithRetry('https://x/y', { method: 'GET' }, {
      gate: new RequestGate(0),
      fetchImpl,
      maxRetries: 2,
    });
    expect(res.status).to.equal(429);
    expect(calls()).to.equal(3);
  });
});

describe('TidalClient retry through shared helper', () => {
  it('recovers from a 429 without deadlocking the request gate', async () => {
    const cfg = {
      clientId: 'test',
      countryCode: 'US',
      apiBase: 'https://openapi.tidal.com/v2',
      minIntervalMs: 0,
    } as AppConfig;
    const { fetchImpl, calls } = sequenceFetch([
      () => new Response('', { status: 429, headers: { 'Retry-After': '0' } }),
      () =>
        new Response(
          JSON.stringify({
            data: [{ id: 't1', type: 'tracks' }],
            included: [{ id: 't1', type: 'tracks', attributes: { title: 'One' } }],
          }),
          { status: 200 },
        ),
    ]);
    const c = new TidalClient(cfg, 'tok', 0, fetchImpl);
    const tracks = await c.getArtistTopTracks('a', 5);
    expect(tracks.map((t) => t.title)).to.deep.equal(['One']);
    expect(calls()).to.equal(2);
  });
});
