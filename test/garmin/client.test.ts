import { describe, expect, it, vi } from 'vitest';
import type { AppError } from '../../src/errors/app-error.js';
import { createGarminClient } from '../../src/garmin/client.js';

function expectAppError(error: unknown, code: AppError['code']): AppError {
  expect(error).toBeInstanceOf(Error);
  const appError = error as AppError;
  expect(appError.name).toBe('AppError');
  expect(appError.code).toBe(code);
  expect(appError.retryable).toBe(true);
  return appError;
}

describe('Garmin client endpoints', () => {
  it('resolves displayName from social profile when omitted', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ displayName: 'maosen' })
      .mockResolvedValueOnce({});
    const client = createGarminClient({ http: { get } });

    await client.getDailySummary('2026-06-06');

    expect(get).toHaveBeenCalledWith('/userprofile-service/socialProfile');
    expect(get).toHaveBeenCalledWith(
      '/usersummary-service/usersummary/daily/maosen',
      { calendarDate: '2026-06-06' }
    );
  });

  it('caches resolved displayName', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ displayName: 'maosen' })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({});
    const client = createGarminClient({ http: { get } });

    await expect(client.getDisplayName()).resolves.toBe('maosen');
    await client.getDailySummary('2026-06-06');
    await client.getDailySummaryChart('2026-06-06');

    expect(get).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenNthCalledWith(1, '/userprofile-service/socialProfile');
    expect(get).toHaveBeenNthCalledWith(
      2,
      '/usersummary-service/usersummary/daily/maosen',
      { calendarDate: '2026-06-06' }
    );
    expect(get).toHaveBeenNthCalledWith(
      3,
      '/wellness-service/wellness/dailySummaryChart/maosen',
      { date: '2026-06-06' }
    );
  });

  it('fetches daily context endpoint family', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: 'maosen' });

    await client.getDailySummary('2026-06-06');
    await client.getSleep('2026-06-06');
    await client.getHrv('2026-06-06');

    expect(get).toHaveBeenCalledWith(
      '/usersummary-service/usersummary/daily/maosen',
      { calendarDate: '2026-06-06' }
    );
    expect(get).toHaveBeenCalledWith(
      '/wellness-service/wellness/dailySleepData/maosen',
      {
        date: '2026-06-06',
        nonSleepBufferMinutes: '60'
      }
    );
    expect(get).toHaveBeenCalledWith('/hrv-service/hrv/2026-06-06');
  });

  it('fetches wellness endpoints', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: 'maosen' });

    await client.getDailySummaryChart('2026-06-06');
    await client.getStress('2026-06-06');
    await client.getBodyBattery('2026-06-01', '2026-06-06');
    await client.getBodyBattery('2026-06-06');
    await client.getRestingHeartRate('2026-06-06');

    expect(get).toHaveBeenCalledWith(
      '/wellness-service/wellness/dailySummaryChart/maosen',
      { date: '2026-06-06' }
    );
    expect(get).toHaveBeenCalledWith(
      '/wellness-service/wellness/dailyStress/2026-06-06'
    );
    expect(get).toHaveBeenCalledWith(
      '/wellness-service/wellness/bodyBattery/reports/daily',
      { startDate: '2026-06-01', endDate: '2026-06-06' }
    );
    expect(get).toHaveBeenCalledWith(
      '/wellness-service/wellness/bodyBattery/reports/daily',
      { startDate: '2026-06-06', endDate: '2026-06-06' }
    );
    expect(get).toHaveBeenCalledWith(
      '/userstats-service/wellness/daily/maosen',
      {
        fromDate: '2026-06-06',
        untilDate: '2026-06-06',
        metricId: '60'
      }
    );
  });

  it('fetches activity endpoints', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: 'maosen' });

    await client.listActivities({ start: 0, limit: 20 });
    await client.getActivity('123');
    await client.getActivitySplits('123');

    expect(get).toHaveBeenCalledWith(
      '/activitylist-service/activities/search/activities',
      { start: '0', limit: '20' }
    );
    expect(get).toHaveBeenCalledWith('/activity-service/activity/123');
    expect(get).toHaveBeenCalledWith('/activity-service/activity/123/splits');
  });

  it('omits undefined activity search dates and stringifies provided values', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: 'maosen' });

    await client.listActivities({
      start: 5,
      limit: 10,
      startDate: '2026-06-01'
    });

    expect(get).toHaveBeenCalledWith(
      '/activitylist-service/activities/search/activities',
      { start: '5', limit: '10', startDate: '2026-06-01' }
    );
  });

  it('encodes displayName and activityId path segments', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({
      http: { get },
      displayName: 'mao sen/name'
    });

    await client.getDailySummary('2026-06-06');
    await client.getActivity('id/with space');
    await client.getActivitySplits('id/with space');

    expect(get).toHaveBeenCalledWith(
      '/usersummary-service/usersummary/daily/mao%20sen%2Fname',
      { calendarDate: '2026-06-06' }
    );
    expect(get).toHaveBeenCalledWith(
      '/activity-service/activity/id%2Fwith%20space'
    );
    expect(get).toHaveBeenCalledWith(
      '/activity-service/activity/id%2Fwith%20space/splits'
    );
  });

  it('throws retryable DATA_UNAVAILABLE when social profile lacks displayName', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get } });

    await expect(client.getDisplayName()).rejects.toSatisfy(
      (error: unknown) => {
        const appError = expectAppError(error, 'DATA_UNAVAILABLE');
        expect(appError.message).toContain('displayName');
        return true;
      }
    );
  });

  it('throws retryable DATA_UNAVAILABLE when provided displayName is empty', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: '' });

    await expect(client.getDailySummary('2026-06-06')).rejects.toSatisfy(
      (error: unknown) => {
        const appError = expectAppError(error, 'DATA_UNAVAILABLE');
        expect(appError.message).toContain('displayName');
        return true;
      }
    );
  });

  it('throws retryable DATA_UNAVAILABLE when social profile displayName is empty', async () => {
    const get = vi.fn().mockResolvedValue({ displayName: '' });
    const client = createGarminClient({ http: { get } });

    await expect(client.getDisplayName()).rejects.toSatisfy(
      (error: unknown) => {
        const appError = expectAppError(error, 'DATA_UNAVAILABLE');
        expect(appError.message).toContain('displayName');
        return true;
      }
    );
  });
});
