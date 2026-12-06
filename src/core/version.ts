// Bundled by tsup so the version always matches the published package.
import { agentTagDisabled, cleanAgentName, detectAgent, withAgentTag } from './agent';

const { version } = require('../../package.json') as { version: string };

export const CLI_VERSION: string = version;

const CLI_PRODUCT = `pgyer-cli/${CLI_VERSION} Node/${process.version}`;

/**
 * User-Agent of requests made by CLI commands, with "(agent: <name>)" when an
 * AI agent runs the CLI (see core/agent.ts).
 */
export const CLI_USER_AGENT = withAgentTag(CLI_PRODUCT, detectAgent());

/**
 * User-Agent of requests made by `pgyer mcp`, without the agent part. PGYER
 * classifies uploads by the first product token, so the MCP server names
 * itself first.
 */
export const MCP_USER_AGENT = `pgyer-mcp-server/${CLI_VERSION} ${CLI_PRODUCT}`;

/**
 * User-Agent of `pgyer mcp` requests: the name the MCP client reported when
 * it connected, else the agent found in the environment.
 */
export function mcpUserAgent(clientName?: string, env: NodeJS.ProcessEnv = process.env): string {
  if (agentTagDisabled(env)) return MCP_USER_AGENT;
  return withAgentTag(MCP_USER_AGENT, cleanAgentName(clientName) ?? detectAgent(env));
}
