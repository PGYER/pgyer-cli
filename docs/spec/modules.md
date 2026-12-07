# 模块设计

## auth 模块

### `pgyer auth login`

网页授权登录，通过本地回调服务器获取 API Key。真人和 AI Agent 都可以运行：命令本身不读取键盘输入，用户只需在浏览器中登录。

**选项**:

- `--timeout <seconds>`：等待浏览器完成登录的最长时间，默认 300 秒
- `--no-browser`：不自动打开浏览器，只输出登录网址

**流程**:

1. 设置了 `CI` 环境变量时直接失败：CI 中没有人登录，避免流水线一直等待。提示改用 `PGYER_API_KEY`
2. 从 3456 开始探测可用端口，启动本地 HTTP 服务器
3. 向 stderr 输出登录网址 `https://www.pgyer.com/account/api?cli_auth_port=<port>` 和最长等待时间；未指定 `--no-browser` 时调用 `open` 打开浏览器，打开失败不影响等待
4. 用户在浏览器中登录后，网站重定向到 `http://localhost:<port>/?auth=<data>`，`auth` 参数是 JSON `{ "ukey": "xxx", "name": "xxx", "apikey": "xxx" }` 的 base64 编码。网站只把连续的 `+/` 替换成 `-_`，单独的 `+` 留在网址中，读取查询参数时会变成空格，所以解码前把空格还原成 `+`（账户名含 `~` 或 `>` 时会出现 `+`）
5. `apikey` 为空（账户还没有 API Key，例如新注册的账户、闲置后被回收或已停用默认 Key）时不保存配置；浏览器页面和 CLI 都提示先在 https://www.pgyer.com/account/api 生成 API Key，再重新登录
6. 保存到配置文件（权限 600），返回成功页面，关闭服务器
7. 超时仍未收到回调时关闭服务器，以 `TIMEOUT` 错误退出，退出码 1

**AI Agent 运行**:

- 命令会一直等到用户在浏览器中完成登录或超时。Agent 应在后台运行，或把工具调用的超时设得比 `--timeout` 更长
- Agent 把 stderr 中的登录网址告诉用户；浏览器必须与 CLI 在同一台电脑上，远程机器或容器中无法用这种方式登录
- 输出中不包含 API Key

**输出**:

```bash
# stderr（--json 时为 {"info":{"message":"..."}}）
Open this URL to sign in to PGYER: https://www.pgyer.com/account/api?cli_auth_port=3456
Waiting up to 5 minutes for you to sign in in the browser...

# 默认
✔ Login successful! Logged in as username <uKey>

# --json
{
  "success": true,
  "user": "username",
  "ukey": "<uKey>"
}
```

### `pgyer auth logout`

清除本地存储的 Token。

**输出**:

```bash
# 默认
{
  "success":true
}

# --human
✔ Logged out successfully
```

### `pgyer auth status`

检查当前登录状态。

**输出**:

```bash
# 已登录
{
  "loggedIn":true,
  "user":"username"
}

# 未登录
{
  "loggedIn":false
}

# --human
✔ Logged in as username <uKey>
✔ Logged in via API
```

### `pgyer auth token`

显示当前存储的 API Token。

**输出**:

```bash
# 默认
{
  "token":"xxx"
}

# --human
API Token: xxx
```

---

## apps 模块

### `pgyer apps list`

列出当前用户的所有应用。

**输出**:

```bash
# 默认
{"apps":[{"name":"MyApp","bundleId":"com.example.app","version":"1.0.0","appKey":"abc123","type":"iOS","size":"11.8 MB","createdAt":"2024-01-01 00:00:00"}]}

# --human
┌─────────┬────────────────────┬─────────┬──────────┬────────┬─────────┬─────────────────────┐
│ Name    │ Bundle ID          │ Version │ App Key  │ Type   │ Size    │ Created              │
├─────────┼────────────────────┼─────────┼──────────┼────────┼─────────┼─────────────────────┤
│ MyApp   │ com.example.app    │ 1.0.0   │ abc123   │ iOS    │ 11.8 MB │ 2024-01-01 00:00:00  │
└─────────┴────────────────────┴─────────┴──────────┴────────┴─────────┴─────────────────────┘
```

### `pgyer apps info <appKey>`

查看应用详情。

**输出**:

```bash
# 默认
{"name":"MyApp","bundleId":"com.example.app","appKey":"abc123","version":"1.0.0","buildVersion":"1","type":"Android","size":"10.0 MB","shortcut":"abc","installType":"Public","createdAt":"2024-01-01 00:00:00","updatedAt":"2024-01-01 00:00:00","expiredAt":"2025-01-01 00:00:00"}

# --human
App: MyApp (com.example.app)
  App Key:     abc123
  Version:     1.0.0 (Build 1)
  Platform:    Android
  Size:        10.0 MB
  Shortcut:    abc
  Install:     Public
  Created:     2024-01-01 00:00:00
  Updated:     2024-01-01 00:00:00
  Expires:     2025-01-01 00:00:00
```

### `pgyer apps delete <appKey>`

删除应用（需确认）。

**选项**:

- `--force` / `-f` - 跳过确认直接删除

**输出**:

```bash
# 默认
{"success":true}

# --human
✔ App deleted successfully
```

---

## upload 模块

### `pgyer upload <file> [options]`

通过 API 2.0 快速上传流程上传应用安装包。命令默认等待蒲公英完成解析并返回最终版本信息。

**参数**:

- `<file>` - IPA、APK 或 HAP 文件路径

**选项**:

- `--app-key <key>` - 兼容保留；新版接口不支持，使用时返回明确错误
- `--description <text>` - 应用介绍
- `--build-update-description <desc>` - 版本更新说明
- `--install-type <type>` - 安装方式：`public`、`password` 或 `invite`
- `--password <pwd>` - 安装密码（设置安装类型为密码安装）
- `--password-env [name]` - 从环境变量读取安装密码，默认 `PGYER_INSTALL_PASSWORD`
- `--invite-install` - 设置安装类型为邀请安装（不能与 --password 同时使用）
- `--pubstart <date>` - 安装有效期开始日期（格式：YYYY-MM-DD）
- `--pubend <date>` - 安装有效期结束日期（格式：YYYY-MM-DD）
- `--short <shortcut>` - 渠道短链接
- `--upload-region <auto|overseas|domestic>` - 上传区域
- `--timeout <seconds>` - 文件上传完成后等待处理的最长时间，默认 600 秒
- `--poll-interval <seconds>` - 解析轮询间隔，默认 3 秒
- `--no-wait` - 文件上传成功后立即返回上传 key
- `--no-qr` - 不在终端显示安装二维码

**安装类型判断逻辑**:

1. 若 `--invite-install` 和 `--password` 同时使用，报错
2. 若 `--install-type` 与 `--invite-install`/密码矛盾（如 `--install-type public --password x`），报错
3. 若 `--install-type` 存在，使用该值
4. 若 `--invite-install` 存在，则为邀请安装（type=3）
5. 若有密码，则为密码安装（type=2）
6. 其他情况不发送 `buildInstallType`，应用保持当前安装方式

**有效期校验规则**:

- `--pubstart` 和 `--pubend` 必须同时存在或同时不存在
- 若只存在其中一个，则报错
- `--pubend` 日期必须大于 `--pubstart`
- 满足条件时设置 `buildInstallDate=1`

**输出**:

```bash
# 默认（人类可读，真人与 Agent 共用）
✔ Upload and processing completed
App: Demo
Version: 1.0.0 (Build 1)
Build Key: <buildKey>
Install: https://www.pgyer.com/<buildKey>
URL: https://www.pgyer.com/<shortcut>
Note: installing needs this app's install password      # 安装方式为密码安装时
Note: only the app's own account and its developer members (signed in) can install it; tester members cannot    # 安装方式为邀请安装时
<终端二维码>                                              # 见下方规则

# --json（只新增 installUrl、qrCodeUrl、installType，原有字段不变）
{"success":true,"status":"published","buildKey":"xxx",...,"url":"https://www.pgyer.com/<shortcut>","installUrl":"https://www.pgyer.com/<buildKey>","qrCodeUrl":"https://www.pgyer.com/app/qrcodeHistory/<...>","installType":"password"}
```

- `Install` / `installUrl`：这一版的安装页 `https://www.pgyer.com/<buildKey>`，总是指向刚上传的包；`URL` / `url` 是应用下载页，显示应用的当前版本。
- `qrCodeUrl`（仅 `--json`）：`buildInfo` 返回的 `buildQRCodeURL`，是一张二维码图片（PNG），内容为这一版的安装页（带渠道时为该渠道），可以发给用户扫码安装。`buildInfo` 未返回时不输出。
- 安装方式：传了 `--install-type`、`--invite-install` 或密码时用传入的值；否则发布后查询一次（规则同 [MCP 服务器](./mcp.md#upload_app) 的 `installType`），查询失败不影响上传结果，只是不输出。
- 终端二维码（内容为 `Install` 链接）只在同时满足以下条件时显示：默认人类可读输出、stdout 是终端（TTY）、未识别到 AI Agent（见 [配置管理](./config.md#agent-识别)）、未使用 `--no-qr`、终端宽度放得下整个二维码（折行的二维码无法扫描）。Agent 读取命令输出时不是 TTY，因此不会收到二维码字符画。二维码使用零依赖的 `uqr` 生成 Unicode 半块字符。
- `pgyer uploads status` / `uploads wait` 的输出同样新增 `installUrl` 和 `qrCodeUrl`。

快速上传由 `getCOSToken`、向动态 COS endpoint 流式上传、`buildInfo` 轮询三步组成。存储上传返回任意 2xx 即成功；`buildInfo` 返回 1246/1247 表示继续解析。详细规则见 [API 2.0 能力扩展](./api2-expansion.md)。

---

## versions 模块

版本模块支持历史版本分页、设置/取消最新版、检测更新和删除版本。删除版本必须交互确认或显式使用 `--force`。

```bash
pgyer versions list <appKey> [--page <number>] [--all]
pgyer versions set-latest <buildKey>
pgyer versions unset-latest <buildKey>
pgyer versions check <appKey> [--current-version <version>] [--build-version <number>] [--channel <key>]
pgyer versions delete <buildKey> --force
```

## apps 扩展

```bash
pgyer apps list [--page <number>] [--all]
pgyer apps info <appKey> [--build <buildKey>]
pgyer apps resolve <shortcut>
pgyer apps update <appKey> [settings]
```

`apps update` 必须先读取当前配置后合并用户明确指定的字段，以避免 API 的全量更新语义覆盖未修改设置。

---

## mcp 模块

### `pgyer mcp`

在 stdio 上启动 MCP 服务器，供 AI 客户端调用。工具、认证、User-Agent 与 stdout 约束见 [MCP 服务器](./mcp.md)。该命令没有额外选项，也不读取 `--json`/`--human`。
