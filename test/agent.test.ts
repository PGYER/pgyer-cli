import { describe, it } from 'node:test';
import assert from 'node:assert';
import { cleanAgentName, detectAgent, withAgentTag } from '../src/core/agent';
import { MCP_USER_AGENT, mcpUserAgent } from '../src/core/version';

describe('Agent detection', () => {
  it('reads the agent name from AI_AGENT', () => {
    assert.strictEqual(detectAgent({ AI_AGENT: 'claude-code_2-1-336_agent' }), 'claude-code');
    assert.strictEqual(detectAgent({ AI_AGENT: 'codex' }), 'codex');
    assert.strictEqual(detectAgent({ AI_AGENT: ' My Agent ' }), 'my-agent');
  });

  it('falls back to the per-agent markers', () => {
    assert.strictEqual(detectAgent({ CLAUDECODE: '1' }), 'claude-code');
    assert.strictEqual(detectAgent({ CURSOR_AGENT: '1' }), 'cursor');
    assert.strictEqual(detectAgent({ GEMINI_CLI: '1' }), 'gemini-cli');
    assert.strictEqual(detectAgent({ CODEX_SANDBOX: 'seatbelt' }), 'codex');
    assert.strictEqual(detectAgent({ AI_AGENT: '_', CLAUDECODE: '1' }), 'claude-code');
  });

  it('finds nothing without agent variables, or when turned off', () => {
    assert.strictEqual(detectAgent({}), undefined);
    assert.strictEqual(detectAgent({ CLAUDECODE: '0', CURSOR_AGENT: 'false', GEMINI_CLI: '' }), undefined);
    assert.strictEqual(detectAgent({ AI_AGENT: 'codex', PGYER_NO_AGENT_TAG: '1' }), undefined);
    assert.strictEqual(detectAgent({ CLAUDECODE: '1', PGYER_NO_AGENT_TAG: 'TRUE' }), undefined);
    assert.strictEqual(detectAgent({ CLAUDECODE: '1', PGYER_NO_AGENT_TAG: '0' }), 'claude-code');
  });

  it('keeps names safe for a header', () => {
    assert.strictEqual(cleanAgentName('Claude Code\r\nX-Injected: yes'), 'claude-code-x-injected-yes');
    assert.strictEqual(cleanAgentName('cursor-vscode'), 'cursor-vscode');
    assert.strictEqual(cleanAgentName('***'), undefined);
    assert.strictEqual(cleanAgentName(42), undefined);
    const long = cleanAgentName('a'.repeat(39) + '-bcdef');
    assert.strictEqual(long, 'a'.repeat(39));
    assert.ok((cleanAgentName('x'.repeat(100)) ?? '').length <= 40);
  });

  it('appends the tag only when there is a name', () => {
    assert.strictEqual(withAgentTag('pgyer-cli/1.0.0 Node/v24.0.0', 'codex'), 'pgyer-cli/1.0.0 Node/v24.0.0 (agent: codex)');
    assert.strictEqual(withAgentTag('pgyer-cli/1.0.0 Node/v24.0.0', undefined), 'pgyer-cli/1.0.0 Node/v24.0.0');
  });

  it('tags MCP requests with the client name first, then the environment', () => {
    assert.strictEqual(mcpUserAgent('Cursor VSCode', {}), `${MCP_USER_AGENT} (agent: cursor-vscode)`);
    assert.strictEqual(mcpUserAgent(undefined, { AI_AGENT: 'codex' }), `${MCP_USER_AGENT} (agent: codex)`);
    assert.strictEqual(mcpUserAgent(undefined, {}), MCP_USER_AGENT);
    assert.strictEqual(mcpUserAgent('claude-code', { PGYER_NO_AGENT_TAG: '1' }), MCP_USER_AGENT);
  });
});
