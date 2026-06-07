import { chmod, mkdir, open, readFile, rm } from 'node:fs/promises';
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

export type TokenStore = {
  tokenPath: string;
  read(): Promise<StoredTokens | undefined>;
  write(tokens: StoredTokens): Promise<void>;
  delete(): Promise<void>;
};

export function resolveTokenPath(input: ResolveTokenPathInput): string {
  const configuredTokenPath = input.env.GARMIN_CLI_TOKEN_FILE;
  if (configuredTokenPath !== undefined && configuredTokenPath !== '') {
    return configuredTokenPath;
  }

  const configHome = input.env.XDG_CONFIG_HOME;
  if (configHome !== undefined && configHome !== '') {
    return join(configHome, 'garmin-cli', 'tokens.json');
  }

  return join(input.homeDir, '.config', 'garmin-cli', 'tokens.json');
}

export function createTokenStore(input: { tokenPath: string }): TokenStore {
  return {
    tokenPath: input.tokenPath,
    async read() {
      try {
        return JSON.parse(
          await readFile(input.tokenPath, 'utf8')
        ) as StoredTokens;
      } catch (error) {
        if (isFileMissingError(error)) {
          return undefined;
        }

        throw error;
      }
    },
    async write(tokens) {
      const dir = dirname(input.tokenPath);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700);

      const file = await open(input.tokenPath, 'w', 0o600);
      try {
        await file.writeFile(`${JSON.stringify(tokens, null, 2)}\n`, 'utf8');
        await file.chmod(0o600);
      } finally {
        await file.close();
      }
    },
    async delete() {
      await rm(input.tokenPath, { force: true });
    }
  };
}

function isFileMissingError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
