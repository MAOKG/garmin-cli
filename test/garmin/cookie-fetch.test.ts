import { describe, expect, it } from 'vitest';
import { createCookieFetch } from '../../src/garmin/cookie-fetch.js';

type FetchCall = {
  input: Parameters<typeof fetch>[0];
  init: RequestInit | undefined;
};

type FetchMock = typeof fetch & {
  calls: FetchCall[];
};

function createFetchMock(
  handler: (
    input: Parameters<typeof fetch>[0],
    init: RequestInit | undefined,
    callIndex: number
  ) => Response | Promise<Response>
): FetchMock {
  const calls: FetchCall[] = [];
  const mock = (async (input, init) => {
    const callIndex = calls.length;
    calls.push({ input, init });
    return handler(input, init, callIndex);
  }) as FetchMock;
  mock.calls = calls;
  return mock;
}

function getHeader(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name);
}

describe('createCookieFetch', () => {
  it('stores Garmin SSO login cookies and sends them to MFA verification', async () => {
    const loginUrl = 'https://sso.garmin.com/mobile/api/login?clientId=client';
    const mfaUrl =
      'https://sso.garmin.com/mobile/api/mfa/verifyCode?clientId=client';
    const baseFetch = createFetchMock((_input, _init, callIndex) => {
      if (callIndex === 0) {
        return new Response('{}', {
          headers: {
            'set-cookie': 'SESSION=abc; Path=/; Domain=sso.garmin.com; HttpOnly'
          }
        });
      }

      return new Response('{}');
    });
    const cookieFetch = createCookieFetch(baseFetch);

    await cookieFetch(loginUrl, {
      headers: {
        Accept: 'application/json'
      }
    });
    await cookieFetch(mfaUrl, {
      headers: {
        'Content-Type': 'application/json'
      }
    });

    expect(getHeader(baseFetch.calls[0]?.init, 'cookie')).toBeNull();
    expect(getHeader(baseFetch.calls[1]?.init, 'cookie')).toBe('SESSION=abc');
    expect(getHeader(baseFetch.calls[1]?.init, 'content-type')).toBe(
      'application/json'
    );
  });
});
