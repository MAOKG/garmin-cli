import { describe, expect, it, vi } from 'vitest';
import { createGarminHttpClient } from '../../src/garmin/http.js';

describe('Garmin HTTP client', () => {
  it('adds Bearer auth and parses JSON', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      );
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path', { q: '1' })).resolves.toEqual({
      ok: true
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://connectapi.garmin.com/path?q=1'
    );
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')
    ).toBe('Bearer access');
  });

  it('refreshes once after 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ recovered: true }), { status: 200 })
      );
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'old' }),
        refreshAfterUnauthorized: () => Promise.resolve({ accessToken: 'new' })
      }
    });

    await expect(client.get('/path')).resolves.toEqual({ recovered: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('slash-normalizes paths onto the Garmin Connect API base URL', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await client.get('//path');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://connectapi.garmin.com/path'
    );
  });
});
