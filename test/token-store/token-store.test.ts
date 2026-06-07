import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  stat,
  symlink,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createTokenStore,
  resolveTokenStoreConfig,
  resolveTokenPath
} from '../../src/token-store/token-store.js';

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

  it('marks GARMIN_CLI_TOKEN_FILE paths as custom paths without directory hardening', () => {
    const config = resolveTokenStoreConfig({
      env: {
        GARMIN_CLI_TOKEN_FILE: '/tmp/custom-garmin-token.json',
        XDG_CONFIG_HOME: '/tmp/xdg'
      },
      homeDir: '/home/example'
    });

    expect(config).toEqual({
      tokenPath: '/tmp/custom-garmin-token.json',
      hardenDirectory: false
    });
  });

  it('uses XDG config default', () => {
    const tokenPath = resolveTokenPath({
      env: { XDG_CONFIG_HOME: '/tmp/xdg' },
      homeDir: '/home/example'
    });

    expect(tokenPath).toBe('/tmp/xdg/garmin-cli/tokens.json');
  });

  it('marks XDG config paths as app-owned paths with directory hardening', () => {
    const config = resolveTokenStoreConfig({
      env: { XDG_CONFIG_HOME: '/tmp/xdg' },
      homeDir: '/home/example'
    });

    expect(config).toEqual({
      tokenPath: '/tmp/xdg/garmin-cli/tokens.json',
      hardenDirectory: true
    });
  });

  it('uses home .config default when XDG_CONFIG_HOME is absent', () => {
    const tokenPath = resolveTokenPath({ env: {}, homeDir: '/home/example' });

    expect(tokenPath).toBe('/home/example/.config/garmin-cli/tokens.json');
  });

  it('marks home config paths as app-owned paths with directory hardening', () => {
    const config = resolveTokenStoreConfig({ env: {}, homeDir: '/home/example' });

    expect(config).toEqual({
      tokenPath: '/home/example/.config/garmin-cli/tokens.json',
      hardenDirectory: true
    });
  });

  it('ignores empty env var overrides', () => {
    expect(
      resolveTokenPath({
        env: {
          GARMIN_CLI_TOKEN_FILE: '',
          XDG_CONFIG_HOME: '/tmp/xdg'
        },
        homeDir: '/home/example'
      })
    ).toBe('/tmp/xdg/garmin-cli/tokens.json');

    expect(
      resolveTokenPath({
        env: {
          GARMIN_CLI_TOKEN_FILE: '',
          XDG_CONFIG_HOME: ''
        },
        homeDir: '/home/example'
      })
    ).toBe('/home/example/.config/garmin-cli/tokens.json');
  });

  it('rejects empty fallback homeDir', () => {
    expect(() =>
      resolveTokenPath({
        env: {
          GARMIN_CLI_TOKEN_FILE: '',
          XDG_CONFIG_HOME: ''
        },
        homeDir: ''
      })
    ).toThrow(/homeDir is required/);
  });

  it('writes token file and directory with owner-only permissions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    await chmod(dir, 0o755);
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile, hardenDirectory: true });

    await store.write({
      accessToken: 'access',
      refreshToken: 'refresh',
      clientId: 'client'
    });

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

  it('keeps custom override parent permissions while securing the token file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    await chmod(dir, 0o755);
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile, hardenDirectory: false });

    await store.write({ accessToken: 'access' });

    const dirStat = await stat(dir);
    const fileStat = await stat(tokenFile);
    expect(dirStat.mode & 0o777).toBe(0o755);
    expect(fileStat.mode & 0o777).toBe(0o600);
  });

  it('replaces an existing loose token file with owner-only permissions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile });
    await writeFile(tokenFile, '{"accessToken":"old"}\n', 'utf8');
    await chmod(tokenFile, 0o644);

    await store.write({ accessToken: 'new' });

    const fileStat = await stat(tokenFile);
    expect(fileStat.mode & 0o777).toBe(0o600);
    await expect(store.read()).resolves.toEqual({ accessToken: 'new' });
  });

  it('replaces a symlink token path without writing through to the target', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    const tokenFile = join(dir, 'tokens.json');
    const symlinkTarget = join(dir, 'target.json');
    const store = createTokenStore({ tokenPath: tokenFile });
    await writeFile(symlinkTarget, '{"accessToken":"target"}\n', 'utf8');
    await symlink(symlinkTarget, tokenFile);

    await store.write({ accessToken: 'new' });

    await expect(readFile(symlinkTarget, 'utf8')).resolves.toBe(
      '{"accessToken":"target"}\n'
    );
    const tokenStat = await lstat(tokenFile);
    expect(tokenStat.isSymbolicLink()).toBe(false);
    expect(tokenStat.mode & 0o777).toBe(0o600);
    await expect(store.read()).resolves.toEqual({ accessToken: 'new' });
  });

  it('rejects token paths inside symlinked parent directories', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    const realDir = join(dir, 'real');
    const linkDir = join(dir, 'link');
    await mkdir(realDir);
    await symlink(realDir, linkDir);
    const store = createTokenStore({ tokenPath: join(linkDir, 'tokens.json') });

    await expect(store.write({ accessToken: 'new' })).rejects.toThrow(
      /Token directory/
    );
  });

  it('rejects invalid token file shape', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garmin-cli-test-'));
    const tokenFile = join(dir, 'tokens.json');
    const store = createTokenStore({ tokenPath: tokenFile });
    await writeFile(tokenFile, '{"accessToken":123}\n', 'utf8');

    await expect(store.read()).rejects.toThrow(/Invalid token file/);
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
