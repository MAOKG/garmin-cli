import { describe, expect, it } from 'vitest';
import {
  decodeJwtPayload,
  getAccessTokenExpiresAt,
  isAccessTokenExpiringSoon
} from '../../src/garmin/auth-tokens.js';

function unsignedJwt(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `header.${encoded}.signature`;
}

describe('auth token utilities', () => {
  it('decodes JWT payload JSON', () => {
    expect(
      decodeJwtPayload(unsignedJwt({ exp: 1780747200, client_id: 'client' }))
    ).toEqual({
      exp: 1780747200,
      client_id: 'client'
    });
  });

  it('reads expiry from JWT exp', () => {
    const expiresAt = getAccessTokenExpiresAt({
      accessToken: unsignedJwt({ exp: 1780747200 })
    });

    expect(expiresAt?.toISOString()).toBe('2026-06-06T12:00:00.000Z');
  });

  it('treats tokens inside the 15 minute window as expiring soon', () => {
    const token = { accessToken: unsignedJwt({ exp: 1780747500 }) };
    const now = new Date('2026-06-06T11:50:01.000Z');

    expect(isAccessTokenExpiringSoon(token, now)).toBe(true);
  });
});
