import { AppError } from '../errors/app-error.js';

export type HttpClient = {
  get(path: string, query?: Record<string, string>): Promise<unknown>;
};

export type GarminClientInput = {
  http: HttpClient;
  displayName?: string;
};

export type ListActivitiesInput = {
  start: number;
  limit: number;
  startDate?: string;
  endDate?: string;
};

export type GarminClient = {
  getDisplayName(): Promise<string>;
  getDailySummary(date: string): Promise<unknown>;
  getDailySummaryChart(date: string): Promise<unknown>;
  getSleep(date: string): Promise<unknown>;
  getStress(date: string): Promise<unknown>;
  getBodyBattery(startDate: string, endDate?: string): Promise<unknown>;
  getRestingHeartRate(date: string): Promise<unknown>;
  getHrv(date: string): Promise<unknown>;
  listActivities(input: ListActivitiesInput): Promise<unknown>;
  getActivity(activityId: string): Promise<unknown>;
  getActivitySplits(activityId: string): Promise<unknown>;
};

export function createGarminClient(input: GarminClientInput): GarminClient {
  let displayName = input.displayName;

  async function getDisplayName(): Promise<string> {
    if (displayName !== undefined) {
      if (!isUsableDisplayName(displayName)) {
        throw dataUnavailableDisplayNameError();
      }

      return displayName;
    }

    const socialProfile = await input.http.get(
      '/userprofile-service/socialProfile'
    );

    if (!hasDisplayName(socialProfile)) {
      throw dataUnavailableDisplayNameError();
    }

    displayName = socialProfile.displayName;
    return displayName;
  }

  async function getEncodedDisplayName(): Promise<string> {
    return encodeURIComponent(await getDisplayName());
  }

  return {
    getDisplayName,

    async getDailySummary(date) {
      return input.http.get(
        `/usersummary-service/usersummary/daily/${await getEncodedDisplayName()}`,
        { calendarDate: date }
      );
    },

    async getDailySummaryChart(date) {
      return input.http.get(
        `/wellness-service/wellness/dailySummaryChart/${await getEncodedDisplayName()}`,
        { date }
      );
    },

    async getSleep(date) {
      return input.http.get(
        `/wellness-service/wellness/dailySleepData/${await getEncodedDisplayName()}`,
        { date, nonSleepBufferMinutes: '60' }
      );
    },

    getStress(date) {
      return input.http.get(`/wellness-service/wellness/dailyStress/${date}`);
    },

    getBodyBattery(startDate, endDate = startDate) {
      return input.http.get(
        '/wellness-service/wellness/bodyBattery/reports/daily',
        { startDate, endDate }
      );
    },

    async getRestingHeartRate(date) {
      return input.http.get(
        `/userstats-service/wellness/daily/${await getEncodedDisplayName()}`,
        { fromDate: date, untilDate: date, metricId: '60' }
      );
    },

    getHrv(date) {
      return input.http.get(`/hrv-service/hrv/${date}`);
    },

    listActivities({ start, limit, startDate, endDate }) {
      return input.http.get(
        '/activitylist-service/activities/search/activities',
        omitUndefined({
          start: String(start),
          limit: String(limit),
          startDate,
          endDate
        })
      );
    },

    getActivity(activityId) {
      return input.http.get(
        `/activity-service/activity/${encodeURIComponent(activityId)}`
      );
    },

    getActivitySplits(activityId) {
      return input.http.get(
        `/activity-service/activity/${encodeURIComponent(activityId)}/splits`
      );
    }
  };
}

function hasDisplayName(value: unknown): value is { displayName: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'displayName' in value &&
    isUsableDisplayName(value.displayName)
  );
}

function isUsableDisplayName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function dataUnavailableDisplayNameError(): AppError {
  return new AppError({
    code: 'DATA_UNAVAILABLE',
    message: 'Garmin social profile did not include a usable displayName.',
    retryable: true,
    hint: 'Try again later, or check whether Garmin Connect changed its social profile response format.'
  });
}

function omitUndefined(
  query: Record<string, string | undefined>
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(query).filter((entry): entry is [string, string] => {
      const [, value] = entry;
      return value !== undefined;
    })
  );
}
