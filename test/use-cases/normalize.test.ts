import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  normalizeActivity,
  normalizeDailySummary
} from '../../src/use-cases/normalize.js';

function readFixture(name: string): unknown {
  const path = fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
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
    expect(normalizeActivity(readFixture('activity.json'))).toEqual({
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
  });

  it('omits missing optional activity fields', () => {
    const activity = normalizeActivity({ activityId: 456 });

    expect(activity).toEqual({ id: '456' });
    expect(Object.keys(activity)).toEqual(['id']);
  });
});
