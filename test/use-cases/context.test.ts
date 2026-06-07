import { describe, expect, it, vi } from 'vitest';
import { createGarminUseCases } from '../../src/use-cases/context.js';
import type { GarminClient } from '../../src/use-cases/context.js';

type GarminClientMock = {
  [Key in keyof GarminClient]: ReturnType<typeof vi.fn<GarminClient[Key]>>;
};

function createClient(
  overrides: Partial<GarminClientMock> = {}
): GarminClientMock {
  return {
    getDailySummary: vi.fn<GarminClient['getDailySummary']>(),
    getSleep: vi.fn<GarminClient['getSleep']>(),
    getStress: vi.fn<GarminClient['getStress']>(),
    getBodyBattery: vi.fn<GarminClient['getBodyBattery']>(),
    getRestingHeartRate: vi.fn<GarminClient['getRestingHeartRate']>(),
    getHrv: vi.fn<GarminClient['getHrv']>(),
    listActivities: vi.fn<GarminClient['listActivities']>(),
    getActivity: vi.fn<GarminClient['getActivity']>(),
    getActivitySplits: vi.fn<GarminClient['getActivitySplits']>(),
    ...overrides
  };
}

function rawActivity(
  activityId: string | number,
  name = 'Morning Run'
): unknown {
  return {
    activityId,
    activityName: name,
    activityType: { typeKey: 'running' },
    startTimeLocal: '2026-06-07 07:30:00',
    duration: 1800,
    distance: 5000,
    calories: 360,
    averageHR: 145,
    aerobicTrainingEffect: 3.1
  };
}

describe('Garmin use-case contexts', () => {
  it('builds today context from available data', async () => {
    const dailySummary = {
      totalSteps: 7321,
      totalDistanceMeters: 6420,
      activeKilocalories: 540,
      wellnessKilocalories: 1880
    };
    const sleep = { sleepTimeSeconds: 25200 };
    const stress = { maxStressLevel: 78 };
    const bodyBattery = [{ charged: 35 }];
    const restingHeartRate = { restingHeartRate: 58 };
    const hrv = { weeklyAvg: 42 };
    const client = createClient({
      getDailySummary: vi.fn().mockResolvedValue(dailySummary),
      getSleep: vi.fn().mockResolvedValue(sleep),
      getStress: vi.fn().mockResolvedValue(stress),
      getBodyBattery: vi.fn().mockResolvedValue(bodyBattery),
      getRestingHeartRate: vi.fn().mockResolvedValue(restingHeartRate),
      getHrv: vi.fn().mockResolvedValue(hrv),
      listActivities: vi.fn().mockResolvedValue([rawActivity('123')])
    });
    const useCases = createGarminUseCases({
      client,
      now: () => new Date(2026, 5, 7, 9, 15)
    });

    const context = await useCases.getTodayContext();

    expect(context).toEqual({
      date: '2026-06-07',
      dailySummary: {
        steps: 7321,
        distanceMeters: 6420,
        activeCalories: 540,
        totalCalories: 2420
      },
      sleep,
      stress,
      bodyBattery,
      restingHeartRate,
      hrv,
      activities: [
        {
          id: '123',
          name: 'Morning Run',
          type: 'running',
          startTimeLocal: '2026-06-07 07:30:00',
          durationSeconds: 1800,
          distanceMeters: 5000,
          calories: 360,
          averageHeartRate: 145,
          aerobicTrainingEffect: 3.1
        }
      ]
    });
    expect(client.listActivities).toHaveBeenCalledWith({
      start: 0,
      limit: 20,
      startDate: '2026-06-07',
      endDate: '2026-06-07'
    });
    expect(context).not.toHaveProperty('signals');
    expect(context).not.toHaveProperty('judgment');
    expect(context).not.toHaveProperty('labels');
    expect(context.activities[0]).not.toHaveProperty('signals');
    expect(context.activities[0]).not.toHaveProperty('judgment');
    expect(context.activities[0]).not.toHaveProperty('labels');
  });

  it('omits unavailable optional metrics without failing today', async () => {
    const client = createClient({
      getDailySummary: vi.fn().mockResolvedValue({ totalSteps: 1000 }),
      getSleep: vi.fn().mockRejectedValue(new Error('sleep unavailable')),
      getStress: vi.fn().mockRejectedValue(new Error('stress unavailable')),
      getBodyBattery: vi
        .fn()
        .mockRejectedValue(new Error('body battery unavailable')),
      getRestingHeartRate: vi
        .fn()
        .mockRejectedValue(new Error('resting heart rate unavailable')),
      getHrv: vi.fn().mockRejectedValue(new Error('hrv unavailable')),
      listActivities: vi.fn().mockResolvedValue([rawActivity(456, 'Ride')])
    });
    const useCases = createGarminUseCases({
      client,
      now: () => new Date(2026, 5, 7, 9, 15)
    });

    const context = await useCases.getTodayContext();

    expect(context).toEqual({
      date: '2026-06-07',
      dailySummary: { steps: 1000 },
      activities: [
        {
          id: '456',
          name: 'Ride',
          type: 'running',
          startTimeLocal: '2026-06-07 07:30:00',
          durationSeconds: 1800,
          distanceMeters: 5000,
          calories: 360,
          averageHeartRate: 145,
          aerobicTrainingEffect: 3.1
        }
      ]
    });
  });

  it('rejects today context with the original daily summary error', async () => {
    const dailySummaryFailure = new Error('daily summary unavailable');
    const client = createClient({
      getDailySummary: vi.fn().mockRejectedValue(dailySummaryFailure),
      getSleep: vi.fn().mockResolvedValue({}),
      getStress: vi.fn().mockResolvedValue({}),
      getBodyBattery: vi.fn().mockResolvedValue({}),
      getRestingHeartRate: vi.fn().mockResolvedValue({}),
      getHrv: vi.fn().mockResolvedValue({}),
      listActivities: vi.fn().mockResolvedValue([rawActivity('123')])
    });
    const useCases = createGarminUseCases({
      client,
      now: () => new Date(2026, 5, 7, 9, 15)
    });

    await expect(useCases.getTodayContext()).rejects.toBe(dailySummaryFailure);
  });

  it('rejects today context with the original same-day activities error', async () => {
    const activitiesFailure = new Error('activities unavailable');
    const client = createClient({
      getDailySummary: vi.fn().mockResolvedValue({ totalSteps: 1000 }),
      getSleep: vi.fn().mockResolvedValue({}),
      getStress: vi.fn().mockResolvedValue({}),
      getBodyBattery: vi.fn().mockResolvedValue({}),
      getRestingHeartRate: vi.fn().mockResolvedValue({}),
      getHrv: vi.fn().mockResolvedValue({}),
      listActivities: vi.fn().mockRejectedValue(activitiesFailure)
    });
    const useCases = createGarminUseCases({
      client,
      now: () => new Date(2026, 5, 7, 9, 15)
    });

    await expect(useCases.getTodayContext()).rejects.toBe(activitiesFailure);
  });

  it('returns seven-day week context ending on local today', async () => {
    const client = createClient({
      listActivities: vi.fn().mockResolvedValue([rawActivity('789')])
    });
    const useCases = createGarminUseCases({
      client,
      now: () => new Date(2026, 5, 7, 9, 15)
    });

    const context = await useCases.getWeekContext();

    expect(context).toEqual({
      startDate: '2026-06-01',
      endDate: '2026-06-07',
      activities: [
        expect.objectContaining({
          id: '789',
          name: 'Morning Run'
        })
      ]
    });
    expect(client.listActivities).toHaveBeenCalledWith({
      start: 0,
      limit: 100,
      startDate: '2026-06-01',
      endDate: '2026-06-07'
    });
  });

  it('lists latest activities and normalizes them', async () => {
    const client = createClient({
      listActivities: vi.fn().mockResolvedValue([rawActivity('123')])
    });
    const useCases = createGarminUseCases({ client });

    const result = await useCases.listActivities();

    expect(result).toEqual({
      activities: [
        expect.objectContaining({
          id: '123',
          name: 'Morning Run'
        })
      ]
    });
    expect(client.listActivities).toHaveBeenCalledWith({ start: 0, limit: 20 });
  });

  it('returns activity detail with normalized activity and raw splits', async () => {
    const splits = [{ splitNumber: 1, distance: 1000 }];
    const client = createClient({
      getActivity: vi.fn().mockResolvedValue(rawActivity('123')),
      getActivitySplits: vi.fn().mockResolvedValue(splits)
    });
    const useCases = createGarminUseCases({ client });

    const detail = await useCases.getActivityDetail('123');

    expect(detail.activity).toEqual(
      expect.objectContaining({
        id: '123',
        name: 'Morning Run'
      })
    );
    expect(detail.splits).toBe(splits);
    expect(client.getActivity).toHaveBeenCalledWith('123');
    expect(client.getActivitySplits).toHaveBeenCalledWith('123');
  });

  it('rejects activity detail when activity or splits fail', async () => {
    const activityFailure = new Error('activity unavailable');
    const splitsFailure = new Error('splits unavailable');
    const useCasesWithActivityFailure = createGarminUseCases({
      client: createClient({
        getActivity: vi.fn().mockRejectedValue(activityFailure),
        getActivitySplits: vi.fn().mockResolvedValue([])
      })
    });
    const useCasesWithSplitsFailure = createGarminUseCases({
      client: createClient({
        getActivity: vi.fn().mockResolvedValue(rawActivity('123')),
        getActivitySplits: vi.fn().mockRejectedValue(splitsFailure)
      })
    });

    await expect(
      useCasesWithActivityFailure.getActivityDetail('123')
    ).rejects.toBe(activityFailure);
    await expect(
      useCasesWithSplitsFailure.getActivityDetail('123')
    ).rejects.toBe(splitsFailure);
  });
});
