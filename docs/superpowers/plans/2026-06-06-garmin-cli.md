# Garmin CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a read-only TypeScript `garmin` CLI that returns fresh Garmin Connect training and recovery data as stable JSON for AI agents.

**Architecture:** The CLI is split into command parsing, JSON envelopes, use cases, a Garmin API/auth client, and a restrictive XDG token store. Garmin health/activity payloads are never cached; only auth tokens are persisted.

**Tech Stack:** Node.js 20+, TypeScript, Commander, Vitest, tsup, tsx, ESLint, Prettier, `tough-cookie`, and mocked `fetch` tests by default.

---

## File Structure

- Create `package.json`: package metadata, `garmin` bin, scripts, runtime dependencies.
- Create `tsconfig.json`: strict TypeScript settings.
- Create `vitest.config.ts`: unit-test configuration.
- Create `eslint.config.mjs`: TypeScript lint entrypoint.
- Create `.prettierrc.json`: formatting rules.
- Create `src/index.ts`: executable CLI entrypoint with shebang.
- Create `src/cli/command.ts`: Commander command tree and dependency injection.
- Create `src/cli/envelope.ts`: success/error JSON envelope helpers.
- Create `src/errors/app-error.ts`: stable application error codes.
- Create `src/token-store/token-store.ts`: XDG token path, secure read/write/delete.
- Create `src/garmin/auth-tokens.ts`: token shape, JWT expiry parsing, expiry window logic.
- Create `src/garmin/cookie-fetch.ts`: cookie-aware fetch wrapper for Garmin SSO login and MFA.
- Create `src/garmin/auth-client.ts`: login, refresh, token reuse, post-401 retry support.
- Create `src/garmin/http.ts`: authenticated Garmin HTTP request wrapper.
- Create `src/garmin/client.ts`: v0 Garmin endpoint methods.
- Create `src/use-cases/types.ts`: agent-facing normalized schema types.
- Create `src/use-cases/normalize.ts`: raw Garmin payload normalization helpers.
- Create `src/use-cases/context.ts`: `today`, `week`, `activities`, `activity` use cases.
- Create `src/runtime/default-deps.ts`: production dependency wiring.
- Create `src/runtime/prompts.ts`: interactive credentials and MFA prompts.
- Create `scripts/live-smoke.ts`: opt-in live smoke command guarded by `GARMIN_CLI_LIVE=1`.
- Create `test/fixtures/*.json`: small Garmin-like fixtures used by normalizer tests.
- Create `test/**/*.test.ts`: unit tests for every layer.
- Modify `README.md`: install, auth, token path, commands, JSON contract.

## Garmin Endpoint Subset

Use only these v0 endpoint families, based on the public `cyberjunky/python-garminconnect` client:

- Daily summary: `/usersummary-service/usersummary/daily/{displayName}?calendarDate=YYYY-MM-DD`
- Daily summary chart: `/wellness-service/wellness/dailySummaryChart/{displayName}?date=YYYY-MM-DD`
- Sleep: `/wellness-service/wellness/dailySleepData/{displayName}?date=YYYY-MM-DD&nonSleepBufferMinutes=60`
- Stress: `/wellness-service/wellness/dailyStress/YYYY-MM-DD`
- Body battery: `/wellness-service/wellness/bodyBattery/reports/daily?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`
- Resting heart rate: `/userstats-service/wellness/daily/{displayName}?fromDate=YYYY-MM-DD&untilDate=YYYY-MM-DD&metricId=60`
- HRV: `/hrv-service/hrv/YYYY-MM-DD`
- Activities list: `/activitylist-service/activities/search/activities`
- Activity summary: `/activity-service/activity/{activityId}`
- Activity splits: `/activity-service/activity/{activityId}/splits`

## Task 1: Scaffold TypeScript CLI Tooling

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `eslint.config.mjs`
- Create: `.prettierrc.json`
- Create: `src/index.ts`

- [ ] **Step 1: Create package metadata**

Create `package.json`:

```json
{
  "name": "garmin-cli",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": {
    "garmin": "./dist/index.js"
  },
  "files": [
    "dist",
    "README.md"
  ],
  "scripts": {
    "build": "tsup src/index.ts --format esm --dts --sourcemap --clean",
    "dev": "tsx src/index.ts",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "lint": "eslint .",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit",
    "verify": "yarn typecheck && yarn lint && yarn format:check && yarn test"
  },
  "engines": {
    "node": ">=20"
  }
}
```

- [ ] **Step 2: Install dependencies**

Run:

```bash
yarn add commander prompts tough-cookie
yarn add -D @eslint/js @types/node @types/prompts eslint prettier tsup tsx typescript typescript-eslint vitest
```

Expected: both commands exit `0` and `yarn.lock` is created.

- [ ] **Step 3: Create TypeScript config**

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": ".",
    "types": ["node", "vitest/globals"]
  },
  "include": ["src", "test", "scripts", "vitest.config.ts", "eslint.config.mjs"]
}
```

- [ ] **Step 4: Create Vitest config**

Create `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    restoreMocks: true
  }
});
```

- [ ] **Step 5: Create ESLint config**

Create `eslint.config.mjs`:

```js
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error'
    }
  }
);
```

- [ ] **Step 6: Create Prettier config**

Create `.prettierrc.json`:

```json
{
  "singleQuote": true,
  "semi": true,
  "trailingComma": "none"
}
```

- [ ] **Step 7: Create temporary executable entrypoint**

Create `src/index.ts`:

```ts
#!/usr/bin/env node

console.log(
  JSON.stringify({
    ok: true,
    command: 'version',
    generatedAt: new Date().toISOString(),
    data: { version: '0.1.0' }
  })
);
```

- [ ] **Step 8: Verify scaffold**

Run:

```bash
yarn verify
yarn build
node dist/index.js
```

Expected: `yarn verify` exits `0`, `yarn build` exits `0`, and `node dist/index.js` prints valid JSON with `ok: true`.

- [ ] **Step 9: Commit scaffold**

Run:

```bash
git add package.json yarn.lock tsconfig.json vitest.config.ts eslint.config.mjs .prettierrc.json src/index.ts
git commit -m "chore: scaffold TypeScript CLI"
```

## Task 2: Add Application Errors And JSON Envelopes

**Files:**
- Create: `src/errors/app-error.ts`
- Create: `src/cli/envelope.ts`
- Test: `test/errors/app-error.test.ts`
- Test: `test/cli/envelope.test.ts`

- [ ] **Step 1: Write error tests**

Create `test/errors/app-error.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { AppError, toAppError } from '../../src/errors/app-error.js';

describe('AppError', () => {
  it('keeps stable machine fields', () => {
    const error = new AppError({
      code: 'AUTH_MISSING_CREDENTIALS',
      message: 'Missing Garmin credentials.',
      retryable: true,
      hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD.'
    });

    expect(error.code).toBe('AUTH_MISSING_CREDENTIALS');
    expect(error.retryable).toBe(true);
    expect(error.hint).toBe('Set GARMIN_EMAIL and GARMIN_PASSWORD.');
  });

  it('converts unknown errors to INTERNAL_ERROR', () => {
    const error = toAppError(new Error('boom'));

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe('Unexpected internal error.');
    expect(error.retryable).toBe(false);
  });
});
```

- [ ] **Step 2: Run error tests to verify failure**

Run:

```bash
yarn vitest run test/errors/app-error.test.ts
```

Expected: FAIL because `src/errors/app-error.ts` does not exist.

- [ ] **Step 3: Implement errors**

Create `src/errors/app-error.ts`:

```ts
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
    this.hint = input.hint;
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
```

- [ ] **Step 4: Write envelope tests**

Create `test/cli/envelope.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { errorEnvelope, successEnvelope } from '../../src/cli/envelope.js';
import { AppError } from '../../src/errors/app-error.js';

describe('JSON envelopes', () => {
  it('wraps success data', () => {
    const envelope = successEnvelope('today', { steps: 123 }, new Date('2026-06-06T12:00:00.000Z'));

    expect(envelope).toEqual({
      ok: true,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { steps: 123 }
    });
  });

  it('wraps app errors', () => {
    const envelope = errorEnvelope(
      'today',
      new AppError({
        code: 'AUTH_MFA_REQUIRED',
        message: 'Garmin requires an MFA code.',
        retryable: true
      }),
      new Date('2026-06-06T12:00:00.000Z')
    );

    expect(envelope).toEqual({
      ok: false,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      error: {
        code: 'AUTH_MFA_REQUIRED',
        message: 'Garmin requires an MFA code.',
        retryable: true
      }
    });
  });
});
```

- [ ] **Step 5: Implement envelopes**

Create `src/cli/envelope.ts`:

```ts
import type { AppError, AppErrorCode } from '../errors/app-error.js';

export type CommandName = 'today' | 'week' | 'activities' | 'activity' | 'logout' | 'version';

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
```

- [ ] **Step 6: Verify and commit**

Run:

```bash
yarn vitest run test/errors/app-error.test.ts test/cli/envelope.test.ts
yarn verify
git add src/errors/app-error.ts src/cli/envelope.ts test/errors/app-error.test.ts test/cli/envelope.test.ts
git commit -m "feat: add JSON envelopes and app errors"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 3: Implement Secure XDG Token Store

**Files:**
- Create: `src/token-store/token-store.ts`
- Test: `test/token-store/token-store.test.ts`

- [ ] **Step 1: Write token-store tests**

Create `test/token-store/token-store.test.ts`:

```ts
import { mkdtemp, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { createTokenStore, resolveTokenPath } from '../../src/token-store/token-store.js';

describe('token store', () => {
  it('uses GARMIN_CLI_TOKEN_FILE before XDG_CONFIG_HOME', () => {
    const tokenPath = resolveTokenPath({
      env: {
        GARMIN_CLI_TOKEN_FILE: '/tmp/custom-garmin-token.json',
        XDG_CONFIG_HOME: '/tmp/xdg'
      },
      homeDir: '/home/example'
    });

    expect(tokenPath).toBe('/tmp/custom-garmin-token.json');
  });

  it('uses XDG config default', () => {
    const tokenPath = resolveTokenPath({
      env: { XDG_CONFIG_HOME: '/tmp/xdg' },
      homeDir: '/home/example'
    });

    expect(tokenPath).toBe('/tmp/xdg/garmin-cli/tokens.json');
  });

  it('writes token file with owner-only permissions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile });

    await store.write({ accessToken: 'access', refreshToken: 'refresh', clientId: 'client' });

    const fileStat = await stat(tokenFile);
    expect(fileStat.mode & 0o777).toBe(0o600);
    await expect(store.read()).resolves.toEqual({
      accessToken: 'access',
      refreshToken: 'refresh',
      clientId: 'client'
    });
  });
});
```

- [ ] **Step 2: Run token-store tests to verify failure**

Run:

```bash
yarn vitest run test/token-store/token-store.test.ts
```

Expected: FAIL because `src/token-store/token-store.ts` does not exist.

- [ ] **Step 3: Implement token store**

Create `src/token-store/token-store.ts`:

```ts
import { mkdir, open, readFile, rm } from 'node:fs/promises';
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

export function resolveTokenPath(input: ResolveTokenPathInput): string {
  if (input.env.GARMIN_CLI_TOKEN_FILE) {
    return input.env.GARMIN_CLI_TOKEN_FILE;
  }

  const configHome = input.env.XDG_CONFIG_HOME ?? join(input.homeDir, '.config');
  return join(configHome, 'garmin-cli', 'tokens.json');
}

export function createTokenStore(input: { tokenPath: string }) {
  return {
    tokenPath: input.tokenPath,

    async read(): Promise<StoredTokens | undefined> {
      try {
        const text = await readFile(input.tokenPath, 'utf8');
        return JSON.parse(text) as StoredTokens;
      } catch (error) {
        if (isNodeError(error) && error.code === 'ENOENT') {
          return undefined;
        }
        throw error;
      }
    },

    async write(tokens: StoredTokens): Promise<void> {
      const dir = dirname(input.tokenPath);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const file = await open(input.tokenPath, 'w', 0o600);
      try {
        await file.writeFile(`${JSON.stringify(tokens, null, 2)}\n`, 'utf8');
      } finally {
        await file.chmod(0o600);
        await file.close();
      }
    },

    async delete(): Promise<void> {
      await rm(input.tokenPath, { force: true });
    }
  };
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
```

- [ ] **Step 4: Verify and commit**

Run:

```bash
yarn vitest run test/token-store/token-store.test.ts
yarn verify
git add src/token-store/token-store.ts test/token-store/token-store.test.ts
git commit -m "feat: add secure token store"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 4: Add Token Expiry Utilities

**Files:**
- Create: `src/garmin/auth-tokens.ts`
- Test: `test/garmin/auth-tokens.test.ts`

- [ ] **Step 1: Write expiry tests**

Create `test/garmin/auth-tokens.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { decodeJwtPayload, getAccessTokenExpiresAt, isAccessTokenExpiringSoon } from '../../src/garmin/auth-tokens.js';

function unsignedJwt(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `header.${encoded}.signature`;
}

describe('auth token utilities', () => {
  it('decodes JWT payload JSON', () => {
    expect(decodeJwtPayload(unsignedJwt({ exp: 1780756800, client_id: 'client' }))).toEqual({
      exp: 1780756800,
      client_id: 'client'
    });
  });

  it('reads expiry from JWT exp', () => {
    const expiresAt = getAccessTokenExpiresAt({ accessToken: unsignedJwt({ exp: 1780756800 }) });

    expect(expiresAt?.toISOString()).toBe('2026-06-06T12:00:00.000Z');
  });

  it('treats tokens inside the 15 minute window as expiring soon', () => {
    const token = { accessToken: unsignedJwt({ exp: 1780757400 }) };
    const now = new Date('2026-06-06T11:50:01.000Z');

    expect(isAccessTokenExpiringSoon(token, now)).toBe(true);
  });
});
```

- [ ] **Step 2: Implement expiry utilities**

Create `src/garmin/auth-tokens.ts`:

```ts
import type { StoredTokens } from '../token-store/token-store.js';

export type JwtPayload = {
  exp?: number;
  client_id?: string;
};

const EXPIRY_WINDOW_MS = 15 * 60 * 1000;

export function decodeJwtPayload(token: string): JwtPayload {
  const [, payload] = token.split('.');
  if (!payload) {
    return {};
  }

  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as JwtPayload;
}

export function getAccessTokenExpiresAt(tokens: Pick<StoredTokens, 'accessToken' | 'expiresAt'>): Date | undefined {
  if (tokens.expiresAt) {
    return new Date(tokens.expiresAt);
  }

  const payload = decodeJwtPayload(tokens.accessToken);
  return payload.exp === undefined ? undefined : new Date(payload.exp * 1000);
}

export function isAccessTokenExpiringSoon(tokens: Pick<StoredTokens, 'accessToken' | 'expiresAt'>, now = new Date()): boolean {
  const expiresAt = getAccessTokenExpiresAt(tokens);
  if (!expiresAt) {
    return false;
  }

  return expiresAt.getTime() - now.getTime() <= EXPIRY_WINDOW_MS;
}

export function extractClientId(tokens: Pick<StoredTokens, 'accessToken' | 'clientId'>): string | undefined {
  return tokens.clientId ?? decodeJwtPayload(tokens.accessToken).client_id;
}
```

- [ ] **Step 3: Verify and commit**

Run:

```bash
yarn vitest run test/garmin/auth-tokens.test.ts
yarn verify
git add src/garmin/auth-tokens.ts test/garmin/auth-tokens.test.ts
git commit -m "feat: add Garmin token expiry utilities"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 5: Add Garmin Auth Client With Mocked Refresh And Login

**Files:**
- Create: `src/garmin/cookie-fetch.ts`
- Create: `src/garmin/auth-client.ts`
- Create: `src/garmin/constants.ts`
- Test: `test/garmin/cookie-fetch.test.ts`
- Test: `test/garmin/auth-client.test.ts`

- [ ] **Step 1: Write cookie-fetch tests**

Create `test/garmin/cookie-fetch.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createCookieFetch } from '../../src/garmin/cookie-fetch.js';

describe('cookie fetch', () => {
  it('stores set-cookie and sends cookie on the next request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{}', {
          status: 200,
          headers: { 'set-cookie': 'SESSION=abc; Path=/; HttpOnly' }
        })
      )
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const cookieFetch = createCookieFetch(fetchMock);

    await cookieFetch('https://sso.garmin.com/mobile/api/login', { method: 'POST' });
    await cookieFetch('https://sso.garmin.com/mobile/api/mfa/verifyCode', { method: 'POST' });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://sso.garmin.com/mobile/api/mfa/verifyCode',
      expect.objectContaining({
        headers: expect.objectContaining({ Cookie: 'SESSION=abc' })
      })
    );
  });
});
```

- [ ] **Step 2: Implement cookie-fetch**

Create `src/garmin/cookie-fetch.ts`:

```ts
import { CookieJar } from 'tough-cookie';

export function createCookieFetch(baseFetch: typeof fetch): typeof fetch {
  const jar = new CookieJar();

  return async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input.toString();
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const cookie = await jar.getCookieString(url);
    const response = await baseFetch(input, {
      ...init,
      headers: cookie ? { ...headers, Cookie: cookie } : headers
    });

    for (const setCookie of readSetCookieHeaders(response.headers)) {
      await jar.setCookie(setCookie, url);
    }

    return response;
  };
}

function readSetCookieHeaders(headers: Headers): string[] {
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (getSetCookie) {
    return getSetCookie.call(headers);
  }

  const combined = headers.get('set-cookie');
  return combined ? [combined] : [];
}
```

- [ ] **Step 3: Write auth-client tests**

Create `test/garmin/auth-client.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createGarminAuthClient } from '../../src/garmin/auth-client.js';
import type { StoredTokens } from '../../src/token-store/token-store.js';

function createMemoryStore(initial?: StoredTokens) {
  let value = initial;
  return {
    async read() {
      return value;
    },
    async write(next: StoredTokens) {
      value = next;
    },
    async delete() {
      value = undefined;
    },
    current() {
      return value;
    }
  };
}

describe('Garmin auth client', () => {
  it('uses stored tokens when they are not expiring soon', async () => {
    const store = createMemoryStore({
      accessToken: 'header.eyJleHAiOjE3ODA3NTc0MDB9.signature',
      refreshToken: 'refresh',
      clientId: 'client'
    });
    const fetchMock = vi.fn();
    const client = createGarminAuthClient({
      tokenStore: store,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:00:00.000Z')
    });

    await expect(client.getValidTokens()).resolves.toMatchObject({ refreshToken: 'refresh' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes stored tokens inside the expiry window', async () => {
    const store = createMemoryStore({
      accessToken: 'header.eyJleHAiOjE3ODA3NTc0MDB9.signature',
      refreshToken: 'old-refresh',
      clientId: 'client'
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'new-access', refresh_token: 'new-refresh' }), { status: 200 })
    );
    const client = createGarminAuthClient({
      tokenStore: store,
      fetch: fetchMock,
      now: () => new Date('2026-06-06T11:50:01.000Z')
    });

    await expect(client.getValidTokens()).resolves.toMatchObject({ accessToken: 'new-access' });
    expect(store.current()).toMatchObject({ refreshToken: 'new-refresh' });
  });

  it('falls back to full login when refresh fails after unauthorized', async () => {
    const store = createMemoryStore({
      accessToken: 'old-access',
      refreshToken: 'expired-refresh',
      clientId: 'client'
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ST-123' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'new-access', refresh_token: 'new-refresh' }), { status: 200 }));
    const client = createGarminAuthClient({
      tokenStore: store,
      fetch: fetchMock,
      credentialsProvider: async () => ({ email: 'person@example.com', password: 'secret' })
    });

    await expect(
      client.refreshAfterUnauthorized({
        accessToken: 'old-access',
        refreshToken: 'expired-refresh',
        clientId: 'client'
      })
    ).resolves.toMatchObject({ accessToken: 'new-access', refreshToken: 'new-refresh' });
    expect(store.current()).toMatchObject({ accessToken: 'new-access' });
  });

  it('prompts for MFA and exchanges the returned service ticket', async () => {
    const store = createMemoryStore();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ responseStatus: { type: 'MFA_REQUIRED' }, customerMfaInfo: { mfaLastMethodUsed: 'email' } }), {
          status: 200
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ST-123' }), {
          status: 200
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'access', refresh_token: 'refresh' }), { status: 200 }));
    const client = createGarminAuthClient({
      tokenStore: store,
      fetch: fetchMock,
      credentialsProvider: async () => ({ email: 'person@example.com', password: 'secret' }),
      mfaProvider: async () => '123456'
    });

    await expect(client.getValidTokens()).resolves.toMatchObject({ accessToken: 'access', refreshToken: 'refresh' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
```

- [ ] **Step 4: Implement Garmin constants**

Create `src/garmin/constants.ts`:

```ts
export const GARMIN_DOMAIN = 'garmin.com';
export const SSO_BASE_URL = 'https://sso.garmin.com';
export const CONNECT_API_BASE_URL = 'https://connectapi.garmin.com';
export const IOS_SSO_CLIENT_ID = 'GCM_IOS_DARK';
export const IOS_SERVICE_URL = 'https://mobile.integration.garmin.com/gcm/ios';
export const IOS_LOGIN_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
export const DI_TOKEN_URL = 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
export const DI_GRANT_TYPE = 'https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket';
export const DI_CLIENT_IDS = [
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI',
  'GARMIN_CONNECT_MOBILE_IOS_DI'
] as const;
```

- [ ] **Step 5: Implement auth client**

Create `src/garmin/auth-client.ts` with these exported shapes:

```ts
import { AppError } from '../errors/app-error.js';
import type { StoredTokens } from '../token-store/token-store.js';
import { extractClientId, isAccessTokenExpiringSoon } from './auth-tokens.js';
import { createCookieFetch } from './cookie-fetch.js';
import { DI_CLIENT_IDS, DI_GRANT_TYPE, DI_TOKEN_URL, IOS_LOGIN_USER_AGENT, IOS_SERVICE_URL, IOS_SSO_CLIENT_ID, SSO_BASE_URL } from './constants.js';

type TokenStore = {
  read(): Promise<StoredTokens | undefined>;
  write(tokens: StoredTokens): Promise<void>;
  delete(): Promise<void>;
};

type Credentials = {
  email: string;
  password: string;
};

export type GarminAuthClientOptions = {
  tokenStore: TokenStore;
  fetch: typeof fetch;
  now?: () => Date;
  credentialsProvider?: () => Promise<Credentials | undefined>;
  mfaProvider?: () => Promise<string>;
};

export function createGarminAuthClient(options: GarminAuthClientOptions) {
  const now = options.now ?? (() => new Date());
  const ssoFetch = createCookieFetch(options.fetch);

  async function refreshTokens(tokens: StoredTokens): Promise<StoredTokens> {
    const clientId = extractClientId(tokens);
    if (!tokens.refreshToken || !clientId) {
      throw new AppError({
        code: 'AUTH_TOKEN_EXPIRED',
        message: 'Stored Garmin token cannot be refreshed.',
        retryable: true,
        hint: 'Provide GARMIN_EMAIL and GARMIN_PASSWORD or run interactively.'
      });
    }

    const response = await options.fetch(DI_TOKEN_URL, {
      method: 'POST',
      headers: nativeHeaders({
        Authorization: buildBasicAuth(clientId),
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cache-Control': 'no-cache'
      }),
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: tokens.refreshToken
      })
    });

    if (!response.ok) {
      throw new AppError({
        code: 'AUTH_TOKEN_EXPIRED',
        message: 'Garmin refresh token is expired or invalid.',
        retryable: true,
        hint: 'Provide GARMIN_EMAIL and GARMIN_PASSWORD or run interactively.'
      });
    }

    const json = (await response.json()) as { access_token: string; refresh_token?: string };
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? tokens.refreshToken,
      clientId
    };
  }

  return {
    async getValidTokens(): Promise<StoredTokens> {
      const stored = await options.tokenStore.read();
      if (stored && !isAccessTokenExpiringSoon(stored, now())) {
        return stored;
      }
      if (stored) {
        const refreshed = await refreshTokens(stored);
        await options.tokenStore.write(refreshed);
        return refreshed;
      }

      const credentials = await options.credentialsProvider?.();
      if (!credentials) {
        throw new AppError({
          code: 'AUTH_MISSING_CREDENTIALS',
          message: 'Missing Garmin credentials.',
          retryable: true,
          hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD.'
        });
      }

      const loggedIn = await loginWithMobileFlow(credentials);
      await options.tokenStore.write(loggedIn);
      return loggedIn;
    },

    async refreshAfterUnauthorized(tokens: StoredTokens): Promise<StoredTokens> {
      try {
        const refreshed = await refreshTokens(tokens);
        await options.tokenStore.write(refreshed);
        return refreshed;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'AUTH_TOKEN_EXPIRED') {
          throw error;
        }

        const credentials = await options.credentialsProvider?.();
        if (!credentials) {
          throw new AppError({
            code: 'AUTH_TOKEN_EXPIRED',
            message: 'Garmin token expired and credentials are unavailable.',
            retryable: true,
            hint: 'Provide GARMIN_EMAIL and GARMIN_PASSWORD or run interactively.'
          });
        }

        const loggedIn = await loginWithMobileFlow(credentials);
        await options.tokenStore.write(loggedIn);
        return loggedIn;
      }
    },

    async logout(): Promise<void> {
      await options.tokenStore.delete();
    }
  };

  async function loginWithMobileFlow(credentials: Credentials): Promise<StoredTokens> {
    const loginParams = {
      clientId: IOS_SSO_CLIENT_ID,
      locale: 'en-US',
      service: IOS_SERVICE_URL
    };
    const loginHeaders = {
      'User-Agent': IOS_LOGIN_USER_AGENT,
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
      Origin: SSO_BASE_URL
    };
    const loginResponse = await ssoFetch(`${SSO_BASE_URL}/mobile/api/login?${new URLSearchParams(loginParams)}`, {
      method: 'POST',
      headers: loginHeaders,
      body: JSON.stringify({
        username: credentials.email,
        password: credentials.password,
        rememberMe: true,
        captchaToken: ''
      })
    });

    const loginJson = await parseLoginJson(loginResponse);

    if (loginJson.responseStatus?.type === 'MFA_REQUIRED') {
      const mfaCode = await options.mfaProvider?.();
      if (!mfaCode) {
        throw new AppError({ code: 'AUTH_MFA_REQUIRED', message: 'Garmin requires an MFA code.', retryable: true });
      }
      const ticket = await completeMobileMfa({
        mfaCode,
        mfaMethod: loginJson.customerMfaInfo?.mfaLastMethodUsed ?? 'email',
        loginParams,
        loginHeaders
      });
      return exchangeServiceTicket(ticket);
    }
    if (loginJson.responseStatus?.type === 'SUCCESSFUL' && loginJson.serviceTicketId) {
      return exchangeServiceTicket(loginJson.serviceTicketId);
    }
    if (loginJson.responseStatus?.type === 'INVALID_USERNAME_PASSWORD') {
      throw new AppError({ code: 'AUTH_FAILED', message: 'Invalid Garmin username or password.', retryable: false });
    }

    throw new AppError({ code: 'AUTH_FAILED', message: 'Garmin login did not return a service ticket.', retryable: true });
  }

  async function completeMobileMfa(input: {
    mfaCode: string;
    mfaMethod: string;
    loginParams: Record<string, string>;
    loginHeaders: Record<string, string>;
  }): Promise<string> {
    const response = await ssoFetch(`${SSO_BASE_URL}/mobile/api/mfa/verifyCode?${new URLSearchParams(input.loginParams)}`, {
      method: 'POST',
      headers: input.loginHeaders,
      body: JSON.stringify({
        mfaMethod: input.mfaMethod,
        mfaVerificationCode: input.mfaCode,
        rememberMyBrowser: true,
        reconsentList: [],
        mfaSetup: false
      })
    });

    const json = await parseLoginJson(response);
    if (json.responseStatus?.type === 'SUCCESSFUL' && json.serviceTicketId) {
      return json.serviceTicketId;
    }

    throw new AppError({ code: 'AUTH_FAILED', message: 'Garmin MFA verification failed.', retryable: true });
  }

  async function exchangeServiceTicket(ticket: string): Promise<StoredTokens> {
    for (const clientId of DI_CLIENT_IDS) {
      const response = await options.fetch(DI_TOKEN_URL, {
        method: 'POST',
        headers: nativeHeaders({
          Authorization: buildBasicAuth(clientId),
          Accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cache-Control': 'no-cache'
        }),
        body: new URLSearchParams({
          client_id: clientId,
          service_ticket: ticket,
          grant_type: DI_GRANT_TYPE,
          service_url: IOS_SERVICE_URL
        })
      });

      if (!response.ok) {
        continue;
      }

      const json = (await response.json()) as { access_token: string; refresh_token?: string };
      return {
        accessToken: json.access_token,
        refreshToken: json.refresh_token,
        clientId
      };
    }

    throw new AppError({ code: 'AUTH_FAILED', message: 'Garmin DI token exchange failed.', retryable: true });
  }
}

function nativeHeaders(extra: Record<string, string>): Record<string, string> {
  return {
    'User-Agent': 'GCM-Android-5.23',
    'X-Garmin-User-Agent': 'com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0',
    'X-Garmin-Client-Platform': 'Android',
    'X-Lang': 'en',
    ...extra
  };
}

function buildBasicAuth(clientId: string): string {
  return `Basic ${Buffer.from(`${clientId}:`).toString('base64')}`;
}

async function parseLoginJson(response: Response): Promise<{
  responseStatus?: { type?: string };
  serviceTicketId?: string;
  customerMfaInfo?: { mfaLastMethodUsed?: string };
}> {
  if (response.status === 429) {
    throw new AppError({ code: 'GARMIN_RATE_LIMITED', message: 'Garmin login is rate limited.', retryable: true });
  }
  if (!response.ok) {
    throw new AppError({ code: 'AUTH_FAILED', message: `Garmin login returned HTTP ${response.status}.`, retryable: true });
  }
  return response.json() as Promise<{
    responseStatus?: { type?: string };
    serviceTicketId?: string;
    customerMfaInfo?: { mfaLastMethodUsed?: string };
  }>;
}
```

- [ ] **Step 6: Verify and commit**

Run:

```bash
yarn vitest run test/garmin/cookie-fetch.test.ts test/garmin/auth-client.test.ts
yarn verify
git add src/garmin/cookie-fetch.ts src/garmin/auth-client.ts src/garmin/constants.ts test/garmin/cookie-fetch.test.ts test/garmin/auth-client.test.ts
git commit -m "feat: add Garmin auth client"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 6: Add Authenticated Garmin HTTP Wrapper

**Files:**
- Create: `src/garmin/http.ts`
- Test: `test/garmin/http.test.ts`

- [ ] **Step 1: Write HTTP wrapper tests**

Create `test/garmin/http.test.ts` covering:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createGarminHttpClient } from '../../src/garmin/http.js';

describe('Garmin HTTP client', () => {
  it('adds Bearer auth and parses JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: async () => ({ accessToken: 'access' }),
        refreshAfterUnauthorized: async () => ({ accessToken: 'new-access' })
      }
    });

    await expect(client.get('/path', { q: '1' })).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://connectapi.garmin.com/path?q=1',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer access' })
      })
    );
  });

  it('refreshes once after 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ recovered: true }), { status: 200 }));
    const client = createGarminHttpClient({
      fetch: fetchMock,
      auth: {
        getValidTokens: async () => ({ accessToken: 'old' }),
        refreshAfterUnauthorized: async () => ({ accessToken: 'new' })
      }
    });

    await expect(client.get('/path')).resolves.toEqual({ recovered: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Implement HTTP wrapper**

Create `src/garmin/http.ts`:

```ts
import { AppError } from '../errors/app-error.js';
import type { StoredTokens } from '../token-store/token-store.js';
import { CONNECT_API_BASE_URL } from './constants.js';

type AuthClient = {
  getValidTokens(): Promise<StoredTokens>;
  refreshAfterUnauthorized(tokens: StoredTokens): Promise<StoredTokens>;
};

export function createGarminHttpClient(input: { fetch: typeof fetch; auth: AuthClient }) {
  async function request(path: string, query?: Record<string, string>): Promise<unknown> {
    const tokens = await input.auth.getValidTokens();
    const first = await send(path, tokens.accessToken, query);
    if (first.status === 401) {
      const refreshed = await input.auth.refreshAfterUnauthorized(tokens);
      const second = await send(path, refreshed.accessToken, query);
      return parseResponse(second);
    }

    return parseResponse(first);
  }

  async function send(path: string, accessToken: string, query?: Record<string, string>): Promise<Response> {
    const url = new URL(path.replace(/^\/+/, ''), `${CONNECT_API_BASE_URL}/`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }

    return input.fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json'
      }
    });
  }

  return { get: request };
}

async function parseResponse(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return {};
  }
  if (response.status === 429) {
    throw new AppError({ code: 'GARMIN_RATE_LIMITED', message: 'Garmin API rate limit reached.', retryable: true });
  }
  if (response.status >= 500) {
    throw new AppError({ code: 'GARMIN_UNAVAILABLE', message: 'Garmin API is unavailable.', retryable: true });
  }
  if (!response.ok) {
    throw new AppError({ code: 'NETWORK_ERROR', message: `Garmin API returned HTTP ${response.status}.`, retryable: true });
  }

  return response.json();
}
```

- [ ] **Step 3: Verify and commit**

Run:

```bash
yarn vitest run test/garmin/http.test.ts
yarn verify
git add src/garmin/http.ts test/garmin/http.test.ts
git commit -m "feat: add authenticated Garmin HTTP client"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 7: Add Garmin API Client Methods

**Files:**
- Create: `src/garmin/client.ts`
- Test: `test/garmin/client.test.ts`

- [ ] **Step 1: Write client path tests**

Create `test/garmin/client.test.ts` with assertions that each method calls the expected endpoint:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createGarminClient } from '../../src/garmin/client.js';

describe('Garmin client endpoints', () => {
  it('resolves displayName from social profile when omitted', async () => {
    const get = vi.fn().mockResolvedValueOnce({ displayName: 'maosen' }).mockResolvedValueOnce({});
    const client = createGarminClient({ http: { get } });

    await client.getDailySummary('2026-06-06');

    expect(get).toHaveBeenCalledWith('/userprofile-service/socialProfile');
    expect(get).toHaveBeenCalledWith('/usersummary-service/usersummary/daily/maosen', { calendarDate: '2026-06-06' });
  });

  it('fetches daily context endpoint family', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: 'maosen' });

    await client.getDailySummary('2026-06-06');
    await client.getSleep('2026-06-06');
    await client.getHrv('2026-06-06');

    expect(get).toHaveBeenCalledWith('/usersummary-service/usersummary/daily/maosen', { calendarDate: '2026-06-06' });
    expect(get).toHaveBeenCalledWith('/wellness-service/wellness/dailySleepData/maosen', {
      date: '2026-06-06',
      nonSleepBufferMinutes: '60'
    });
    expect(get).toHaveBeenCalledWith('/hrv-service/hrv/2026-06-06');
  });

  it('fetches activity endpoints', async () => {
    const get = vi.fn().mockResolvedValue({});
    const client = createGarminClient({ http: { get }, displayName: 'maosen' });

    await client.listActivities({ start: 0, limit: 20 });
    await client.getActivity('123');
    await client.getActivitySplits('123');

    expect(get).toHaveBeenCalledWith('/activitylist-service/activities/search/activities', { start: '0', limit: '20' });
    expect(get).toHaveBeenCalledWith('/activity-service/activity/123');
    expect(get).toHaveBeenCalledWith('/activity-service/activity/123/splits');
  });
});
```

- [ ] **Step 2: Implement client methods**

Create `src/garmin/client.ts`:

```ts
import { AppError } from '../errors/app-error.js';

type HttpClient = {
  get(path: string, query?: Record<string, string>): Promise<unknown>;
};

export function createGarminClient(input: { http: HttpClient; displayName?: string }) {
  let cachedDisplayName = input.displayName;

  return {
    async getDisplayName() {
      return requireDisplayName();
    },
    async getDailySummary(date: string) {
      const encodedDisplayName = encodeURIComponent(await requireDisplayName());
      return input.http.get(`/usersummary-service/usersummary/daily/${encodedDisplayName}`, { calendarDate: date });
    },
    async getDailySummaryChart(date: string) {
      const encodedDisplayName = encodeURIComponent(await requireDisplayName());
      return input.http.get(`/wellness-service/wellness/dailySummaryChart/${encodedDisplayName}`, { date });
    },
    async getSleep(date: string) {
      const encodedDisplayName = encodeURIComponent(await requireDisplayName());
      return input.http.get(`/wellness-service/wellness/dailySleepData/${encodedDisplayName}`, {
        date,
        nonSleepBufferMinutes: '60'
      });
    },
    getStress(date: string) {
      return input.http.get(`/wellness-service/wellness/dailyStress/${date}`);
    },
    getBodyBattery(startDate: string, endDate = startDate) {
      return input.http.get('/wellness-service/wellness/bodyBattery/reports/daily', { startDate, endDate });
    },
    async getRestingHeartRate(date: string) {
      const encodedDisplayName = encodeURIComponent(await requireDisplayName());
      return input.http.get(`/userstats-service/wellness/daily/${encodedDisplayName}`, {
        fromDate: date,
        untilDate: date,
        metricId: '60'
      });
    },
    getHrv(date: string) {
      return input.http.get(`/hrv-service/hrv/${date}`);
    },
    listActivities(inputArgs: { start: number; limit: number; startDate?: string; endDate?: string }) {
      return input.http.get('/activitylist-service/activities/search/activities', stringifyQuery(inputArgs));
    },
    getActivity(activityId: string) {
      return input.http.get(`/activity-service/activity/${encodeURIComponent(activityId)}`);
    },
    getActivitySplits(activityId: string) {
      return input.http.get(`/activity-service/activity/${encodeURIComponent(activityId)}/splits`);
    }
  };

  async function requireDisplayName(): Promise<string> {
    if (cachedDisplayName) {
      return cachedDisplayName;
    }

    const profile = await input.http.get('/userprofile-service/socialProfile');
    if (!profile || typeof profile !== 'object' || typeof (profile as { displayName?: unknown }).displayName !== 'string') {
      throw new AppError({ code: 'DATA_UNAVAILABLE', message: 'Garmin profile did not include displayName.', retryable: true });
    }
    cachedDisplayName = (profile as { displayName: string }).displayName;
    return cachedDisplayName;
  }
}

function stringifyQuery(input: Record<string, string | number | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input)
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([key, value]) => [key, String(value)])
  );
}
```

- [ ] **Step 3: Verify and commit**

Run:

```bash
yarn vitest run test/garmin/client.test.ts
yarn verify
git add src/garmin/client.ts test/garmin/client.test.ts
git commit -m "feat: add Garmin API client endpoints"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 8: Add Normalized Agent-Facing Schemas

**Files:**
- Create: `src/use-cases/types.ts`
- Create: `src/use-cases/normalize.ts`
- Create: `test/fixtures/activity.json`
- Create: `test/fixtures/daily-summary.json`
- Test: `test/use-cases/normalize.test.ts`

- [ ] **Step 1: Write normalizer tests**

Create fixtures with small Garmin-like payloads:

```json
{
  "totalSteps": 7321,
  "totalDistanceMeters": 6420,
  "activeKilocalories": 540,
  "wellnessKilocalories": 1880
}
```

```json
{
  "activityId": 123,
  "activityName": "Morning Run",
  "activityType": { "typeKey": "running" },
  "startTimeLocal": "2026-06-06 07:30:00",
  "duration": 1800,
  "distance": 5000,
  "calories": 360,
  "averageHR": 145,
  "aerobicTrainingEffect": 3.1
}
```

Create `test/use-cases/normalize.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { normalizeActivity, normalizeDailySummary } from '../../src/use-cases/normalize.js';

describe('normalizers', () => {
  it('normalizes daily summary without judgment labels', () => {
    expect(normalizeDailySummary({
      totalSteps: 7321,
      totalDistanceMeters: 6420,
      activeKilocalories: 540,
      wellnessKilocalories: 1880
    })).toEqual({
      steps: 7321,
      distanceMeters: 6420,
      activeCalories: 540,
      totalCalories: 2420
    });
  });

  it('normalizes activity summary fields', () => {
    expect(normalizeActivity({
      activityId: 123,
      activityName: 'Morning Run',
      activityType: { typeKey: 'running' },
      startTimeLocal: '2026-06-06 07:30:00',
      duration: 1800,
      distance: 5000,
      calories: 360,
      averageHR: 145,
      aerobicTrainingEffect: 3.1
    })).toEqual({
      id: '123',
      name: 'Morning Run',
      type: 'running',
      startTimeLocal: '2026-06-06 07:30:00',
      durationSeconds: 1800,
      distanceMeters: 5000,
      calories: 360,
      averageHeartRate: 145,
      aerobicTrainingEffect: 3.1
    });
  });
});
```

- [ ] **Step 2: Implement schema types and normalizers**

Create `src/use-cases/types.ts`:

```ts
export type DailySummary = {
  steps?: number;
  distanceMeters?: number;
  activeCalories?: number;
  totalCalories?: number;
};

export type ActivitySummary = {
  id: string;
  name?: string;
  type?: string;
  startTimeLocal?: string;
  durationSeconds?: number;
  distanceMeters?: number;
  calories?: number;
  averageHeartRate?: number;
  aerobicTrainingEffect?: number;
};
```

Create `src/use-cases/normalize.ts`:

```ts
import type { ActivitySummary, DailySummary } from './types.js';

type RawRecord = Record<string, unknown>;

export function normalizeDailySummary(raw: unknown): DailySummary {
  const record = asRecord(raw);
  const activeCalories = numberField(record, 'activeKilocalories');
  const wellnessCalories = numberField(record, 'wellnessKilocalories');

  return withoutUndefined({
    steps: numberField(record, 'totalSteps'),
    distanceMeters: numberField(record, 'totalDistanceMeters'),
    activeCalories,
    totalCalories:
      activeCalories === undefined || wellnessCalories === undefined ? undefined : activeCalories + wellnessCalories
  });
}

export function normalizeActivity(raw: unknown): ActivitySummary {
  const record = asRecord(raw);
  const activityType = asRecord(record.activityType);

  return withoutUndefined({
    id: String(record.activityId),
    name: stringField(record, 'activityName'),
    type: stringField(activityType, 'typeKey'),
    startTimeLocal: stringField(record, 'startTimeLocal'),
    durationSeconds: numberField(record, 'duration'),
    distanceMeters: numberField(record, 'distance'),
    calories: numberField(record, 'calories'),
    averageHeartRate: numberField(record, 'averageHR'),
    aerobicTrainingEffect: numberField(record, 'aerobicTrainingEffect')
  });
}

function asRecord(value: unknown): RawRecord {
  return value && typeof value === 'object' ? (value as RawRecord) : {};
}

function stringField(record: RawRecord, key: string): string | undefined {
  return typeof record[key] === 'string' ? record[key] : undefined;
}

function numberField(record: RawRecord, key: string): number | undefined {
  return typeof record[key] === 'number' ? record[key] : undefined;
}

function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}
```

- [ ] **Step 3: Verify and commit**

Run:

```bash
yarn vitest run test/use-cases/normalize.test.ts
yarn verify
git add src/use-cases/types.ts src/use-cases/normalize.ts test/fixtures test/use-cases/normalize.test.ts
git commit -m "feat: add Garmin data normalizers"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 9: Add Use Cases For Today, Week, Activities, Activity Detail

**Files:**
- Create: `src/use-cases/context.ts`
- Test: `test/use-cases/context.test.ts`

- [ ] **Step 1: Write use-case tests**

Create `test/use-cases/context.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createGarminUseCases } from '../../src/use-cases/context.js';

describe('Garmin use cases', () => {
  it('builds today context from available data', async () => {
    const client = {
      getDailySummary: vi.fn().mockResolvedValue({ totalSteps: 100 }),
      getSleep: vi.fn().mockResolvedValue({ dailySleepDTO: { sleepScore: 82 } }),
      getStress: vi.fn().mockResolvedValue({ avgStressLevel: 23 }),
      getBodyBattery: vi.fn().mockResolvedValue([{ charged: 44 }]),
      getRestingHeartRate: vi.fn().mockResolvedValue([{ value: 52 }]),
      getHrv: vi.fn().mockResolvedValue({ hrvSummary: { weeklyAvg: 55 } }),
      listActivities: vi.fn().mockResolvedValue([])
    };
    const useCases = createGarminUseCases({ client, now: () => new Date('2026-06-06T12:00:00.000Z') });

    await expect(useCases.getTodayContext()).resolves.toMatchObject({
      date: '2026-06-06',
      dailySummary: { steps: 100 },
      activities: []
    });
  });

  it('omits unavailable optional metrics without failing today', async () => {
    const client = {
      getDailySummary: vi.fn().mockResolvedValue({ totalSteps: 100 }),
      getSleep: vi.fn().mockRejectedValue(new Error('missing')),
      getStress: vi.fn().mockRejectedValue(new Error('missing')),
      getBodyBattery: vi.fn().mockRejectedValue(new Error('missing')),
      getRestingHeartRate: vi.fn().mockRejectedValue(new Error('missing')),
      getHrv: vi.fn().mockRejectedValue(new Error('missing')),
      listActivities: vi.fn().mockResolvedValue([])
    };
    const useCases = createGarminUseCases({ client, now: () => new Date('2026-06-06T12:00:00.000Z') });

    await expect(useCases.getTodayContext()).resolves.toMatchObject({
      date: '2026-06-06',
      dailySummary: { steps: 100 },
      activities: []
    });
  });
});
```

- [ ] **Step 2: Implement use cases**

Create `src/use-cases/context.ts` with `Promise.allSettled` for optional wellness data, strict failure for required activity-detail data, and no generated judgment fields:

```ts
import { normalizeActivity, normalizeDailySummary } from './normalize.js';

type GarminClient = {
  getDailySummary(date: string): Promise<unknown>;
  getSleep(date: string): Promise<unknown>;
  getStress(date: string): Promise<unknown>;
  getBodyBattery(startDate: string, endDate?: string): Promise<unknown>;
  getRestingHeartRate(date: string): Promise<unknown>;
  getHrv(date: string): Promise<unknown>;
  listActivities(input: { start: number; limit: number; startDate?: string; endDate?: string }): Promise<unknown>;
  getActivity(activityId: string): Promise<unknown>;
  getActivitySplits(activityId: string): Promise<unknown>;
};

export function createGarminUseCases(input: { client: GarminClient; now?: () => Date }) {
  const now = input.now ?? (() => new Date());

  return {
    async getTodayContext() {
      const date = formatDate(now());
      const [summary, sleep, stress, bodyBattery, restingHeartRate, hrv, activities] = await Promise.allSettled([
        input.client.getDailySummary(date),
        input.client.getSleep(date),
        input.client.getStress(date),
        input.client.getBodyBattery(date),
        input.client.getRestingHeartRate(date),
        input.client.getHrv(date),
        input.client.listActivities({ start: 0, limit: 20, startDate: date, endDate: date })
      ]);

      return withoutUndefined({
        date,
        dailySummary: summary.status === 'fulfilled' ? normalizeDailySummary(summary.value) : undefined,
        sleep: settledValue(sleep),
        stress: settledValue(stress),
        bodyBattery: settledValue(bodyBattery),
        restingHeartRate: settledValue(restingHeartRate),
        hrv: settledValue(hrv),
        activities: activities.status === 'fulfilled' && Array.isArray(activities.value) ? activities.value.map(normalizeActivity) : []
      });
    },

    async getWeekContext() {
      const endDate = formatDate(now());
      const startDate = formatDate(addDays(now(), -6));
      const activities = await input.client.listActivities({ start: 0, limit: 100, startDate, endDate });
      return {
        startDate,
        endDate,
        activities: Array.isArray(activities) ? activities.map(normalizeActivity) : []
      };
    },

    async listActivities() {
      const activities = await input.client.listActivities({ start: 0, limit: 20 });
      return { activities: Array.isArray(activities) ? activities.map(normalizeActivity) : [] };
    },

    async getActivityDetail(activityId: string) {
      const [activity, splits] = await Promise.all([
        input.client.getActivity(activityId),
        input.client.getActivitySplits(activityId)
      ]);
      return {
        activity: normalizeActivity(activity),
        splits
      };
    }
  };
}

function settledValue<T>(result: PromiseSettledResult<T>): T | undefined {
  return result.status === 'fulfilled' ? result.value : undefined;
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}
```

- [ ] **Step 3: Verify and commit**

Run:

```bash
yarn vitest run test/use-cases/context.test.ts
yarn verify
git add src/use-cases/context.ts test/use-cases/context.test.ts
git commit -m "feat: add Garmin agent use cases"
```

Expected: both test commands exit `0`; commit succeeds.

## Task 10: Wire CLI Commands And Runtime Dependencies

**Files:**
- Create: `src/cli/command.ts`
- Create: `src/runtime/default-deps.ts`
- Create: `src/runtime/prompts.ts`
- Modify: `src/index.ts`
- Test: `test/cli/command.test.ts`

- [ ] **Step 1: Write CLI command tests**

Create `test/cli/command.test.ts` with fake use cases and captured output:

```ts
import { describe, expect, it } from 'vitest';
import { createCommand } from '../../src/cli/command.js';

describe('CLI commands', () => {
  it('prints JSON for today', async () => {
    const stdout: string[] = [];
    const command = createCommand({
      useCases: {
        getTodayContext: async () => ({ date: '2026-06-06' }),
        getWeekContext: async () => ({}),
        listActivities: async () => ({ activities: [] }),
        getActivityDetail: async () => ({}),
        logout: async () => ({ removed: true })
      },
      stdout: (text) => stdout.push(text),
      stderr: () => undefined,
      now: () => new Date('2026-06-06T12:00:00.000Z')
    });

    await command.parseAsync(['node', 'garmin', 'today']);

    expect(JSON.parse(stdout[0] ?? '')).toEqual({
      ok: true,
      command: 'today',
      generatedAt: '2026-06-06T12:00:00.000Z',
      data: { date: '2026-06-06' }
    });
  });
});
```

- [ ] **Step 2: Implement command tree**

Create `src/cli/command.ts` using Commander. Each action catches errors, writes success JSON to stdout, writes error JSON to stderr, and sets `process.exitCode = 1` for failures.

```ts
import { Command } from 'commander';
import { errorEnvelope, successEnvelope, type CommandName } from './envelope.js';
import { toAppError } from '../errors/app-error.js';

type UseCases = {
  getTodayContext(): Promise<unknown>;
  getWeekContext(): Promise<unknown>;
  listActivities(): Promise<unknown>;
  getActivityDetail(activityId: string): Promise<unknown>;
  logout(): Promise<unknown>;
};

export function createCommand(input: {
  useCases: UseCases;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  now?: () => Date;
}) {
  const now = input.now ?? (() => new Date());
  const program = new Command();

  program.name('garmin').description('Read-only Garmin Connect CLI for AI agents');
  program.command('today').action(() => run('today', input.useCases.getTodayContext));
  program.command('week').action(() => run('week', input.useCases.getWeekContext));
  program.command('activities').action(() => run('activities', input.useCases.listActivities));
  program.command('activity <id>').action((id: string) => run('activity', () => input.useCases.getActivityDetail(id)));
  program.command('logout').action(() => run('logout', input.useCases.logout));

  async function run(command: CommandName, fn: () => Promise<unknown>) {
    try {
      input.stdout(`${JSON.stringify(successEnvelope(command, await fn(), now()))}\n`);
    } catch (error) {
      input.stderr(`${JSON.stringify(errorEnvelope(command, toAppError(error), now()))}\n`);
      process.exitCode = 1;
    }
  }

  return program;
}
```

- [ ] **Step 3: Implement runtime wiring**

Create `src/runtime/prompts.ts`:

```ts
import prompts from 'prompts';
import { AppError } from '../errors/app-error.js';

export async function readCredentials(env: NodeJS.ProcessEnv = process.env): Promise<{ email: string; password: string } | undefined> {
  if (env.GARMIN_EMAIL && env.GARMIN_PASSWORD) {
    return {
      email: env.GARMIN_EMAIL,
      password: env.GARMIN_PASSWORD
    };
  }

  if (!process.stdin.isTTY) {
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

  if (typeof response.email !== 'string' || typeof response.password !== 'string') {
    throw new AppError({
      code: 'AUTH_MISSING_CREDENTIALS',
      message: 'Missing Garmin credentials.',
      retryable: true,
      hint: 'Set GARMIN_EMAIL and GARMIN_PASSWORD.'
    });
  }

  return {
    email: response.email,
    password: response.password
  };
}

export async function readMfaCode(): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new AppError({
      code: 'AUTH_MFA_REQUIRED',
      message: 'Garmin requires an MFA code.',
      retryable: true,
      hint: 'Run interactively to enter the MFA code.'
    });
  }

  const response = await prompts({
    type: 'text',
    name: 'mfaCode',
    message: 'Garmin MFA code'
  });

  if (typeof response.mfaCode !== 'string' || response.mfaCode.length === 0) {
    throw new AppError({
      code: 'AUTH_MFA_REQUIRED',
      message: 'Garmin requires an MFA code.',
      retryable: true
    });
  }

  return response.mfaCode;
}
```

Create `src/runtime/default-deps.ts`:

```ts
import { homedir } from 'node:os';
import { createGarminAuthClient } from '../garmin/auth-client.js';
import { createGarminClient } from '../garmin/client.js';
import { createGarminHttpClient } from '../garmin/http.js';
import { createTokenStore, resolveTokenPath } from '../token-store/token-store.js';
import { createGarminUseCases } from '../use-cases/context.js';
import { readCredentials, readMfaCode } from './prompts.js';

export function createDefaultDeps(input: { env?: NodeJS.ProcessEnv; homeDir?: string; fetch?: typeof fetch } = {}) {
  const env = input.env ?? process.env;
  const tokenPath = resolveTokenPath({
    env,
    homeDir: input.homeDir ?? homedir()
  });
  const tokenStore = createTokenStore({ tokenPath });
  const auth = createGarminAuthClient({
    tokenStore,
    fetch: input.fetch ?? globalThis.fetch,
    credentialsProvider: () => readCredentials(env),
    mfaProvider: readMfaCode
  });
  const http = createGarminHttpClient({
    fetch: input.fetch ?? globalThis.fetch,
    auth
  });
  const garmin = createGarminClient({ http });
  const useCases = createGarminUseCases({ client: garmin });

  return {
    tokenPath,
    auth,
    useCases: {
      ...useCases,
      async logout() {
        await auth.logout();
        return {
          removed: true,
          tokenPath
        };
      }
    }
  };
}
```

- [ ] **Step 4: Replace entrypoint**

Modify `src/index.ts`:

```ts
#!/usr/bin/env node

import { createCommand } from './cli/command.js';
import { createDefaultDeps } from './runtime/default-deps.js';

const deps = createDefaultDeps();
await createCommand({
  useCases: deps.useCases,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text)
}).parseAsync(process.argv);
```

- [ ] **Step 5: Verify and commit**

Run:

```bash
yarn vitest run test/cli/command.test.ts
yarn verify
yarn build
git add src/cli/command.ts src/runtime/default-deps.ts src/runtime/prompts.ts src/index.ts test/cli/command.test.ts
git commit -m "feat: wire Garmin CLI commands"
```

Expected: all commands exit `0`; commit succeeds.

## Task 11: Add Opt-In Live Smoke Script

**Files:**
- Create: `scripts/live-smoke.ts`
- Modify: `package.json`

- [ ] **Step 1: Add script entry**

Modify `package.json` scripts:

```json
{
  "test:live": "GARMIN_CLI_LIVE=1 tsx scripts/live-smoke.ts"
}
```

- [ ] **Step 2: Create guarded smoke script**

Create `scripts/live-smoke.ts`:

```ts
import { createDefaultDeps } from '../src/runtime/default-deps.js';

if (process.env.GARMIN_CLI_LIVE !== '1') {
  throw new Error('Set GARMIN_CLI_LIVE=1 to run live Garmin smoke checks.');
}

const deps = createDefaultDeps();
const today = await deps.useCases.getTodayContext();
console.log(JSON.stringify({ ok: true, command: 'live-smoke', generatedAt: new Date().toISOString(), data: today }));
```

- [ ] **Step 3: Verify default suite remains offline**

Run:

```bash
yarn test
```

Expected: exits `0` without requiring Garmin credentials.

- [ ] **Step 4: Run live smoke only with explicit credentials**

Run only when Garmin credentials are available:

```bash
GARMIN_EMAIL="$GARMIN_EMAIL" GARMIN_PASSWORD="$GARMIN_PASSWORD" yarn test:live
```

Expected: prints one JSON envelope. If Garmin returns MFA, prints or throws the structured MFA behavior implemented by the CLI/runtime; do not add live smoke to `yarn verify`.

- [ ] **Step 5: Commit live smoke script**

Run:

```bash
git add package.json scripts/live-smoke.ts
git commit -m "test: add opt-in Garmin live smoke script"
```

## Task 12: Update README And Final Verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update README**

Replace `README.md` with sections for:

```md
# garmin-cli

Read-only TypeScript CLI for AI agents to fetch fresh Garmin Connect data.

## Commands

- `garmin today`
- `garmin week`
- `garmin activities`
- `garmin activity <id>`
- `garmin logout`

## Auth

Set `GARMIN_EMAIL` and `GARMIN_PASSWORD` for non-interactive runs. Tokens are stored at `${XDG_CONFIG_HOME:-~/.config}/garmin-cli/tokens.json` unless `GARMIN_CLI_TOKEN_FILE` is set.

## Privacy

The CLI stores auth/session tokens only. It does not cache Garmin health, activity, sleep, HRV, stress, GPS, or training payloads.

## Development

Run `yarn verify` before committing implementation changes.
```

- [ ] **Step 2: Run full verification**

Run:

```bash
yarn verify
yarn build
node dist/index.js --help
```

Expected: `yarn verify` exits `0`, `yarn build` exits `0`, and help text includes `today`, `week`, `activities`, `activity`, and `logout`.

- [ ] **Step 3: Commit docs and verification polish**

Run:

```bash
git add README.md
git commit -m "docs: document Garmin CLI usage"
```

Expected: commit succeeds.

- [ ] **Step 4: Report final state**

Run:

```bash
git status --short --branch
git log --oneline --decorate -8
```

Expected: working tree is clean. Report which verification commands ran and whether live smoke was skipped or run.

## Self-Review Notes

- Spec coverage: commands, JSON envelopes, token path, permissions, refresh behavior, mocked default tests, live opt-in checks, and no CLI-generated reasoning labels are covered by tasks.
- Scope boundary: portal/widget login fallback, payload caching, raw endpoint debugging, FIT/GPX/TCX export, human output, and MCP mode are outside this v0 implementation plan.
- Type consistency: token storage uses `StoredTokens`; CLI envelopes use `CommandName`; Garmin client endpoints return `unknown` until use-case normalizers shape the output.
