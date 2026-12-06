# 配置管理设计

## 配置来源与优先级

配置按以下优先级加载（高优先级覆盖低优先级）：

1. **CLI 参数** — 命令行直接指定，最高优先级
2. **环境变量** — 系统环境变量
3. **配置文件** — `~/.config/pgyer/config.json`

## 环境变量

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| `PGYER_API_KEY` | API Key 用于认证 | - |
| `PGYER_OUTPUT_FORMAT` | 输出格式 `json` / `text` | `json` |
| `PGYER_NO_AGENT_TAG` | 设为 `1` 或 `true` 时，User-Agent 不带 `(agent: <name>)` | - |

### Agent 识别

CLI 按下列顺序读取环境变量，判断是否由 AI Agent 调用，结果只写进 User-Agent 的 `(agent: <name>)`，用于统计，不参与鉴权，也不改变输出格式：

1. `PGYER_NO_AGENT_TAG` 为 `1`/`true` → 不识别。
2. `AI_AGENT`（Agent 用来报告自己名字的通用约定，例如 Claude Code 设为 `claude-code_<版本>_agent`）→ 取第一个 `_` 之前的部分。
3. `CLAUDECODE=1` → `claude-code`；`CURSOR_AGENT` → `cursor`；`GEMINI_CLI` → `gemini-cli`；`CODEX_SANDBOX` → `codex`（后三者来自第三方检测库，不是官方文档，只作统计参考）。

只判断上述变量是否存在以及 `AI_AGENT` 的值，不读取其他环境变量的值。名称清理规则同 [MCP 服务器](./mcp.md#user-agent)。

## 配置文件

**路径**: `~/.config/pgyer/config.json`

**结构**:

```json
{
  "apiKey": "xxx",
  "outputFormat": "json"
}
```

`apiUrl` 可选。不设置时按 [API 规范](./api.md) 依次尝试 `https://www.pgyer.com`、`https://www.xcxwo.com`、`https://www.pgyerapp.com`；设置后只使用该地址（例如私有部署或测试服务器），不做域名切换。

**行为**:

- 配置目录不存在时自动创建
- 敏感信息（如 apiKey）设置文件权限为 600

## 实现要点

```typescript
// core/config.ts
interface Config {
  apiKey?: string;
  apiUrl?: string;
  outputFormat?: 'json' | 'text';
  ukey?: string;
  name?: string;
}

// 配置加载顺序
function loadConfig(): Config {
  const fileConfig = loadFromFile(getConfigPath());
  const envConfig = loadFromEnv();
  const cliConfig = loadFromCli();

  return { ...fileConfig, ...envConfig, ...cliConfig };
}
```
