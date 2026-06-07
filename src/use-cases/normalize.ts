import { AppError } from '../errors/app-error.js';
import type { ActivitySummary, DailySummary } from './types.js';

type RawRecord = Record<string, unknown>;

export function normalizeDailySummary(raw: unknown): DailySummary {
  const record = asRecord(raw);
  const activeCalories = numberField(record, 'activeKilocalories');
  const wellnessCalories = numberField(record, 'wellnessKilocalories');

  return withoutUndefined({
    steps: numberField(record, 'totalSteps'),
    distanceMeters: numberField(record, 'totalDistanceMeters'),
    activeCalories,
    totalCalories:
      activeCalories === undefined || wellnessCalories === undefined
        ? undefined
        : activeCalories + wellnessCalories
  });
}

export function normalizeActivity(raw: unknown): ActivitySummary {
  const record = asRecord(raw);
  const activityType = asRecord(record.activityType);

  return withoutUndefined({
    id: activityId(record.activityId),
    name: stringField(record, 'activityName'),
    type: stringField(activityType, 'typeKey'),
    startTimeLocal: stringField(record, 'startTimeLocal'),
    durationSeconds: numberField(record, 'duration'),
    distanceMeters: numberField(record, 'distance'),
    calories: numberField(record, 'calories'),
    averageHeartRate: numberField(record, 'averageHR'),
    aerobicTrainingEffect: numberField(record, 'aerobicTrainingEffect')
  });
}

function asRecord(value: unknown): RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RawRecord)
    : {};
}

function stringField(record: RawRecord, field: string): string | undefined {
  const value = record[field];
  return typeof value === 'string' ? value : undefined;
}

function activityId(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  throw new AppError({
    code: 'DATA_UNAVAILABLE',
    message: 'Garmin activity payload is missing a valid activityId.',
    retryable: true
  });
}

function numberField(record: RawRecord, field: string): number | undefined {
  const value = record[field];
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function withoutUndefined<T extends RawRecord>(
  record: T
): { [Key in keyof T]: Exclude<T[Key], undefined> } {
  const result: RawRecord = {};

  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }

  return result as { [Key in keyof T]: Exclude<T[Key], undefined> };
}
