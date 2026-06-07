import { describe, expect, it } from 'vitest';
import { errorEnvelope, successEnvelope } from '../../src/cli/envelope.js';
import { AppError } from '../../src/errors/app-error.js';

describe('JSON envelopes', () => {
  it('wraps success data', () => {
    const envelope = successEnvelope('today', { steps: 123 }, new Date('2026-06-06T12:00:00.000Z'));

    expect(envelope).toEqual({
      ok: true,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { steps: 123 }
    });
  });

  it('wraps app errors', () => {
    const envelope = errorEnvelope(
      'today',
      new AppError({
        code: 'AUTH_MFA_REQUIRED',
        message: 'Garmin requires an MFA code.',
        retryable: true
      }),
      new Date('2026-06-06T12:00:00.000Z')
    );

    expect(envelope).toEqual({
      ok: false,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      error: {
        code: 'AUTH_MFA_REQUIRED',
        message: 'Garmin requires an MFA code.',
        retryable: true
      }
    });
  });
});
