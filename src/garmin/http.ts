import { AppError } from '../errors/app-error.js';
import type { StoredTokens } from '../token-store/token-store.js';
import { CONNECT_API_BASE_URL } from './constants.js';

export type GarminHttpAuthClient = {
  getValidTokens(): Promise<StoredTokens>;
  refreshAfterUnauthorized(tokens: StoredTokens): Promise<StoredTokens>;
};

export type GarminHttpClient = {
  get(path: string, query?: Record<string, string>): Promise<unknown>;
};

export function createGarminHttpClient(input: {
  fetch: typeof fetch;
  auth: GarminHttpAuthClient;
}): GarminHttpClient {
  return {
    async get(path, query) {
      const tokens = await input.auth.getValidTokens();
      const response = await fetchGarmin(input.fetch, path, query, tokens);

      if (response.status !== 401) {
        return parseGarminResponse(response);
      }

      const refreshedTokens = await input.auth.refreshAfterUnauthorized(tokens);
      return parseGarminResponse(
        await fetchGarmin(input.fetch, path, query, refreshedTokens)
      );
    }
  };
}

async function fetchGarmin(
  fetchImpl: typeof fetch,
  path: string,
  query: Record<string, string> | undefined,
  tokens: StoredTokens
): Promise<Response> {
  try {
    return await fetchImpl(createGarminUrl(path, query), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${tokens.accessToken}`
      }
    });
  } catch (error) {
    throw networkError(error);
  }
}

async function parseGarminResponse(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return {};
  }

  if (response.status === 429) {
    throw rateLimitedError();
  }

  if (response.status >= 500) {
    throw unavailableError();
  }

  if (!response.ok) {
    throw httpStatusError(response.status);
  }

  return readJsonResponse(response);
}

function createGarminUrl(
  path: string,
  query: Record<string, string> | undefined
): string {
  const normalizedPath = `/${path.replace(/^\/+/, '')}`;
  const url = new URL(normalizedPath, CONNECT_API_BASE_URL);

  for (const [key, value] of Object.entries(query ?? {})) {
    url.searchParams.set(key, value);
  }

  return url.toString();
}

function networkError(cause: unknown): AppError {
  return new AppError({
    code: 'NETWORK_ERROR',
    message: 'Network error while contacting Garmin Connect API.',
    retryable: true,
    hint: 'Check your network connection and try again.',
    cause
  });
}

function rateLimitedError(): AppError {
  return new AppError({
    code: 'GARMIN_RATE_LIMITED',
    message: 'Garmin Connect API is rate limited.',
    retryable: true,
    hint: 'Wait before trying Garmin Connect again.'
  });
}

function unavailableError(): AppError {
  return new AppError({
    code: 'GARMIN_UNAVAILABLE',
    message: 'Garmin Connect API is temporarily unavailable.',
    retryable: true,
    hint: 'Try again after Garmin service availability recovers.'
  });
}

async function readJsonResponse(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    return body;
  } catch (error) {
    throw dataUnavailableError(error);
  }
}

function dataUnavailableError(cause: unknown): AppError {
  return new AppError({
    code: 'DATA_UNAVAILABLE',
    message: 'Garmin returned an unreadable JSON response.',
    retryable: true,
    hint: 'Try again later, or check whether Garmin Connect changed its response format.',
    cause
  });
}

function httpStatusError(status: number): AppError {
  return new AppError({
    code: 'NETWORK_ERROR',
    message: `Garmin Connect API request failed with HTTP status ${status}.`,
    retryable: true,
    hint: 'Try again, or check Garmin Connect API availability.'
  });
}
