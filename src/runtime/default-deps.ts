import { homedir } from 'node:os';
import { createGarminAuthClient } from '../garmin/auth-client.js';
import type { GarminAuthClient } from '../garmin/auth-client.js';
import { createGarminClient } from '../garmin/client.js';
import { createGarminHttpClient } from '../garmin/http.js';
import {
  createTokenStore,
  resolveTokenStoreConfig
} from '../token-store/token-store.js';
import { createGarminUseCases } from '../use-cases/context.js';
import type { CliUseCases } from '../cli/command.js';
import { readCredentials, readMfaCode } from './prompts.js';

export type DefaultDepsInput = {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  fetch?: typeof fetch;
};

export type DefaultDeps = {
  tokenPath: string;
  auth: GarminAuthClient;
  useCases: CliUseCases;
};

export function createDefaultDeps(input: DefaultDepsInput = {}): DefaultDeps {
  const env = input.env ?? process.env;
  const homeDir = input.homeDir ?? homedir();
  const tokenConfig = resolveTokenStoreConfig({ env, homeDir });
  const tokenStore = createTokenStore({
    tokenPath: tokenConfig.tokenPath,
    hardenDirectory: tokenConfig.hardenDirectory
  });
  const auth = createGarminAuthClient({
    tokenStore,
    fetch: input.fetch ?? globalThis.fetch,
    credentialsProvider: () => readCredentials(env),
    mfaProvider: readMfaCode
  });
  const http = createGarminHttpClient({
    auth,
    fetch: input.fetch ?? globalThis.fetch
  });
  const client = createGarminClient({ http });
  const garminUseCases = createGarminUseCases({ client });

  return {
    tokenPath: tokenConfig.tokenPath,
    auth,
    useCases: {
      ...garminUseCases,
      async logout() {
        await auth.logout();
        return {
          removed: true,
          tokenPath: tokenConfig.tokenPath
        };
      }
    }
  };
}
