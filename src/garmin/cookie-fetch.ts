import { CookieJar } from 'tough-cookie';

type HeadersWithSetCookie = Headers & {
  getSetCookie?: () => string[];
};

export function createCookieFetch(baseFetch: typeof fetch): typeof fetch {
  const jar = new CookieJar();

  return async (input, init) => {
    const url = getRequestUrl(input);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    const cookieHeader = await jar.getCookieString(url);

    if (cookieHeader !== '') {
      const existingCookieHeader = headers.get('cookie');
      headers.set(
        'cookie',
        existingCookieHeader === null
          ? cookieHeader
          : `${existingCookieHeader}; ${cookieHeader}`
      );
    }

    const response = await baseFetch(input, {
      ...init,
      headers
    });

    await storeSetCookieHeaders(jar, url, response.headers);

    return response;
  };
}

function getRequestUrl(input: Parameters<typeof fetch>[0]): string {
  if (input instanceof Request) {
    return input.url;
  }

  return String(input);
}

async function storeSetCookieHeaders(
  jar: CookieJar,
  url: string,
  headers: Headers
): Promise<void> {
  for (const setCookieHeader of getSetCookieHeaders(headers)) {
    await jar.setCookie(setCookieHeader, url);
  }
}

function getSetCookieHeaders(headers: Headers): string[] {
  const headersWithSetCookie = headers as HeadersWithSetCookie;
  const setCookieHeaders = headersWithSetCookie.getSetCookie?.();
  if (setCookieHeaders !== undefined && setCookieHeaders.length > 0) {
    return setCookieHeaders;
  }

  const setCookieHeader = headers.get('set-cookie');
  return setCookieHeader === null ? [] : [setCookieHeader];
}
