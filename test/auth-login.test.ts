import { describe, it } from 'node:test';
import assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';

/**
 * pgyer auth login without a terminal, as an AI agent runs it. Each test uses
 * its own HOME, so the real login on this machine is never touched, and
 * --no-browser, so no browser opens.
 */

interface LoginRun {
  /** Resolves with the callback port once the sign-in URL is printed. */
  port: Promise<number>;
  done: Promise<{ code: number; stdout: string; stderr: string }>;
  home: string;
}

function startLogin(args: string[], env: Record<string, string> = {}): LoginRun {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pgyer-login-'));
  const cliPath = path.resolve(__dirname, '../src/index.ts');
  const child = spawn(process.execPath, ['--import', 'tsx', cliPath, 'auth', 'login', '--no-browser', ...args], {
    env: { ...process.env, HOME: home, CI: '', PGYER_API_KEY: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  let onPort: (port: number) => void = () => {};
  const port = new Promise<number>((resolve) => {
    onPort = resolve;
  });
  child.stdout.on('data', (data: Buffer) => {
    stdout += data.toString();
  });
  child.stderr.on('data', (data: Buffer) => {
    stderr += data.toString();
    const match = stderr.match(/cli_auth_port=(\d+)/);
    if (match) onPort(Number(match[1]));
  });
  const done = new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    child.on('close', (code) => resolve({ code: code ?? 0, stdout, stderr }));
  });
  return { port, done, home };
}

/** Encode like the PGYER website: base64, with only the pair "+/" replaced. */
function encode(data: Record<string, string>): string {
  return Buffer.from(JSON.stringify(data)).toString('base64').split('+/').join('-_');
}

function savedConfig(home: string): Record<string, string> | null {
  const file = path.join(home, '.config', 'pgyer', 'config.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : null;
}

describe('auth login without a terminal', () => {
  it('prints the sign-in URL and saves the key the browser sends back', async () => {
    const run = startLogin(['--timeout', '30']);
    const port = await run.port;

    // A request without auth data is ignored, and the login keeps waiting.
    const stray = await fetch(`http://localhost:${port}/favicon.ico`);
    assert.strictEqual(stray.status, 404);

    const page = await fetch(`http://localhost:${port}/?auth=${encode({ ukey: 'u1', name: 'tester', apikey: 'key-123' })}`);
    assert.strictEqual(page.status, 200);
    assert.match(await page.text(), /Signed in/);

    const result = await run.done;
    assert.strictEqual(result.code, 0);
    assert.match(result.stderr, /Open this URL to sign in to PGYER: https:\/\/www\.pgyer\.com\/account\/api\?cli_auth_port=\d+/);
    assert.match(result.stderr, /Waiting up to 30 seconds/);
    assert.match(result.stdout, /Login successful! Logged in as tester <u1>/);
    assert.doesNotMatch(result.stdout + result.stderr, /key-123/);

    const config = savedConfig(run.home);
    assert.strictEqual(config?.apiKey, 'key-123');
    assert.strictEqual(config?.name, 'tester');
    const mode = fs.statSync(path.join(run.home, '.config', 'pgyer', 'config.json')).mode & 0o777;
    assert.strictEqual(mode, 0o600);
  });

  it('returns JSON on stdout with --json', async () => {
    const run = startLogin(['--timeout', '30', '--json']);
    const port = await run.port;
    await fetch(`http://localhost:${port}/?auth=${encode({ ukey: 'u2', name: 'json-user', apikey: 'key-456' })}`);

    const result = await run.done;
    assert.strictEqual(result.code, 0);
    assert.deepStrictEqual(JSON.parse(result.stdout), { success: true, user: 'json-user', ukey: 'u2' });
    assert.match(result.stderr, /"info"/);
  });

  it('decodes sign-in data that contains "+" (account names with "~" or ">")', async () => {
    const run = startLogin(['--timeout', '30', '--json']);
    const port = await run.port;
    const data = { ukey: 'u4', name: 'ab~', apikey: 'key-789' };
    assert.match(encode(data), /\+/);
    const page = await fetch(`http://localhost:${port}/?auth=${encode(data)}`);
    assert.strictEqual(page.status, 200);

    const result = await run.done;
    assert.strictEqual(result.code, 0);
    assert.strictEqual(JSON.parse(result.stdout).user, 'ab~');
    assert.strictEqual(savedConfig(run.home)?.apiKey, 'key-789');
  });

  it('saves nothing when the account has no API key', async () => {
    const run = startLogin(['--timeout', '30', '--json']);
    const port = await run.port;
    const page = await fetch(`http://localhost:${port}/?auth=${encode({ ukey: 'u3', name: 'new-user', apikey: '' })}`);
    assert.match(await page.text(), /No API key yet/);

    const result = await run.done;
    assert.strictEqual(result.code, 1);
    const error = JSON.parse(result.stderr.trim().split('\n').pop() ?? '{}').error;
    assert.match(error.message, /no API key yet/);
    assert.match(error.hint, /account\/api/);
    assert.strictEqual(savedConfig(run.home), null);
  });

  it('gives up after --timeout seconds', async () => {
    const run = startLogin(['--timeout', '1', '--json']);
    const result = await run.done;
    assert.strictEqual(result.code, 1);
    const error = JSON.parse(result.stderr.trim().split('\n').pop() ?? '{}').error;
    assert.strictEqual(error.code, 'TIMEOUT');
    assert.match(error.message, /Timed out after 1 second waiting/);
    assert.strictEqual(savedConfig(run.home), null);
  });

  it('refuses to wait in CI', async () => {
    const run = startLogin([], { CI: 'true' });
    const result = await run.done;
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /not available in CI/);
    assert.doesNotMatch(result.stderr, /cli_auth_port/);
  });

  it('rejects an invalid --timeout', async () => {
    const run = startLogin(['--timeout', 'soon']);
    const result = await run.done;
    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /Invalid --timeout/);
  });
});
