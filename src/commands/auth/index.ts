import { type CAC } from 'cac';
import { DEFAULT_LOGIN_TIMEOUT_SECONDS, handleAuthLogin, type LoginOptions } from './login';
import { handleAuthLogout } from './logout';
import { handleAuthStatus } from './status';
import { handleAuthToken } from './token';

export function registerAuthCommands(cli: CAC): void {
  const login = cli
    .command('auth:login', 'Log in through the PGYER website')
    .usage('auth login [options]')
    .option('--timeout <seconds>', 'Seconds to wait for the browser sign-in', {
      default: DEFAULT_LOGIN_TIMEOUT_SECONDS,
    })
    .option('--no-browser', 'Print the sign-in URL without opening a browser')
    .action(async (options: LoginOptions) => {
      await handleAuthLogin(options);
    });
  // cac gives --no-browser a default of true, which --help shows as
  // "(default: true)". Without the flag, handleAuthLogin opens the browser.
  const browser = login.options.find((option) => option.name === 'browser');
  if (browser) browser.config.default = undefined;

  cli
    .command('auth:logout', 'Clear locally saved credentials')
    .usage('auth logout')
    .action(() => {
      handleAuthLogout();
    });

  cli
    .command('auth:status', 'Show authentication status')
    .usage('auth status')
    .action(() => {
      handleAuthStatus();
    });

  cli
    .command('auth:token', 'Show the current API token in redacted form')
    .usage('auth token [options]')
    .option('--reveal', 'Reveal the complete API token')
    .action((options: { reveal?: boolean }) => {
      handleAuthToken(options.reveal ?? false);
    });
}
