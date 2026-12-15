# 标题栏额度

在 Windows 桌面版 DSH 的窗口标题栏右侧显示三个已接入供应商的余额或额度：

- **DeepSeek**：账号钱包余额，格式如 `¥16.29`
- **Apikey.fan**：钱包余额，格式如 `$43.12`
- **Kimi**：Kimi Code 的 5 小时窗口与月度窗口**剩余**百分比，格式如 `5h-38% / Month-76%`

名称加粗，名字后使用全角冒号。各供应商之间用竖线分隔。悬停任意一项可查看数据来源、更新时间，以及 Kimi 各窗口的重置时间。

## 使用

- 安装并启用插件后，标题栏会自动出现（若未出现，重新打开一次窗口即可）；之后每 60 秒自动刷新一次，不需要手动点击。
- 鼠标悬停在数值上可查看错误原因与登录提示；自动刷新失败时会保留上次结果，并在末尾显示一个警告标记，下一轮会自动重试。
- 若某个供应商未配置或授权失效，标题栏会直接显示 `未配置`、`需重新登录` 或 `检查密钥`，不会用其他账号的数字代替。
- 当 Kimi 登录过期时，请在 **设置 → dsh-model** 重新登录 Kimi。DeepSeek 账号过期时，请在 DSH 的账号设置中重新登录。

## 数据来源

插件在 Host 侧只读查询，凭据不会发送到浏览器。

| 显示项 | 查询 | 凭据来源（按优先级） |
|---|---|---|
| DeepSeek | `platform.deepseek.com` 账号钱包汇总 | DSH 的 `deepseek-account-platform/default` 登录记录；未登录时回退到 dsh-model 的 DeepSeek 官方来源，或 `DEEPSEEK_API_KEY` |
| Apikey.fan | `api.apikey.fan/v1/usage` | `APIKEY_FAN_API_KEY` / `APIKEY_FAN_KEY`（DSH 凭据或环境变量）；dsh-model 中指向 `apikey.fan` 的来源；`%APPDATA%\apikey-fun\.env` 里的 `IMAGE_GEN_API_KEY` |
| Kimi | `api.kimi.com/coding/v1/usages`（或 `api.kimi.ai`） | `KIMI_CODING_API_KEY` / `KIMI_CODE_API_KEY`（DSH 凭据或环境变量）；dsh-model 的 Kimi Code 登录文件 |

DeepSeek 优先展示 DSH 当前登录账号的钱包余额；账号与 dsh-model 的 API Key 属于不同 DeepSeek 账号时不会混用。Kimi 新套餐显示 5 小时与月度总额度，旧套餐只有 5 小时与周额度时会如实显示 `Week`。标题栏中的 Kimi 百分比表示剩余额度，悬停可查看各窗口的重置时间。

## 限制

- 只显示在 Windows 桌面版的标题栏；Web 页面、macOS 与 Linux 上不会出现。
- 标题栏空间有限，窗口较窄时字号和间距会自动收紧。
- 刷新间隔固定为 60 秒；Host 侧另有 20 秒短缓存，避免短时间内重复查询。
- Kimi 需要可用的 Kimi Code 登录或 API Key；普通 Moonshot 开放平台 Key 不能查询该订阅额度。

## 隐私

- 所有凭据解析和上游 HTTP 请求都在 Host 进程完成。
- 浏览器只收到归一化后的金额、百分比、重置时间和安全的错误代码，不会收到 API Key、Token 或原始上游报文。
- 所有请求均为只读，不会刷新、覆盖或回写任何登录凭据。
- 请求只发往上述官方域名；不跟随重定向，避免把凭据转发到其他站点。

## English

Shows DeepSeek and Apikey.fan balances plus Kimi's 5-hour and monthly remaining quotas in the Windows desktop title bar. The names are bold and each provider is separated by a vertical bar; hover for source and reset details. Values refresh automatically every 60 seconds. If a refresh fails, the last values remain visible with a warning marker and retry automatically.

The Host makes read-only requests using local DSH credentials and dsh-model state. Credentials never reach the browser. Kimi requires a Kimi Code sign-in or key; expired credentials display an inline sign-in prompt. The bar only appears in the Windows desktop app's title bar.
