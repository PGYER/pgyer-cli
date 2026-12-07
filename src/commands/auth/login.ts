import * as http from 'http';
import * as net from 'net';
import open from 'open';
import { saveConfig, loadFileConfig } from '../../core/config';
import { createLogger, isHuman } from '../../utils/logger';
import { createSpinner } from '../../utils/spinner';

const DEFAULT_PORT = 3456;
const MAX_PORT_ATTEMPTS = 10;
export const DEFAULT_LOGIN_TIMEOUT_SECONDS = 300;
const AUTH_PAGE = 'https://www.pgyer.com/account/api';

/** Auth data returned from server */
interface AuthData {
  ukey: string;
  name: string;
  apikey: string;
}

export interface LoginOptions {
  /** Seconds to wait for the browser sign-in */
  timeout?: number | string;
  /** false with --no-browser: print the URL without opening a browser */
  browser?: boolean;
}

/** The account signed in, but it has no API key to give to the CLI. */
class NoApiKeyError extends Error {}

/** The browser did not come back in time. */
class LoginTimeoutError extends Error {}

const PAGE_SIGNED_IN = page(
  '登录成功 · Signed in',
  '可以关闭这个窗口，回到终端或 AI Agent。',
  'You can close this window and return to your terminal or agent.',
);

const PAGE_NO_API_KEY = page(
  '账户还没有 API Key · No API key yet',
  `请先在 <a href="${AUTH_PAGE}">${AUTH_PAGE}</a> 生成 API Key，再重新运行 pgyer auth login。`,
  'Create an API key on that page first, then run pgyer auth login again.',
);

function page(title: string, zh: string, en: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>PGYER CLI</title></head>
<body style="font-family: system-ui, sans-serif; margin: 3em;"><h1>${title}</h1><p>${zh}</p><p>${en}</p>
<script>window.close();</script></body></html>`;
}

/**
 * Check if a port is available
 */
function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => {
        tester.once('close', () => resolve(true)).close();
      })
      .listen(port);
  });
}

/**
 * Find an available port starting from the default port
 */
async function findAvailablePort(startPort: number, maxAttempts: number = MAX_PORT_ATTEMPTS): Promise<number> {
  for (let port = startPort; port < startPort + maxAttempts; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found in range ${startPort}-${startPort + maxAttempts - 1}`);
}

/**
 * Decode the auth data from the PGYER website. The website sends standard
 * base64 with only the pair "+/" replaced by "-_", so a lone "+" stays in the
 * URL, and URLSearchParams reads it as a space. Base64 has no spaces, so a
 * space is always a "+". (A "+" appears when the account name has "~" or ">".)
 */
function decodeAuthData(auth: string): AuthData {
  const base64 = auth.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
  // Add padding if needed
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const decoded = Buffer.from(padded, 'base64').toString('utf-8');
  return JSON.parse(decoded) as AuthData;
}

/**
 * Start the local HTTP server that the PGYER website redirects to after the
 * sign-in. Requests without auth data (a favicon, someone opening the port by
 * hand) get a 404 and the server keeps waiting.
 */
function waitForCallback(port: number, timeoutMs: number): Promise<AuthData> {
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout | undefined;
    const finish = (settle: () => void) => {
      if (timer) clearTimeout(timer);
      // Responses carry "Connection: close"; idle keep-alive sockets would
      // otherwise keep the process running.
      server.close();
      server.closeIdleConnections();
      settle();
    };
    const respond = (res: http.ServerResponse, status: number, body: string) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      res.end(body);
    };

    const server = http.createServer((req, res) => {
      const auth = new URL(req.url ?? '/', `http://localhost:${port}`).searchParams.get('auth');
      if (!auth) {
        respond(res, 404, 'Not Found');
        return;
      }

      let data: AuthData;
      try {
        data = decodeAuthData(auth);
      } catch {
        respond(res, 400, 'Invalid auth data');
        finish(() => reject(new Error('Failed to decode auth data')));
        return;
      }

      if (!data.apikey) {
        respond(res, 200, PAGE_NO_API_KEY);
        finish(() => reject(new NoApiKeyError('This PGYER account has no API key yet')));
        return;
      }

      respond(res, 200, PAGE_SIGNED_IN);
      finish(() => resolve(data));
    });

    server.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    server.listen(port, () => {
      timer = setTimeout(() => {
        finish(() => reject(new LoginTimeoutError(
          `Timed out after ${describeDuration(timeoutMs / 1000)} waiting for the browser sign-in`,
        )));
      }, timeoutMs);
    });
  });
}

function parseTimeout(value: LoginOptions['timeout']): number {
  if (value === undefined) return DEFAULT_LOGIN_TIMEOUT_SECONDS;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error('Invalid --timeout: it must be a positive number of seconds');
  }
  return seconds;
}

function describeDuration(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;
    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  }
  return seconds === 1 ? '1 second' : `${seconds} seconds`;
}

function isCI(): boolean {
  const value = process.env.CI;
  return !!value && value !== 'false' && value !== '0';
}

/**
 * Handle auth login command. It reads nothing from the keyboard, so an AI
 * agent can run it: the sign-in URL goes to stderr and the command waits for
 * the person to sign in in the browser.
 */
export async function handleAuthLogin(options: LoginOptions = {}): Promise<void> {
  const logger = createLogger();
  // Status lines go to stderr, so stdout keeps only the result.
  const notice = (message: string) => (isHuman() ? console.error(message) : logger.info(message));

  if (isCI()) {
    logger.error('Browser login is not available in CI', 'Set PGYER_API_KEY from a CI secret instead');
    process.exit(1);
  }

  let seconds: number;
  try {
    seconds = parseTimeout(options.timeout);
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Invalid --timeout');
    process.exit(1);
  }

  const spinner = isHuman() && process.stderr.isTTY
    ? createSpinner('Waiting for the browser sign-in...')
    : null;

  try {
    const port = await findAvailablePort(DEFAULT_PORT);
    const authUrl = `${AUTH_PAGE}?cli_auth_port=${port}`;
    const callback = waitForCallback(port, seconds * 1000);

    notice(`Open this URL to sign in to PGYER: ${authUrl}`);
    notice(`Waiting up to ${describeDuration(seconds)} for you to sign in in the browser...`);

    if (options.browser !== false) {
      try {
        const child = await open(authUrl);
        // A missing opener (xdg-open on a server) is reported asynchronously.
        child.on('error', () => notice('Could not open a browser. Open the URL above in a browser on this computer.'));
      } catch {
        notice('Could not open a browser. Open the URL above in a browser on this computer.');
      }
    }

    spinner?.start();
    const { ukey, name, apikey } = await callback;

    saveConfig({
      ...loadFileConfig(),
      apiKey: apikey,
      ukey,
      name,
    });

    const message = `Login successful! Logged in as ${name} <${ukey}>`;
    if (spinner) {
      spinner.succeed(message);
    } else if (isHuman()) {
      logger.success(message);
    } else {
      logger.json({ success: true, user: name, ukey });
    }
  } catch (error) {
    spinner?.fail('Login failed');
    if (error instanceof NoApiKeyError) {
      logger.error(error.message, `Create one on ${AUTH_PAGE}, then run pgyer auth login again`);
    } else if (error instanceof LoginTimeoutError) {
      logger.error(error.message, 'Run pgyer auth login again. The browser must be on the same computer as the CLI');
    } else {
      logger.error(error instanceof Error ? error.message : 'Login failed');
    }
    process.exit(1);
  }
}
