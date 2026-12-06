/**
 * Works out which AI agent (if any) is running the CLI, so the User-Agent can
 * say so. The result is only for PGYER's usage statistics: it never affects
 * authentication or the output format.
 */

/** Set to 1 or true to leave "(agent: <name>)" out of the User-Agent. */
export const NO_AGENT_TAG_ENV = 'PGYER_NO_AGENT_TAG';

/**
 * Variables that agents set for the commands they run. AI_AGENT (checked
 * first) is the shared convention; these are per-agent markers. Only
 * CLAUDECODE was confirmed by hand; the others come from third-party
 * detection libraries, which is fine for statistics.
 */
const AGENT_MARKERS: ReadonlyArray<readonly [variable: string, name: string]> = [
  ['CLAUDECODE', 'claude-code'],
  ['CURSOR_AGENT', 'cursor'],
  ['GEMINI_CLI', 'gemini-cli'],
  ['CODEX_SANDBOX', 'codex'],
];

const MAX_NAME_LENGTH = 40;

function isOn(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized !== '' && normalized !== '0' && normalized !== 'false';
}

export function agentTagDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env[NO_AGENT_TAG_ENV] ?? '').trim().toLowerCase();
  return value === '1' || value === 'true';
}

/**
 * Lower-cases a name and keeps only a-z, 0-9, "." and "-" (anything else
 * becomes "-"), at most 40 characters, so it is always safe in a header.
 */
export function cleanAgentName(name: unknown): string | undefined {
  if (typeof name !== 'string') return undefined;
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/^[.-]+|[.-]+$/g, '');
  return cleaned || undefined;
}

/** The agent running this process, from its environment variables. */
export function detectAgent(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (agentTagDisabled(env)) return undefined;
  // AI_AGENT holds the agent's own name, e.g. "claude-code_2-1-336_agent"
  // from Claude Code or just "codex": the part before the first "_" names it.
  const declared = cleanAgentName((env.AI_AGENT ?? '').trim().split('_')[0]);
  if (declared) return declared;
  for (const [variable, name] of AGENT_MARKERS) {
    if (isOn(env[variable])) return name;
  }
  return undefined;
}

/** Appends "(agent: <name>)" when there is an agent name. */
export function withAgentTag(userAgent: string, agent: string | undefined): string {
  return agent ? `${userAgent} (agent: ${agent})` : userAgent;
}
