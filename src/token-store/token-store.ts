import { randomUUID } from 'node:crypto';
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

export type StoredTokens = {
  accessToken: string;
  refreshToken?: string;
  clientId?: string;
  expiresAt?: string;
};

export type ResolveTokenPathInput = {
  env: NodeJS.ProcessEnv;
  homeDir: string;
};

export type ResolvedTokenStoreConfig = {
  tokenPath: string;
  hardenDirectory: boolean;
};

export type TokenStore = {
  tokenPath: string;
  read(): Promise<StoredTokens | undefined>;
  write(tokens: StoredTokens): Promise<void>;
  delete(): Promise<void>;
};

export function resolveTokenPath(input: ResolveTokenPathInput): string {
  return resolveTokenStoreConfig(input).tokenPath;
}

export function resolveTokenStoreConfig(
  input: ResolveTokenPathInput
): ResolvedTokenStoreConfig {
  const configuredTokenPath = input.env.GARMIN_CLI_TOKEN_FILE;
  if (configuredTokenPath !== undefined && configuredTokenPath !== '') {
    return {
      tokenPath: configuredTokenPath,
      hardenDirectory: false
    };
  }

  const configHome = input.env.XDG_CONFIG_HOME;
  if (configHome !== undefined && configHome !== '') {
    return {
      tokenPath: join(configHome, 'garmin-cli', 'tokens.json'),
      hardenDirectory: true
    };
  }

  if (input.homeDir === '') {
    throw new Error('homeDir is required to resolve token path');
  }

  return {
    tokenPath: join(input.homeDir, '.config', 'garmin-cli', 'tokens.json'),
    hardenDirectory: true
  };
}

export function createTokenStore(input: {
  tokenPath: string;
  hardenDirectory?: boolean;
}): TokenStore {
  const hardenDirectory = input.hardenDirectory ?? true;

  return {
    tokenPath: input.tokenPath,
    async read() {
      try {
        const content = await readFile(input.tokenPath, 'utf8');
        return parseStoredTokens(content);
      } catch (error) {
        if (isFileMissingError(error)) {
          return undefined;
        }

        throw error;
      }
    },
    async write(tokens) {
      const dir = dirname(input.tokenPath);
      await ensureTokenDirectory(dir, { hardenDirectory });

      const tempPath = join(
        dir,
        `.tokens-${process.pid}-${Date.now()}-${randomUUID()}.tmp`
      );
      let tempCreated = false;
      let renamed = false;
      try {
        const file = await open(tempPath, 'wx', 0o600);
        tempCreated = true;
        try {
          await file.writeFile(
            `${JSON.stringify(normalizeStoredTokens(tokens), null, 2)}\n`,
            'utf8'
          );
          await file.chmod(0o600);
        } finally {
          await file.close();
        }

        await rename(tempPath, input.tokenPath);
        renamed = true;
      } finally {
        if (tempCreated && !renamed) {
          await rm(tempPath, { force: true });
        }
      }
    },
    async delete() {
      await rm(input.tokenPath, { force: true });
    }
  };
}

async function ensureTokenDirectory(
  dir: string,
  input: { hardenDirectory: boolean }
): Promise<void> {
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
  } catch (error) {
    if (!isFileExistsError(error)) {
      throw error;
    }
  }

  const dirStat = await lstat(dir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(
      `Token directory must be a directory and not a symlink: ${dir}`
    );
  }

  if (input.hardenDirectory) {
    await chmod(dir, 0o700);
  }
}

function parseStoredTokens(content: string): StoredTokens {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error('Invalid token file: expected valid JSON', {
      cause: error
    });
  }

  return normalizeStoredTokens(parsed);
}

function normalizeStoredTokens(value: unknown): StoredTokens {
  if (!isRecord(value)) {
    throw new Error('Invalid token file: expected token object');
  }

  const allowedKeys = new Set([
    'accessToken',
    'refreshToken',
    'clientId',
    'expiresAt'
  ]);
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Invalid token file: unexpected field ${key}`);
    }
  }

  if (typeof value.accessToken !== 'string') {
    throw new Error('Invalid token file: accessToken must be a string');
  }

  const tokens: StoredTokens = {
    accessToken: value.accessToken
  };

  if ('refreshToken' in value) {
    if (typeof value.refreshToken !== 'string') {
      throw new Error('Invalid token file: refreshToken must be a string');
    }

    tokens.refreshToken = value.refreshToken;
  }

  if ('clientId' in value) {
    if (typeof value.clientId !== 'string') {
      throw new Error('Invalid token file: clientId must be a string');
    }

    tokens.clientId = value.clientId;
  }

  if ('expiresAt' in value) {
    if (typeof value.expiresAt !== 'string') {
      throw new Error('Invalid token file: expiresAt must be a string');
    }

    tokens.expiresAt = value.expiresAt;
  }

  return tokens;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFileMissingError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function isFileExistsError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}
