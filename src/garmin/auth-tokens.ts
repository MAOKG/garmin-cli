import type { StoredTokens } from '../token-store/token-store.js';

export type JwtPayload = {
  exp?: number;
  client_id?: string;
};

const EXPIRY_WINDOW_MS = 15 * 60 * 1000;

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
  if (tokens.expiresAt) {
    return new Date(tokens.expiresAt);
  }

  const payload = decodeJwtPayload(tokens.accessToken);
  return payload.exp === undefined ? undefined : new Date(payload.exp * 1000);
}

export function isAccessTokenExpiringSoon(
  tokens: Pick<StoredTokens, 'accessToken' | 'expiresAt'>,
  now = new Date()
): boolean {
  const expiresAt = getAccessTokenExpiresAt(tokens);
  if (!expiresAt) {
    return false;
  }

  return expiresAt.getTime() - now.getTime() <= EXPIRY_WINDOW_MS;
}

export function extractClientId(
  tokens: Pick<StoredTokens, 'accessToken' | 'clientId'>
): string | undefined {
  return tokens.clientId ?? decodeJwtPayload(tokens.accessToken).client_id;
}
