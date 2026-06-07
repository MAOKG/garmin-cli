import { Command } from 'commander';
import {
  errorEnvelope,
  successEnvelope,
  type CommandName
} from './envelope.js';
import { toAppError } from '../errors/app-error.js';

export type CliUseCases = {
  getTodayContext(): Promise<unknown>;
  getWeekContext(): Promise<unknown>;
  listActivities(): Promise<unknown>;
  getActivityDetail(activityId: string): Promise<unknown>;
  logout(): Promise<unknown>;
};

export type CreateCommandInput = {
  useCases: CliUseCases;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  now?: () => Date;
};

export function createCommand(input: CreateCommandInput): Command {
  const stdout = input.stdout ?? ((text: string) => process.stdout.write(text));
  const stderr = input.stderr ?? ((text: string) => process.stderr.write(text));
  const now = input.now ?? (() => new Date());
  const program = new Command();
  const parseAsync = program.parseAsync.bind(program);

  async function runCommand(
    commandName: CommandName,
    action: () => Promise<unknown>
  ): Promise<void> {
    try {
      const data = await action();
      stdout(`${JSON.stringify(successEnvelope(commandName, data, now()))}\n`);
    } catch (error) {
      process.exitCode = 1;
      stderr(
        `${JSON.stringify(errorEnvelope(commandName, toAppError(error), now()))}\n`
      );
    }
  }

  program
    .name('garmin')
    .description('Read-only Garmin Connect CLI for AI agents')
    .showSuggestionAfterError(false)
    .configureOutput({
      writeErr: () => undefined
    })
    .exitOverride();

  program
    .command('today')
    .description('Print today Garmin context')
    .action(() => runCommand('today', () => input.useCases.getTodayContext()));

  program
    .command('week')
    .description('Print seven-day Garmin context')
    .action(() => runCommand('week', () => input.useCases.getWeekContext()));

  program
    .command('activities')
    .description('List recent Garmin activities')
    .action(() =>
      runCommand('activities', () => input.useCases.listActivities())
    );

  program
    .command('activity')
    .description('Print Garmin activity detail')
    .argument('<id>')
    .action((id: string) =>
      runCommand('activity', () => input.useCases.getActivityDetail(id))
    );

  program
    .command('logout')
    .description('Remove stored Garmin tokens')
    .action(() => runCommand('logout', () => input.useCases.logout()));

  program.parseAsync = async (...args) => {
    try {
      return await parseAsync(...args);
    } catch (error) {
      if (!isCommanderError(error)) {
        throw error;
      }

      if (error.exitCode !== 0) {
        process.exitCode = 1;
        stderr(`${JSON.stringify(invalidArgsEnvelope(now()))}\n`);
      }

      return program;
    }
  };

  return program;
}

function invalidArgsEnvelope(now: Date): {
  ok: false;
  command: 'garmin';
  generatedAt: string;
  error: {
    code: 'INVALID_ARGS';
    message: string;
    retryable: false;
    hint: string;
  };
} {
  return {
    ok: false,
    command: 'garmin',
    generatedAt: now.toISOString(),
    error: {
      code: 'INVALID_ARGS',
      message: 'Invalid Garmin CLI command or arguments.',
      retryable: false,
      hint: 'Run garmin --help for supported commands.'
    }
  };
}

function isCommanderError(
  error: unknown
): error is Error & { code: string; exitCode: number } {
  return (
    error instanceof Error &&
    'code' in error &&
    'exitCode' in error &&
    typeof error.code === 'string' &&
    typeof error.exitCode === 'number' &&
    error.code.startsWith('commander.')
  );
}
