import { describe, expect, it, vi } from 'vitest';
import { createGarminHttpClient } from '../../src/garmin/http.js';
import type { AppError } from '../../src/errors/app-error.js';

function expectAppError(error: unknown, code: AppError['code']): AppError {
  expect(error).toBeInstanceOf(Error);
  const appError = error as AppError;
  expect(appError.name).toBe('AppError');
  expect(appError.code).toBe(code);
  expect(appError.retryable).toBe(true);
  return appError;
}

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
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ recovered: true }), { status: 200 })
      );
    const refreshAfterUnauthorized = vi.fn(() =>
      Promise.resolve({ accessToken: 'new' })
    );
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'old' }),
        refreshAfterUnauthorized
      }
    });

    await expect(client.get('/path')).resolves.toEqual({ recovered: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(refreshAfterUnauthorized).toHaveBeenCalledWith({
      accessToken: 'old'
    });
    expect(
      new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get('authorization')
    ).toBe('Bearer new');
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

  it('returns an empty object for 204 responses', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 204 })),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).resolves.toEqual({});
  });

  it('maps 429 responses to retryable GARMIN_RATE_LIMITED errors', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('', { status: 429 })),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      expectAppError(error, 'GARMIN_RATE_LIMITED');
      return true;
    });
  });

  it('maps server errors to retryable GARMIN_UNAVAILABLE errors', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('', { status: 503 })),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      expectAppError(error, 'GARMIN_UNAVAILABLE');
      return true;
    });
  });

  it('maps other non-ok statuses to retryable NETWORK_ERROR errors with HTTP status', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('', { status: 404 })),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      const appError = expectAppError(error, 'NETWORK_ERROR');
      expect(appError.message).toContain('HTTP status 404');
      return true;
    });
  });

  it('maps fetch rejections to retryable NETWORK_ERROR errors', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockRejectedValue(new Error('socket closed')),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      expectAppError(error, 'NETWORK_ERROR');
      return true;
    });
  });

  it('maps malformed JSON in ok responses to retryable DATA_UNAVAILABLE errors', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('{', { status: 200 })),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      const appError = expectAppError(error, 'DATA_UNAVAILABLE');
      expect(appError.message).toContain('unreadable JSON response');
      return true;
    });
  });

  it('maps empty JSON in ok responses to retryable DATA_UNAVAILABLE errors', async () => {
    const client = createGarminHttpClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('', { status: 200 })),
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'access' }),
        refreshAfterUnauthorized: () =>
          Promise.resolve({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      expectAppError(error, 'DATA_UNAVAILABLE');
      return true;
    });
  });

  it('maps a second 401 to NETWORK_ERROR without another refresh', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(new Response('', { status: 401 }));
    const refreshAfterUnauthorized = vi.fn(() =>
      Promise.resolve({ accessToken: 'new' })
    );
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: () => Promise.resolve({ accessToken: 'old' }),
        refreshAfterUnauthorized
      }
    });

    await expect(client.get('/path')).rejects.toSatisfy((error: unknown) => {
      const appError = expectAppError(error, 'NETWORK_ERROR');
      expect(appError.message).toContain('HTTP status 401');
      return true;
    });
    expect(refreshAfterUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
