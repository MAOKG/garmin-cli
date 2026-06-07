import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AppError } from '../../src/errors/app-error.js';
import {
  normalizeActivity,
  normalizeDailySummary
} from '../../src/use-cases/normalize.js';

function readFixture(name: string): unknown {
  const path = fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function expectDataUnavailable(error: unknown): AppError {
  expect(error).toBeInstanceOf(Error);
  const appError = error as AppError;
  expect(appError.name).toBe('AppError');
  expect(appError.code).toBe('DATA_UNAVAILABLE');
  expect(appError.retryable).toBe(true);
  return appError;
}

function expectActivityIdUnavailable(raw: unknown): void {
  try {
    normalizeActivity(raw);
  } catch (error) {
    expectDataUnavailable(error);
    return;
  }

  throw new Error('Expected normalizeActivity to throw DATA_UNAVAILABLE.');
}

describe('Garmin data normalizers', () => {
  it('maps daily summary fields to compact factual data', () => {
    const summary = normalizeDailySummary(readFixture('daily-summary.json'));

    expect(summary).toEqual({
      steps: 7321,
      distanceMeters: 6420,
      activeCalories: 540,
      totalCalories: 2420
    });
    expect(summary).not.toHaveProperty('signals');
  });

  it('maps activity fields to compact factual data', () => {
    const activity = normalizeActivity(readFixture('activity.json'));

    expect(activity).toEqual({
      id: '123',
      name: 'Morning Run',
      type: 'running',
      startTimeLocal: '2026-06-06 07:30:00',
      durationSeconds: 1800,
      distanceMeters: 5000,
      calories: 360,
      averageHeartRate: 145,
      aerobicTrainingEffect: 3.1
    });
    expect(activity).not.toHaveProperty('signals');
    expect(activity).not.toHaveProperty('judgment');
    expect(activity).not.toHaveProperty('labels');
  });

  it('omits missing optional activity fields', () => {
    const activity = normalizeActivity({ activityId: 456 });

    expect(activity).toEqual({ id: '456' });
    expect(Object.keys(activity)).toEqual(['id']);
  });

  it('throws DATA_UNAVAILABLE when activityId is missing', () => {
    expectActivityIdUnavailable({ activityName: 'Morning Run' });
  });

  it('throws DATA_UNAVAILABLE when activityId is an empty string', () => {
    expectActivityIdUnavailable({ activityId: '' });
  });

  it('throws DATA_UNAVAILABLE when activityId has the wrong type', () => {
    for (const activityId of [null, { id: 123 }]) {
      expectActivityIdUnavailable({ activityId });
    }
  });

  it('throws DATA_UNAVAILABLE when activityId is non-finite', () => {
    for (const activityId of [Number.NaN, Infinity, -Infinity]) {
      expectActivityIdUnavailable({ activityId });
    }
  });
});
