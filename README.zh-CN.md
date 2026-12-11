# Antigrative Dashboard CLI

[English](README.md) | 简体中文

> **原作者与来源声明 (Upstream / Attribution)**  
> - **上游仓库**：[ATtacK030130/antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard)（基于 `v0.9.25` 衍生）  
> - **原作者**：**ATtacK030130** 及 **AG Pulse 贡献者**  
> - **开源协议**：MIT License — 详见 [LICENSE](LICENSE)

专为 **Antigravity CLI (`agy`)** 打造的独立 **CLI 纯净版** 监控面板与本地用量统计工具（不包含桌面 App 与独立 IDE 模块）。

---

## 基于上游 `v0.9.25` 的核心增强

1. **纯净 CLI 精简分发**：仅保留 `cli/` 核心脚本、必要公共模块（`compat/platform.mjs`、`preferences.mjs`、`pricing.cjs`、`platform_paths.py`）、`docs/CLI.md` 与独立 CLI 生命周期入口 `manage.py`。
2. **对齐桌面端的本地日志分析引擎（`cli/analytics.mjs`、`cli/report.mjs`、`cli/usage.mjs`）**：
   - **额度消耗速率与满额估算**：按各额度窗口推算消耗展望（`宽裕` / `偏紧` / `提前用尽`）、预计耗尽剩余时间及整窗等值 Token / 美元参考（`满额 ≈`）。
   - **递归子代理汇总**：从 `transcript.jsonl` 递归追踪子代理/孙代理会话，聚合主会话与所有派生子任务的 Token、缓存与预估费用。
   - **上下文压缩次数与四色构成条**：统计 `🗜` 上下文压缩次数，并解析上下文各部分比例（`用户 / 回复 / 工具 / 系统`，零明文落盘）。
   - **多档位模型合并与 24h 时段分布**：按模型系列合并思维/档位（例如将 `Gemini 4 Neon` 的 `High`/`Medium`/`XHigh` 合并显示占比）、展示模型缓存率、API 标价估算花费及近 7 天 24 小时活跃分布（`00–23`）。
   - **近 14 天趋势与单会话模型路由**：扫描近期 `transcript.jsonl`（默认最多 200 个，含 Claude `cache_creation_tokens` 计费），补充 `近 14 天` 汇总行、平方根缩放 `14日趋势`（含起止日期与峰值），以及当前会话调用次数分布与压缩切换轨迹。
3. **单文件离线 HTML 用量看板（`cli/html-report.mjs`、`manage.py usage-cli --html`）**：
   - 零依赖生成适配手机与桌面的深色单文件 HTML 报告，包含 KPI 概览卡片、14 天/24 小时柱状图、合并模型表、额度预测卡、上下文构成条与路由轨迹，并联动当前 CLI 主题配色。
4. **终端视觉美化引擎与全配置解耦（`cli/theme.mjs`、`cli/config.mjs`）**：
   - **5 套真彩/经典主题**：`tokyo`（默认，Tokyo Night 24-bit TrueColor）、`catppuccin`、`emerald`、`mono`、`default`（经典 16 色）。
   - **4 种进度条样式**：`smooth`（默认，1/8 细粒度平滑块 `█▉▊▋▌▍▎▏░`）、`block`（`█░`）、`pill`（`▰▱`）、`dots`（`●○`）。
   - **左锚定圆角卡片排版**：`card`（默认，`╭─ / │ / ╰─`）与 `plain`（简洁模式）；不闭合右边界以防 Android / Termux CJK 字符宽窄混排错位，`AG_PULSE_CLI_GLYPHS=ascii` 可完整降级为纯 ASCII。
   - **渐变热力折线与四色构成条**：14 日趋势与 24h 时段根据高度呈现真彩热力渐变，上下文构成在卡片中以四色分段条直观展示。
   - **独立 CLI 配置中心（`<dataDir>/config.json`）**：支持自定义主题、进度条、排版、Hook 文字底色（`auto` 或颜色名/SGR）、统计时区（`auto` 或 `Asia/Shanghai` 等任意 IANA 时区）、触发词、状态栏隐藏模块、告警阈值与扫描限制（不修改桌面端共享 `preferences.json` 的 schema）。
   - **更新源动态解析**：`manage.py update-cli` 从 `AG_PULSE_CLI_*` 环境变量、`config.json`、`git remote` 与 `package.json` 自动推导 fork 与上游地址，无硬编码仓库或分支。
5. **状态栏、账本与生命周期完善（`cli/ledger.mjs`、`cli/metrics.mjs`、`cli/render.mjs`、`cli/statusline.mjs`、`cli/lifecycle.py`、`manage.py`）**：
   - 自动清理孤儿 `.tmp` 临时账本文件，并提供 `manage.py clean-cli` 与 `manage.py config-cli`。
   - 修复空 `working → idle` 周期误清空上一轮 `lastTurn` 统计的问题。
   - 完整支持官方 `agent_state`（`reviewing`、`authenticating`、`error`）、`cacheRateMode`（`avg` / `latest`）、模块化隐藏（`speed`、`cache`、`tokens`、`cost`、`turn`、`quota`、`hint`）、`--details` 状态徽章（`cycle_mode`、`sandbox`、`subagents`、`task_count`）以及 Windows `.cmd` 快捷启动器。
   - 提供 `manage.py update-cli [--check | --apply] [--source fork|upstream]` 一键检查或拉取更新并重部署运行时。
6. **独立的 Hook 前景色隔离**：`cli/hook.mjs` 在启用原生多色输出的同时，可独立指定底色或自动跟随主题文本色（`hookBaseColor`），避免被 `agy` 的 `errorMessage` 包装器整段染红。
7. **Android Termux Python 3.14 兼容**：`compat/platform_paths.py` 原生兼容 `sys.platform == 'android'`。

---

## 运行环境要求

- **Antigravity CLI (`agy`)**（支持 `statusLine` 与 `PreInvocation` Hook）
- **Node.js 20+**
- **Python 3.10+**（仅用于 `manage.py` 安装/配置/更新管理）

---

## 快速开始

```sh
# 预览状态栏效果
node cli/statusline.mjs --preview --language zh-CN --details --no-color

# 安装并启用 CLI 状态栏与本机 Hook（包含 #usage / #t / #h 等命令）
python3 manage.py install-cli --language zh-CN --details

# 检查安装状态、更新及环境自检
python3 manage.py status-cli
python3 manage.py update-cli --check
node cli/statusline.mjs --doctor

# 从 Fork 拉取更新并自动重部署（保留语言 / --details / hook 设置）
python3 manage.py update-cli --apply

# 配置语言、缓存口径、主题、进度条、排版、Hook 底色与统计时区
python3 manage.py config-cli --language zh-CN --cache-mode avg --theme tokyo --bar-style smooth --report-style card
python3 manage.py config-cli --tz Asia/Shanghai --hook-color auto
python3 manage.py config-cli --hide cost,hint
python3 manage.py config-cli --reset

# 清理残留 *.tmp 临时账本文件
python3 manage.py clean-cli

# 导出单文件 HTML 离线看板报告
python3 manage.py usage-cli --html

# 在另一个终端实时盯盘刷新
python3 manage.py usage-cli --watch
```

---

## `agy` 内置本地快捷命令（零模型调用、零额度消耗）

安装完成后重开 `agy` 即可使用。以下指令**只在整条输入严格匹配单个指令时本地拦截响应**（包含多个单词的正常提问如 `#help me` 会原样发送给模型），并且切换外观后**无需重启 `agy`**，状态栏下次刷新即刻生效：

| 命令 | 快捷参数 / 别名 | 功能说明 |
| --- | --- | --- |
| `##` | `#u` · `#usage` · `#用量` | 查看本机用量统计、模型路由轨迹与额度预测 |
| `#t` | `#theme` · `#主题` / 参数：`1-5`、`t/c/e/m/d`、`n`(下一个)、`r`(重置) | 预览色板或立即切换主题（`1/t: tokyo`、`2/c: catppuccin`、`3/e: emerald`、`4/m: mono`、`5/d: default`） |
| `#b` | `#bar` · `#进度条` / 参数：`1-4`、`s/b/p/d`、`n`(下一个) | 立即切换进度条样式（`1/s: smooth`、`2/b: block`、`3/p: pill`、`4/d: dots`） |
| `#s` | `#style` · `#样式` / 参数：`1-2`、`c/p`、`n`(下一个) | 立即切换报告排版（`1/c: card`、`2/p: plain`） |
| `#h` | `#help` · `#帮助` | 显示快捷命令速查卡与当前配置摘要 |

---

## 常用环境变量覆盖

| 变量 | 示例值 | 作用 |
| --- | --- | --- |
| `AG_PULSE_CLI_THEME` | `tokyo` / `catppuccin` / `emerald` / `mono` / `default` | 临时覆盖当前主题 |
| `AG_PULSE_CLI_BAR_STYLE` | `smooth` / `block` / `pill` / `dots` | 临时覆盖进度条样式 |
| `AG_PULSE_CLI_REPORT_STYLE` | `card` / `plain` | 临时覆盖报告排版样式 |
| `AG_PULSE_CLI_HOOK_COLOR` | `auto` / `white` / `green` / `36` | 覆盖 Hook 基础文字前景色 |
| `AG_PULSE_CLI_TZ` | `auto` / `Asia/Shanghai` / `UTC` | 覆盖日/小时统计归属时区 |
| `AG_PULSE_CLI_GLYPHS` | `ascii` / `unicode` | 强制纯 ASCII 或 Unicode 符号渲染 |
| `AG_PULSE_CLI_FORK_REPO` | `owner/repo` | 覆盖 `update-cli` 检查更新使用的 Fork 仓库 |

---

## 停用与卸载

- **在 `agy` 内临时关闭 / 开启状态栏**：`/statusline off` / `/statusline on`
- **完全卸载 CLI 适配器并恢复原有 `statusLine`（保留本地用量数据）**：
  ```sh
  python3 manage.py uninstall-cli
  ```

---

## 测试与详细文档

```sh
node --test cli/tests/*.test.mjs
```

完整的上游 CLI 契约说明、统计口径与隐私边界请参阅 [docs/CLI.md](docs/CLI.md)。
