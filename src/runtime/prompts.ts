import prompts from 'prompts';
import { AppError } from '../errors/app-error.js';

type Credentials = {
  email: string;
  password: string;
};

export async function readCredentials(
  env: NodeJS.ProcessEnv = process.env
): Promise<Credentials | undefined> {
  const email = env.GARMIN_EMAIL?.trim();
  const password = env.GARMIN_PASSWORD;
  if (
    email !== undefined &&
    email !== '' &&
    password !== undefined &&
    password.trim() !== ''
  ) {
    return { email, password };
  }

  if (process.stdin.isTTY !== true) {
    return undefined;
  }

  const response = await prompts([
    {
      type: 'text',
      name: 'email',
      message: 'Garmin email'
    },
    {
      type: 'password',
      name: 'password',
      message: 'Garmin password'
    }
  ]);
  const promptedEmail = getNonEmptyTrimmedString(response.email);
  const promptedPassword = getNonEmptyPreservedString(response.password);
  if (promptedEmail === undefined || promptedPassword === undefined) {
    throw new AppError({
      code: 'AUTH_MISSING_CREDENTIALS',
      message: 'Garmin credentials are required.',
      retryable: true,
      hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD, or run garmin interactively.'
    });
  }

  return {
    email: promptedEmail,
    password: promptedPassword
  };
}

export async function readMfaCode(): Promise<string> {
  if (process.stdin.isTTY !== true) {
    throw new AppError({
      code: 'AUTH_MFA_REQUIRED',
      message: 'Garmin login requires MFA.',
      retryable: true,
      hint: 'Run authentication interactively and provide the Garmin MFA code.'
    });
  }

  const response = await prompts({
    type: 'text',
    name: 'code',
    message: 'Garmin MFA code'
  });
  const code = getNonEmptyTrimmedString(response.code);
  if (code === undefined) {
    throw new AppError({
      code: 'AUTH_MFA_REQUIRED',
      message: 'Garmin login requires MFA.',
      retryable: true,
      hint: 'Run authentication interactively and provide the Garmin MFA code.'
    });
  }

  return code;
}

function getNonEmptyTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function getNonEmptyPreservedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  if (value.trim() === '') {
    return undefined;
  }

  return value;
}
