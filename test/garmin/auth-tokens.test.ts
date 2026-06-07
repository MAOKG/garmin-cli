import { describe, expect, it } from 'vitest';
import {
  decodeJwtPayload,
  extractClientId,
  getAccessTokenExpiresAt,
  isAccessTokenExpiringSoon
} from '../../src/garmin/auth-tokens.js';

function unsignedJwt(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `header.${encoded}.signature`;
}

function malformedPayloadJwt(): string {
  return `header.${Buffer.from('{', 'utf8').toString('base64url')}.signature`;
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

  it('prefers stored expiresAt over JWT exp', () => {
    const expiresAt = getAccessTokenExpiresAt({
      accessToken: unsignedJwt({ exp: 1780747200 }),
      expiresAt: '2026-06-06T13:00:00.000Z'
    });

    expect(expiresAt?.toISOString()).toBe('2026-06-06T13:00:00.000Z');
  });

  it('falls back to JWT exp when stored expiresAt is invalid', () => {
    const expiresAt = getAccessTokenExpiresAt({
      accessToken: unsignedJwt({ exp: 1780747200 }),
      expiresAt: 'not a date'
    });

    expect(expiresAt?.toISOString()).toBe('2026-06-06T12:00:00.000Z');
  });

  it('returns no expiry when JWT payload is missing or malformed', () => {
    expect(getAccessTokenExpiresAt({ accessToken: 'not-a-jwt' })).toBeUndefined();
    expect(
      getAccessTokenExpiresAt({ accessToken: malformedPayloadJwt() })
    ).toBeUndefined();
  });

  it('treats tokens inside the 15 minute window as expiring soon', () => {
    const token = { accessToken: unsignedJwt({ exp: 1780747500 }) };
    const now = new Date('2026-06-06T11:50:01.000Z');

    expect(isAccessTokenExpiringSoon(token, now)).toBe(true);
  });

  it('treats tokens at the 15 minute boundary as expiring soon', () => {
    const token = { accessToken: unsignedJwt({ exp: 1780747200 }) };
    const now = new Date('2026-06-06T11:45:00.000Z');

    expect(isAccessTokenExpiringSoon(token, now)).toBe(true);
  });

  it('does not treat tokens outside the 15 minute window as expiring soon', () => {
    const token = { accessToken: unsignedJwt({ exp: 1780747201 }) };
    const now = new Date('2026-06-06T11:45:00.000Z');

    expect(isAccessTokenExpiringSoon(token, now)).toBe(false);
  });

  it('treats tokens with invalid stored expiresAt and malformed JWT as expiring soon', () => {
    expect(
      isAccessTokenExpiringSoon({
        accessToken: malformedPayloadJwt(),
        expiresAt: 'not a date'
      })
    ).toBe(true);
  });

  it('treats tokens without a readable JWT expiry as expiring soon', () => {
    expect(isAccessTokenExpiringSoon({ accessToken: 'not-a-jwt' })).toBe(true);
    expect(isAccessTokenExpiringSoon({ accessToken: malformedPayloadJwt() }))
      .toBe(true);
  });

  it('extracts stored clientId before JWT client_id', () => {
    expect(
      extractClientId({
        accessToken: unsignedJwt({ client_id: 'jwt-client' }),
        clientId: 'stored-client'
      })
    ).toBe('stored-client');
  });

  it('falls back to JWT client_id', () => {
    expect(extractClientId({ accessToken: unsignedJwt({ client_id: 'client' }) }))
      .toBe('client');
  });

  it('returns no client id for missing or malformed JWT payloads', () => {
    expect(extractClientId({ accessToken: 'not-a-jwt' })).toBeUndefined();
    expect(extractClientId({ accessToken: malformedPayloadJwt() })).toBeUndefined();
  });
});
