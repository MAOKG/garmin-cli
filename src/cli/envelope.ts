import type { AppError, AppErrorCode } from '../errors/app-error.js';

export type CommandName =
  | 'today'
  | 'week'
  | 'activities'
  | 'activity'
  | 'logout'
  | 'version';

export type SuccessEnvelope<T> = {
  ok: true;
  command: CommandName;
  generatedAt: string;
  data: T;
};

export type ErrorEnvelope = {
  ok: false;
  command: CommandName;
  generatedAt: string;
  error: {
    code: AppErrorCode;
    message: string;
    retryable: boolean;
    hint?: string;
  };
};

export function successEnvelope<T>(
  command: CommandName,
  data: T,
  now: Date = new Date()
): SuccessEnvelope<T> {
  return {
    ok: true,
    command,
    generatedAt: now.toISOString(),
    data
  };
}

export function errorEnvelope(
  command: CommandName,
  error: AppError,
  now: Date = new Date()
): ErrorEnvelope {
  return {
    ok: false,
    command,
    generatedAt: now.toISOString(),
    error: {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.hint === undefined ? {} : { hint: error.hint })
    }
  };
}
