export type AppErrorCode =
  | 'AUTH_MISSING_CREDENTIALS'
  | 'AUTH_MFA_REQUIRED'
  | 'AUTH_FAILED'
  | 'AUTH_TOKEN_EXPIRED'
  | 'GARMIN_RATE_LIMITED'
  | 'GARMIN_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'DATA_UNAVAILABLE'
  | 'INVALID_ARGS'
  | 'INTERNAL_ERROR';

export type AppErrorInput = {
  code: AppErrorCode;
  message: string;
  retryable: boolean;
  hint?: string;
  cause?: unknown;
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  readonly hint?: string;

  constructor(input: AppErrorInput) {
    super(input.message);
    this.name = 'AppError';
    this.code = input.code;
    this.retryable = input.retryable;
    if (input.hint !== undefined) {
      this.hint = input.hint;
    }
    if (input.cause !== undefined) {
      this.cause = input.cause;
    }
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  return new AppError({
    code: 'INTERNAL_ERROR',
    message: 'Unexpected internal error.',
    retryable: false,
    cause: error
  });
}
