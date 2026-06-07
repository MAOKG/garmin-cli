import { chmod, mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  it('uses home .config default when XDG_CONFIG_HOME is absent', () => {
    const tokenPath = resolveTokenPath({ env: {}, homeDir: '/home/example' });

    expect(tokenPath).toBe('/home/example/.config/garmin-cli/tokens.json');
  });

  it('writes token file and directory with owner-only permissions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    await chmod(dir, 0o755);
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile });

    await store.write({ accessToken: 'access', refreshToken: 'refresh', clientId: 'client' });

    const dirStat = await stat(dir);
    const fileStat = await stat(tokenFile);
    expect(dirStat.mode & 0o777).toBe(0o700);
    expect(fileStat.mode & 0o777).toBe(0o600);
    await expect(store.read()).resolves.toEqual({
      accessToken: 'access',
      refreshToken: 'refresh',
      clientId: 'client'
    });
  });

  it('returns undefined for missing token file and can delete idempotently', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile });

    await expect(store.read()).resolves.toBeUndefined();
    await expect(store.delete()).resolves.toBeUndefined();
    await expect(store.delete()).resolves.toBeUndefined();
  });
});
