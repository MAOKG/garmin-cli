import { describe, expect, it } from 'vitest';
import { AppError, toAppError } from '../../src/errors/app-error.js';

describe('AppError', () => {
  it('keeps stable machine fields', () => {
    const error = new AppError({
      code: 'AUTH_MISSING_CREDENTIALS',
      message: 'Missing Garmin credentials.',
      retryable: true,
      hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD.'
    });

    expect(error.code).toBe('AUTH_MISSING_CREDENTIALS');
    expect(error.retryable).toBe(true);
    expect(error.hint).toBe('Set GARMIN_EMAIL and GARMIN_PASSWORD.');
  });

  it('converts unknown errors to INTERNAL_ERROR', () => {
    const error = toAppError(new Error('boom'));

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe('Unexpected internal error.');
    expect(error.retryable).toBe(false);
  });
});
