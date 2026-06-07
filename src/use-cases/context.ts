import { normalizeActivity, normalizeDailySummary } from './normalize.js';
import type { ActivitySummary, DailySummary } from './types.js';

export type GarminClient = {
  getDailySummary(date: string): Promise<unknown>;
  getSleep(date: string): Promise<unknown>;
  getStress(date: string): Promise<unknown>;
  getBodyBattery(startDate: string, endDate?: string): Promise<unknown>;
  getRestingHeartRate(date: string): Promise<unknown>;
  getHrv(date: string): Promise<unknown>;
  listActivities(input: {
    start: number;
    limit: number;
    startDate?: string;
    endDate?: string;
  }): Promise<unknown>;
  getActivity(activityId: string): Promise<unknown>;
  getActivitySplits(activityId: string): Promise<unknown>;
};

type GarminUseCasesInput = {
  client: GarminClient;
  now?: () => Date;
};

type TodayContext = {
  date: string;
  dailySummary?: DailySummary;
  sleep?: unknown;
  stress?: unknown;
  bodyBattery?: unknown;
  restingHeartRate?: unknown;
  hrv?: unknown;
  activities: ActivitySummary[];
};

type WeekContext = {
  startDate: string;
  endDate: string;
  activities: ActivitySummary[];
};

type ActivityListContext = {
  activities: ActivitySummary[];
};

type ActivityDetailContext = {
  activity: ActivitySummary;
  splits: unknown;
};

type RawRecord = Record<string, unknown>;

export function createGarminUseCases(input: GarminUseCasesInput): {
  getTodayContext(): Promise<TodayContext>;
  getWeekContext(): Promise<WeekContext>;
  listActivities(): Promise<ActivityListContext>;
  getActivityDetail(activityId: string): Promise<ActivityDetailContext>;
} {
  const { client } = input;

  function localToday(): Date {
    return input.now?.() ?? new Date();
  }

  return {
    async getTodayContext() {
      const date = formatDate(localToday());
      const [
        dailySummary,
        sleep,
        stress,
        bodyBattery,
        restingHeartRate,
        hrv,
        activities
      ] = await Promise.allSettled([
        client.getDailySummary(date),
        client.getSleep(date),
        client.getStress(date),
        client.getBodyBattery(date, date),
        client.getRestingHeartRate(date),
        client.getHrv(date),
        client.listActivities({
          start: 0,
          limit: 20,
          startDate: date,
          endDate: date
        })
      ]);

      return withoutUndefined({
        date,
        dailySummary:
          dailySummary.status === 'fulfilled'
            ? normalizeDailySummary(dailySummary.value)
            : undefined,
        sleep: settledValue(sleep),
        stress: settledValue(stress),
        bodyBattery: settledValue(bodyBattery),
        restingHeartRate: settledValue(restingHeartRate),
        hrv: settledValue(hrv),
        activities: normalizeActivityList(settledValue(activities))
      });
    },

    async getWeekContext() {
      const endDateValue = localToday();
      const startDateValue = addDays(endDateValue, -6);
      const endDate = formatDate(endDateValue);
      const startDate = formatDate(startDateValue);
      const activities = await client.listActivities({
        start: 0,
        limit: 100,
        startDate,
        endDate
      });

      return {
        startDate,
        endDate,
        activities: normalizeActivityList(activities)
      };
    },

    async listActivities() {
      const activities = await client.listActivities({ start: 0, limit: 20 });

      return { activities: normalizeActivityList(activities) };
    },

    async getActivityDetail(activityId) {
      const [activity, splits] = await Promise.all([
        client.getActivity(activityId),
        client.getActivitySplits(activityId)
      ]);

      return { activity: normalizeActivity(activity), splits };
    }
  };
}

function settledValue<T>(result: PromiseSettledResult<T>): T | undefined {
  return result.status === 'fulfilled' ? result.value : undefined;
}

function normalizeActivityList(value: unknown): ActivitySummary[] {
  return Array.isArray(value) ? value.map(normalizeActivity) : [];
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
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
