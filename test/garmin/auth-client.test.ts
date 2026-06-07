import { describe, expect, it } from 'vitest';
import { createGarminAuthClient } from '../../src/garmin/auth-client.js';
import {
  DI_CLIENT_IDS,
  DI_GRANT_TYPE,
  DI_TOKEN_URL,
  IOS_SERVICE_URL,
  SSO_BASE_URL
} from '../../src/garmin/constants.js';
import type { StoredTokens } from '../../src/token-store/token-store.js';
import type { AppError } from '../../src/errors/app-error.js';

type MemoryTokenStore = {
  read(): Promise<StoredTokens | undefined>;
  write(tokens: StoredTokens): Promise<void>;
  delete(): Promise<void>;
  written: StoredTokens[];
  deleted: boolean;
};

type FetchCall = {
  url: string;
  init: RequestInit | undefined;
};

type FetchMock = typeof fetch & {
  calls: FetchCall[];
};

function createMemoryTokenStore(initial?: StoredTokens): MemoryTokenStore {
  let stored = initial;

  return {
    written: [],
    deleted: false,
    read() {
      return Promise.resolve(stored);
    },
    write(tokens) {
      stored = tokens;
      this.written.push(tokens);
      return Promise.resolve();
    },
    delete() {
      stored = undefined;
      this.deleted = true;
      return Promise.resolve();
    }
  };
}

function createFetchMock(
  handler: (
    url: string,
    init: RequestInit | undefined,
    callIndex: number
  ) => Response | Promise<Response>
): FetchMock {
  const calls: FetchCall[] = [];
  const mock = (async (input, init) => {
    const url = getFetchInputUrl(input);
    const callIndex = calls.length;
    calls.push({ url, init });
    return handler(url, init, callIndex);
  }) as FetchMock;
  mock.calls = calls;
  return mock;
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return new Response(JSON.stringify(body), {
    ...init,
    headers
  });
}

function malformedJsonResponse(init?: ResponseInit): Response {
  return new Response('{', {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers
    }
  });
}

function unsignedJwt(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `header.${encoded}.signature`;
}

function readFormBody(init: RequestInit | undefined): URLSearchParams {
  return new URLSearchParams(readBodyAsString(init));
}

function readJsonBody(init: RequestInit | undefined): unknown {
  return JSON.parse(readBodyAsString(init)) as unknown;
}

function getHeader(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name);
}

function getFetchInputUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }

  if (input instanceof URL) {
    return input.toString();
  }

  return input.url;
}

function readBodyAsString(init: RequestInit | undefined): string {
  expect(init?.body).toBeDefined();
  const body = init?.body;
  if (typeof body === 'string') {
    return body;
  }

  if (body instanceof URLSearchParams) {
    return body.toString();
  }

  throw new Error('Expected request body to be a string or URLSearchParams');
}

describe('Garmin auth client', () => {
  it('uses stored tokens when not expiring soon without calling fetch', async () => {
    const tokens: StoredTokens = {
      accessToken: unsignedJwt({ exp: 1780750800, client_id: 'client' }),
      refreshToken: 'refresh-token',
      clientId: 'client'
    };
    const tokenStore = createMemoryTokenStore(tokens);
    const fetchMock = createFetchMock(() => {
      throw new Error('fetch should not be called');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:45:00.000Z')
    });

    await expect(authClient.getValidTokens()).resolves.toBe(tokens);

    expect(fetchMock.calls).toHaveLength(0);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('refreshes stored tokens inside the expiry window and writes refreshed tokens', async () => {
    const tokenStore = createMemoryTokenStore({
      accessToken: unsignedJwt({ exp: 1780747200, client_id: 'stored-client' }),
      refreshToken: 'old-refresh'
    });
    const fetchMock = createFetchMock((url) => {
      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'new-access',
        refresh_token: 'new-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:50:00.000Z')
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      clientId: 'stored-client'
    });

    expect(fetchMock.calls).toHaveLength(1);
    expect(getHeader(fetchMock.calls[0]?.init, 'authorization')).toBe(
      `Basic ${Buffer.from('stored-client:').toString('base64')}`
    );
    const body = readFormBody(fetchMock.calls[0]?.init);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('client_id')).toBe('stored-client');
    expect(body.get('refresh_token')).toBe('old-refresh');
    expect(tokenStore.written).toEqual([
      {
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        clientId: 'stored-client'
      }
    ]);
  });

  it('falls back to full login when refresh after unauthorized fails', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({ error: 'invalid_grant' }, { status: 401 });
      }

      if (callIndex === 1) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'login-access',
        refresh_token: 'login-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(
      authClient.refreshAfterUnauthorized({
        accessToken: unsignedJwt({ client_id: 'expired-client' }),
        refreshToken: 'expired-refresh'
      })
    ).resolves.toEqual({
      accessToken: 'login-access',
      refreshToken: 'login-refresh',
      clientId: 'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2'
    });

    expect(fetchMock.calls).toHaveLength(3);
    const loginBody = readJsonBody(fetchMock.calls[1]?.init);
    expect(loginBody).toEqual({
      username: 'athlete@example.com',
      password: 'secret',
      rememberMe: true,
      captchaToken: ''
    });
    const exchangeBody = readFormBody(fetchMock.calls[2]?.init);
    expect(exchangeBody.get('grant_type')).toBe(DI_GRANT_TYPE);
    expect(exchangeBody.get('service_ticket')).toBe('service-ticket');
    expect(exchangeBody.get('service_url')).toBe(IOS_SERVICE_URL);
    expect(tokenStore.written.at(-1)).toEqual({
      accessToken: 'login-access',
      refreshToken: 'login-refresh',
      clientId: 'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2'
    });
  });

  it('falls back to full login when refresh after unauthorized returns malformed JSON', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toBe(DI_TOKEN_URL);
        return malformedJsonResponse();
      }

      if (callIndex === 1) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket-after-malformed-refresh'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'login-after-malformed-refresh-access',
        refresh_token: 'login-after-malformed-refresh-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(
      authClient.refreshAfterUnauthorized({
        accessToken: unsignedJwt({ client_id: 'expired-client' }),
        refreshToken: 'expired-refresh'
      })
    ).resolves.toEqual({
      accessToken: 'login-after-malformed-refresh-access',
      refreshToken: 'login-after-malformed-refresh-refresh',
      clientId: DI_CLIENT_IDS[0]
    });
    expect(tokenStore.written).toEqual([
      {
        accessToken: 'login-after-malformed-refresh-access',
        refreshToken: 'login-after-malformed-refresh-refresh',
        clientId: DI_CLIENT_IDS[0]
      }
    ]);
  });

  it('maps refresh fetch rejection to NETWORK_ERROR without login fallback', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url) => {
      expect(url).toBe(DI_TOKEN_URL);
      throw new TypeError('fetch failed');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(
      authClient.refreshAfterUnauthorized({
        accessToken: unsignedJwt({ client_id: 'expired-client' }),
        refreshToken: 'expired-refresh'
      })
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(1);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('maps refresh rate limiting to GARMIN_RATE_LIMITED without login fallback', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({ error: 'rate_limited' }, { status: 429 });
      }

      throw new Error('login fallback should not be attempted');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(
      authClient.refreshAfterUnauthorized({
        accessToken: unsignedJwt({ client_id: 'expired-client' }),
        refreshToken: 'expired-refresh'
      })
    ).rejects.toMatchObject({
      code: 'GARMIN_RATE_LIMITED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(1);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('maps refresh service outages to GARMIN_UNAVAILABLE without login fallback', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({ error: 'unavailable' }, { status: 503 });
      }

      throw new Error('login fallback should not be attempted');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(
      authClient.refreshAfterUnauthorized({
        accessToken: unsignedJwt({ client_id: 'expired-client' }),
        refreshToken: 'expired-refresh'
      })
    ).rejects.toMatchObject({
      code: 'GARMIN_UNAVAILABLE',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(1);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('throws stable AUTH_FAILED when Garmin login returns malformed JSON', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url) => {
      expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
      return malformedJsonResponse();
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('maps login fetch rejection to NETWORK_ERROR', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url) => {
      expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
      throw new TypeError('fetch failed');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true
    } satisfies Partial<AppError>);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('throws stable AUTH_FAILED when Garmin login returns an invalid body shape', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url) => {
      expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
      return jsonResponse(null);
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('skips DI exchange clients that return empty or wrong-type access tokens', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      if (callIndex === 1) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({
          access_token: '',
          refresh_token: 'bad-refresh'
        });
      }

      if (callIndex === 2) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({
          access_token: 123,
          refresh_token: 'bad-refresh'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'second-good-access',
        refresh_token: 'second-good-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'second-good-access',
      refreshToken: 'second-good-refresh',
      clientId: DI_CLIENT_IDS[2]
    });
    expect(fetchMock.calls).toHaveLength(4);
  });

  it('maps DI exchange fetch rejection to NETWORK_ERROR', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      throw new TypeError('fetch failed');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true
    } satisfies Partial<AppError>);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('surfaces DI exchange rate limiting instead of trying the next client', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      if (callIndex === 1) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({ error: 'rate_limited' }, { status: 429 });
      }

      return jsonResponse({
        access_token: 'should-not-be-used',
        refresh_token: 'should-not-be-used'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'GARMIN_RATE_LIMITED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(2);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('surfaces DI exchange service outages instead of trying the next client', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      if (callIndex === 1) {
        expect(url).toBe(DI_TOKEN_URL);
        return jsonResponse({ error: 'unavailable' }, { status: 503 });
      }

      return jsonResponse({
        access_token: 'should-not-be-used',
        refresh_token: 'should-not-be-used'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'GARMIN_UNAVAILABLE',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(2);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('throws AUTH_FAILED when all DI exchange clients return invalid access tokens', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: callIndex % 2 === 0 ? 123 : '',
        refresh_token: 'invalid-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(DI_CLIENT_IDS.length + 1);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('throws AUTH_TOKEN_EXPIRED and does not write when refresh returns an invalid access token', async () => {
    const tokenStore = createMemoryTokenStore({
      accessToken: unsignedJwt({ exp: 1780747200, client_id: 'stored-client' }),
      refreshToken: 'old-refresh'
    });
    const fetchMock = createFetchMock((url) => {
      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: '',
        refresh_token: 'new-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:50:00.000Z')
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'AUTH_TOKEN_EXPIRED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('keeps the old refresh token when refresh returns an empty refresh token', async () => {
    const tokenStore = createMemoryTokenStore({
      accessToken: unsignedJwt({ exp: 1780747200, client_id: 'stored-client' }),
      refreshToken: 'old-refresh'
    });
    const fetchMock = createFetchMock((url) => {
      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'new-access',
        refresh_token: ''
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:50:00.000Z')
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'new-access',
      refreshToken: 'old-refresh',
      clientId: 'stored-client'
    });
    expect(tokenStore.written).toEqual([
      {
        accessToken: 'new-access',
        refreshToken: 'old-refresh',
        clientId: 'stored-client'
      }
    ]);
  });

  it('omits DI exchange refresh tokens that are empty', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'login-access',
        refresh_token: ''
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'login-access',
      clientId: DI_CLIENT_IDS[0]
    });
    expect(tokenStore.written).toEqual([
      {
        accessToken: 'login-access',
        clientId: DI_CLIENT_IDS[0]
      }
    ]);
  });

  it('falls back to full login when expiring stored tokens are missing refresh data and credentials are available', async () => {
    const tokenStore = createMemoryTokenStore({
      accessToken: unsignedJwt({ exp: 1780747200 })
    });
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'service-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'login-access',
        refresh_token: 'login-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:50:00.000Z'),
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        })
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'login-access',
      refreshToken: 'login-refresh',
      clientId: DI_CLIENT_IDS[0]
    });
    expect(tokenStore.written).toEqual([
      {
        accessToken: 'login-access',
        refreshToken: 'login-refresh',
        clientId: DI_CLIENT_IDS[0]
      }
    ]);
  });

  it('throws AUTH_TOKEN_EXPIRED when expiring stored tokens are missing refresh data and credentials are unavailable', async () => {
    const tokenStore = createMemoryTokenStore({
      accessToken: unsignedJwt({ exp: 1780747200 })
    });
    const fetchMock = createFetchMock(() => {
      throw new Error('fetch should not be called');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:50:00.000Z')
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'AUTH_TOKEN_EXPIRED',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(0);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('prompts for MFA and exchanges the returned service ticket', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse(
          {
            responseStatus: {
              type: 'MFA_REQUIRED'
            },
            customerMfaInfo: {
              mfaLastMethodUsed: 'email'
            }
          },
          {
            headers: {
              'Set-Cookie':
                'SESSION=abc; Path=/; Domain=sso.garmin.com; HttpOnly'
            }
          }
        );
      }

      if (callIndex === 1) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/mfa/verifyCode?`);
        expect(getHeader(init, 'cookie')).toBe('SESSION=abc');
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'mfa-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'mfa-access',
        refresh_token: 'mfa-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        }),
      mfaProvider: () => Promise.resolve('123456')
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'mfa-access',
      refreshToken: 'mfa-refresh',
      clientId: 'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2'
    });

    const mfaBody = readJsonBody(fetchMock.calls[1]?.init);
    expect(mfaBody).toEqual({
      mfaMethod: 'email',
      mfaVerificationCode: '123456',
      rememberMyBrowser: true,
      reconsentList: [],
      mfaSetup: false
    });
  });

  it('maps MFA verify fetch rejection to NETWORK_ERROR', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'MFA_REQUIRED'
          },
          customerMfaInfo: {
            mfaLastMethodUsed: 'email'
          }
        });
      }

      expect(url).toContain(`${SSO_BASE_URL}/mobile/api/mfa/verifyCode?`);
      throw new TypeError('fetch failed');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        }),
      mfaProvider: () => Promise.resolve('123456')
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true
    } satisfies Partial<AppError>);
    expect(tokenStore.written).toHaveLength(0);
  });

  it('defaults the MFA method to email when Garmin omits MFA metadata', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock((url, _init, callIndex) => {
      if (callIndex === 0) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/login?`);
        return jsonResponse({
          responseStatus: {
            type: 'MFA_REQUIRED'
          }
        });
      }

      if (callIndex === 1) {
        expect(url).toContain(`${SSO_BASE_URL}/mobile/api/mfa/verifyCode?`);
        return jsonResponse({
          responseStatus: {
            type: 'SUCCESSFUL'
          },
          serviceTicketId: 'default-mfa-ticket'
        });
      }

      expect(url).toBe(DI_TOKEN_URL);
      return jsonResponse({
        access_token: 'default-mfa-access',
        refresh_token: 'default-mfa-refresh'
      });
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock,
      credentialsProvider: () =>
        Promise.resolve({
          email: 'athlete@example.com',
          password: 'secret'
        }),
      mfaProvider: () => Promise.resolve('654321')
    });

    await expect(authClient.getValidTokens()).resolves.toEqual({
      accessToken: 'default-mfa-access',
      refreshToken: 'default-mfa-refresh',
      clientId: 'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2'
    });

    const mfaBody = readJsonBody(fetchMock.calls[1]?.init);
    expect(mfaBody).toMatchObject({
      mfaMethod: 'email',
      mfaVerificationCode: '654321'
    });
  });

  it('throws a retryable missing credentials error when login cannot start', async () => {
    const tokenStore = createMemoryTokenStore();
    const fetchMock = createFetchMock(() => {
      throw new Error('fetch should not be called');
    });
    const authClient = createGarminAuthClient({
      tokenStore,
      fetch: fetchMock
    });

    await expect(authClient.getValidTokens()).rejects.toMatchObject({
      code: 'AUTH_MISSING_CREDENTIALS',
      retryable: true
    } satisfies Partial<AppError>);
    expect(fetchMock.calls).toHaveLength(0);
  });
});
