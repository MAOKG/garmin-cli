import { describe, expect, it, vi } from 'vitest';
import { createCommand } from '../../src/cli/command.js';
import { AppError } from '../../src/errors/app-error.js';

type UseCases = Parameters<typeof createCommand>[0]['useCases'];

function createUseCases(overrides: Partial<UseCases> = {}): UseCases {
  return {
    getTodayContext: vi.fn().mockResolvedValue({ date: '2026-06-06' }),
    getWeekContext: vi.fn().mockResolvedValue({ startDate: '2026-06-01' }),
    listActivities: vi.fn().mockResolvedValue({ activities: [] }),
    getActivityDetail: vi.fn().mockResolvedValue({ activity: { id: '123' } }),
    logout: vi.fn().mockResolvedValue({ removed: true }),
    ...overrides
  };
}

function createTestCommand(input: {
  useCases?: UseCases;
  stdout?: string[];
  stderr?: string[];
}) {
  const stdout = input.stdout ?? [];
  const stderr = input.stderr ?? [];
  const useCases = input.useCases ?? createUseCases();
  const command = createCommand({
    useCases,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    now: () => new Date('2026-06-06T12:00:00.000Z')
  });

  return { command, stdout, stderr, useCases };
}

function parseJsonOutput(output: string[]): unknown {
  return JSON.parse(output[0] ?? '');
}

describe('CLI commands', () => {
  it('prints JSON for today', async () => {
    const getTodayContext = vi.fn().mockResolvedValue({ date: '2026-06-06' });
    const { command, stdout, stderr } = createTestCommand({
      useCases: createUseCases({ getTodayContext })
    });

    await command.parseAsync(['node', 'garmin', 'today']);

    expect(getTodayContext).toHaveBeenCalledOnce();
    expect(stderr).toEqual([]);
    expect(parseJsonOutput(stdout)).toEqual({
      ok: true,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { date: '2026-06-06' }
    });
  });

  it('dispatches week and prints an envelope', async () => {
    const getWeekContext = vi
      .fn()
      .mockResolvedValue({ startDate: '2026-06-01' });
    const { command, stdout } = createTestCommand({
      useCases: createUseCases({ getWeekContext })
    });

    await command.parseAsync(['node', 'garmin', 'week']);

    expect(getWeekContext).toHaveBeenCalledOnce();
    expect(parseJsonOutput(stdout)).toEqual({
      ok: true,
      command: 'week',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { startDate: '2026-06-01' }
    });
  });

  it('dispatches activities and prints an envelope', async () => {
    const listActivities = vi.fn().mockResolvedValue({ activities: [] });
    const { command, stdout } = createTestCommand({
      useCases: createUseCases({ listActivities })
    });

    await command.parseAsync(['node', 'garmin', 'activities']);

    expect(listActivities).toHaveBeenCalledOnce();
    expect(parseJsonOutput(stdout)).toEqual({
      ok: true,
      command: 'activities',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { activities: [] }
    });
  });

  it('dispatches activity detail with the activity id and prints an envelope', async () => {
    const getActivityDetail = vi
      .fn()
      .mockResolvedValue({ activity: { id: '123' } });
    const { command, stdout } = createTestCommand({
      useCases: createUseCases({ getActivityDetail })
    });

    await command.parseAsync(['node', 'garmin', 'activity', 'abc-123']);

    expect(getActivityDetail).toHaveBeenCalledWith('abc-123');
    expect(parseJsonOutput(stdout)).toEqual({
      ok: true,
      command: 'activity',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { activity: { id: '123' } }
    });
  });

  it('dispatches logout and prints an envelope', async () => {
    const logout = vi.fn().mockResolvedValue({ removed: true });
    const { command, stdout } = createTestCommand({
      useCases: createUseCases({ logout })
    });

    await command.parseAsync(['node', 'garmin', 'logout']);

    expect(logout).toHaveBeenCalledOnce();
    expect(parseJsonOutput(stdout)).toEqual({
      ok: true,
      command: 'logout',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { removed: true }
    });
  });

  it('writes an error envelope to stderr and sets a non-zero exit code on command failure', async () => {
    const originalExitCode = process.exitCode;
    const useCases = createUseCases({
      getTodayContext: vi.fn().mockRejectedValue(
        new AppError({
          code: 'AUTH_MISSING_CREDENTIALS',
          message: 'Garmin credentials are required.',
          retryable: true,
          hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD.'
        })
      )
    });
    const { command, stdout, stderr } = createTestCommand({ useCases });
    process.exitCode = undefined;
    let observedExitCode: string | number | undefined;

    try {
      await command.parseAsync(['node', 'garmin', 'today']);
      observedExitCode = process.exitCode;
    } finally {
      process.exitCode = originalExitCode;
    }

    expect(stdout).toEqual([]);
    expect(JSON.parse(stderr[0] ?? '')).toEqual({
      ok: false,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      error: {
        code: 'AUTH_MISSING_CREDENTIALS',
        message: 'Garmin credentials are required.',
        retryable: true,
        hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD.'
      }
    });
    expect(observedExitCode).toBe(1);
  });

  it('writes a stable JSON error for invalid commands', async () => {
    const originalExitCode = process.exitCode;
    const { command, stdout, stderr } = createTestCommand({});
    process.exitCode = undefined;
    let observedExitCode: string | number | undefined;

    try {
      await command.parseAsync(['node', 'garmin', 'unknown']);
      observedExitCode = process.exitCode;
    } finally {
      process.exitCode = originalExitCode;
    }

    expect(stdout).toEqual([]);
    expect(JSON.parse(stderr[0] ?? '')).toEqual({
      ok: false,
      command: 'garmin',
      generatedAt: '2026-06-06T12:00:00.000Z',
      error: {
        code: 'INVALID_ARGS',
        message: 'Invalid Garmin CLI command or arguments.',
        retryable: false,
        hint: 'Run garmin --help for supported commands.'
      }
    });
    expect(observedExitCode).toBe(1);
  });
});
