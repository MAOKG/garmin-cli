import { AppError } from '../errors/app-error.js';
import type { StoredTokens } from '../token-store/token-store.js';
import { extractClientId, isAccessTokenExpiringSoon } from './auth-tokens.js';
import {
  DI_CLIENT_IDS,
  DI_GRANT_TYPE,
  DI_TOKEN_URL,
  IOS_LOGIN_USER_AGENT,
  IOS_SERVICE_URL,
  IOS_SSO_CLIENT_ID,
  SSO_BASE_URL
} from './constants.js';
import { createCookieFetch } from './cookie-fetch.js';

type TokenStore = {
  read(): Promise<StoredTokens | undefined>;
  write(tokens: StoredTokens): Promise<void>;
  delete(): Promise<void>;
};

type Credentials = {
  email: string;
  password: string;
};

export type GarminAuthClientOptions = {
  tokenStore: TokenStore;
  fetch: typeof fetch;
  now?: () => Date;
  credentialsProvider?: () => Promise<Credentials | undefined>;
  mfaProvider?: () => Promise<string>;
};

export type GarminAuthClient = {
  getValidTokens(): Promise<StoredTokens>;
  refreshAfterUnauthorized(tokens: StoredTokens): Promise<StoredTokens>;
  logout(): Promise<void>;
};

type GarminLoginResponse = {
  responseStatus?: {
    type?: string;
  };
  serviceTicketId?: string;
  customerMfaInfo?: {
    mfaLastMethodUsed?: string;
  };
};

type DiTokenResponse = {
  access_token?: string;
  refresh_token?: string;
};

const LOGIN_QUERY_PARAMS = {
  clientId: IOS_SSO_CLIENT_ID,
  locale: 'en-US',
  service: IOS_SERVICE_URL
};

export function createGarminAuthClient(
  options: GarminAuthClientOptions
): GarminAuthClient {
  const now = options.now ?? (() => new Date());

  async function loginAndStore(
    missingCredentialsCode: 'AUTH_MISSING_CREDENTIALS' | 'AUTH_TOKEN_EXPIRED'
  ): Promise<StoredTokens> {
    const tokens = await login(options, missingCredentialsCode);
    await options.tokenStore.write(tokens);
    return tokens;
  }

  return {
    async getValidTokens() {
      const stored = await options.tokenStore.read();
      if (stored !== undefined) {
        if (!isAccessTokenExpiringSoon(stored, now())) {
          return stored;
        }

        const refreshed = await refreshTokens(options.fetch, stored);
        await options.tokenStore.write(refreshed);
        return refreshed;
      }

      return loginAndStore('AUTH_MISSING_CREDENTIALS');
    },
    async refreshAfterUnauthorized(tokens) {
      try {
        const refreshed = await refreshTokens(options.fetch, tokens);
        await options.tokenStore.write(refreshed);
        return refreshed;
      } catch (error) {
        if (isAppErrorCode(error, 'AUTH_TOKEN_EXPIRED')) {
          return loginAndStore('AUTH_TOKEN_EXPIRED');
        }

        throw error;
      }
    },
    async logout() {
      await options.tokenStore.delete();
    }
  };
}

async function refreshTokens(
  fetchImpl: typeof fetch,
  tokens: StoredTokens
): Promise<StoredTokens> {
  const clientId = extractClientId(tokens);
  if (tokens.refreshToken === undefined || clientId === undefined) {
    throw tokenExpiredError();
  }

  const response = await fetchImpl(DI_TOKEN_URL, {
    method: 'POST',
    headers: createDiHeaders(clientId),
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: tokens.refreshToken
    })
  });

  if (!response.ok) {
    throw tokenExpiredError();
  }

  const body = (await response.json()) as DiTokenResponse;
  if (body.access_token === undefined) {
    throw tokenExpiredError();
  }

  return withOptionalRefreshToken({
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? tokens.refreshToken,
    clientId
  });
}

async function login(
  options: GarminAuthClientOptions,
  missingCredentialsCode: 'AUTH_MISSING_CREDENTIALS' | 'AUTH_TOKEN_EXPIRED'
): Promise<StoredTokens> {
  const credentials = await options.credentialsProvider?.();
  if (credentials === undefined) {
    throw missingCredentialsError(missingCredentialsCode);
  }

  const cookieFetch = createCookieFetch(options.fetch);
  const loginResponse = await cookieFetch(createSsoUrl('/mobile/api/login'), {
    method: 'POST',
    headers: createLoginHeaders(),
    body: JSON.stringify({
      username: credentials.email,
      password: credentials.password,
      rememberMe: true,
      captchaToken: ''
    })
  });

  if (loginResponse.status === 429) {
    throw new AppError({
      code: 'GARMIN_RATE_LIMITED',
      message: 'Garmin login is rate limited.',
      retryable: true,
      hint: 'Wait before trying again, then rerun authentication.'
    });
  }

  if (!loginResponse.ok) {
    throw authFailedError(true);
  }

  const loginBody = (await loginResponse.json()) as GarminLoginResponse;
  const statusType = loginBody.responseStatus?.type;
  if (statusType === 'SUCCESSFUL' && loginBody.serviceTicketId !== undefined) {
    return exchangeServiceTicket(options.fetch, loginBody.serviceTicketId);
  }

  if (statusType === 'MFA_REQUIRED') {
    return loginWithMfa(
      options,
      cookieFetch,
      loginBody.customerMfaInfo?.mfaLastMethodUsed ?? 'email'
    );
  }

  if (statusType === 'INVALID_USERNAME_PASSWORD') {
    throw authFailedError(false);
  }

  throw authFailedError(true);
}

async function loginWithMfa(
  options: GarminAuthClientOptions,
  cookieFetch: typeof fetch,
  mfaMethod: string
): Promise<StoredTokens> {
  const code = await options.mfaProvider?.();
  if (code === undefined || code === '') {
    throw new AppError({
      code: 'AUTH_MFA_REQUIRED',
      message: 'Garmin login requires MFA.',
      retryable: true,
      hint: 'Run authentication interactively and provide the Garmin MFA code.'
    });
  }

  const response = await cookieFetch(
    createSsoUrl('/mobile/api/mfa/verifyCode'),
    {
      method: 'POST',
      headers: createLoginHeaders(),
      body: JSON.stringify({
        mfaMethod,
        mfaVerificationCode: code,
        rememberMyBrowser: true,
        reconsentList: [],
        mfaSetup: false
      })
    }
  );

  if (!response.ok) {
    throw authFailedError(true);
  }

  const body = (await response.json()) as GarminLoginResponse;
  if (
    body.responseStatus?.type === 'SUCCESSFUL' &&
    body.serviceTicketId !== undefined
  ) {
    return exchangeServiceTicket(options.fetch, body.serviceTicketId);
  }

  throw authFailedError(true);
}

async function exchangeServiceTicket(
  fetchImpl: typeof fetch,
  serviceTicket: string
): Promise<StoredTokens> {
  for (const clientId of DI_CLIENT_IDS) {
    const response = await fetchImpl(DI_TOKEN_URL, {
      method: 'POST',
      headers: createDiHeaders(clientId),
      body: new URLSearchParams({
        client_id: clientId,
        service_ticket: serviceTicket,
        grant_type: DI_GRANT_TYPE,
        service_url: IOS_SERVICE_URL
      })
    });

    if (response.ok) {
      const body = (await response.json()) as DiTokenResponse;
      if (body.access_token !== undefined) {
        return withOptionalRefreshToken({
          accessToken: body.access_token,
          refreshToken: body.refresh_token,
          clientId
        });
      }
    }
  }

  throw authFailedError(true);
}

function createSsoUrl(path: string): string {
  return `${SSO_BASE_URL}${path}?${new URLSearchParams(
    LOGIN_QUERY_PARAMS
  ).toString()}`;
}

function createLoginHeaders(): Record<string, string> {
  return {
    'User-Agent': IOS_LOGIN_USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    'Content-Type': 'application/json',
    Origin: SSO_BASE_URL
  };
}

function createDiHeaders(clientId: string): Record<string, string> {
  return {
    ...createNativeGarminHeaders(),
    Accept: 'application/json',
    Authorization: `Basic ${Buffer.from(`${clientId}:`).toString('base64')}`,
    'Content-Type': 'application/x-www-form-urlencoded'
  };
}

function createNativeGarminHeaders(): Record<string, string> {
  return {
    'User-Agent': 'GCM-Android-5.23',
    'X-Garmin-User-Agent':
      'com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0',
    'X-Garmin-Client-Platform': 'Android',
    'X-Lang': 'en'
  };
}

function missingCredentialsError(
  code: 'AUTH_MISSING_CREDENTIALS' | 'AUTH_TOKEN_EXPIRED'
): AppError {
  if (code === 'AUTH_TOKEN_EXPIRED') {
    return tokenExpiredError();
  }

  return new AppError({
    code,
    message: 'Missing Garmin credentials.',
    retryable: true,
    hint: 'Provide Garmin credentials or run authentication interactively.'
  });
}

function tokenExpiredError(): AppError {
  return new AppError({
    code: 'AUTH_TOKEN_EXPIRED',
    message: 'Garmin refresh token is missing, expired, or invalid.',
    retryable: true,
    hint: 'Provide Garmin credentials or run authentication interactively.'
  });
}

function authFailedError(retryable: boolean): AppError {
  return new AppError({
    code: 'AUTH_FAILED',
    message: 'Garmin authentication failed.',
    retryable,
    hint: retryable
      ? 'Try again, or run authentication interactively if Garmin requires additional verification.'
      : 'Check the Garmin email and password, then try again.'
  });
}

function isAppErrorCode(error: unknown, code: AppError['code']): boolean {
  return error instanceof AppError && error.code === code;
}

function withOptionalRefreshToken(input: {
  accessToken: string;
  refreshToken: string | undefined;
  clientId: string;
}): StoredTokens {
  const tokens: StoredTokens = {
    accessToken: input.accessToken,
    clientId: input.clientId
  };

  if (input.refreshToken !== undefined) {
    tokens.refreshToken = input.refreshToken;
  }

  return tokens;
}
