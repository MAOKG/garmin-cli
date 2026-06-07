import type { StoredTokens } from '../token-store/token-store.js';

export type JwtPayload = {
  exp?: number;
  client_id?: string;
};

const EXPIRY_WINDOW_MS = 15 * 60 * 1000;

type JwtExpiry = {
  expiresAt?: Date;
  readable: boolean;
};

export function decodeJwtPayload(token: string): JwtPayload {
  const [, payload] = token.split('.');
  if (!payload) {
    return {};
  }

  return JSON.parse(
    Buffer.from(payload, 'base64url').toString('utf8')
  ) as JwtPayload;
}

export function getAccessTokenExpiresAt(
  tokens: Pick<StoredTokens, 'accessToken' | 'expiresAt'>
): Date | undefined {
  const storedExpiresAt = parseDate(tokens.expiresAt);
  if (storedExpiresAt) {
    return storedExpiresAt;
  }

  return getJwtExpiry(tokens.accessToken).expiresAt;
}

export function isAccessTokenExpiringSoon(
  tokens: Pick<StoredTokens, 'accessToken' | 'expiresAt'>,
  now = new Date()
): boolean {
  const storedExpiresAt = parseDate(tokens.expiresAt);
  if (storedExpiresAt) {
    return expiresWithinWindow(storedExpiresAt, now);
  }

  const jwtExpiry = getJwtExpiry(tokens.accessToken);
  if (jwtExpiry.expiresAt) {
    return expiresWithinWindow(jwtExpiry.expiresAt, now);
  }

  return hasStoredExpiresAt(tokens.expiresAt) || !jwtExpiry.readable;
}

export function extractClientId(
  tokens: Pick<StoredTokens, 'accessToken' | 'clientId'>
): string | undefined {
  return tokens.clientId ?? tryDecodeJwtPayload(tokens.accessToken)?.client_id;
}

function parseDate(value: string | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function hasStoredExpiresAt(value: string | undefined): boolean {
  return value !== undefined && value !== '';
}

function getJwtExpiry(token: string): JwtExpiry {
  const payload = tryDecodeJwtPayload(token);
  if (typeof payload?.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return { readable: false };
  }

  const expiresAt = new Date(payload.exp * 1000);
  return Number.isNaN(expiresAt.getTime())
    ? { readable: false }
    : { expiresAt, readable: true };
}

function expiresWithinWindow(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() - now.getTime() <= EXPIRY_WINDOW_MS;
}

function tryDecodeJwtPayload(token: string): JwtPayload | undefined {
  try {
    return decodeJwtPayload(token);
  } catch {
    return undefined;
  }
}
