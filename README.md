# Antigrative Dashboard CLI

> **Upstream / Attribution (原作者与来源声明)**  
> - **Upstream Repository**: [ATtacK030130/antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard) (derived from release `v0.9.25`)  
> - **Original Authors**: **ATtacK030130** & **AG Pulse contributors**  
> - **License**: MIT License — see [LICENSE](LICENSE)

Standalone **CLI-only** export of **Antigrative Dashboard** for **Antigravity CLI (`agy`)**, without Desktop App or standalone IDE modules.

## Enhancements on top of upstream `v0.9.25`

1. **Pure CLI distribution**: Includes only `cli/`, required `compat/` modules (`platform.mjs`, `preferences.mjs`, `pricing.cjs`, `platform_paths.py`), `docs/CLI.md`, and a dedicated CLI-only `manage.py`.
2. **Accurate transcript-backed statistics & 14-day trend (`cli/report.mjs`, `cli/usage.mjs`)**:
   - Scans up to 200 most recently modified `transcript.jsonl` files (sorted by `mtimeMs`) to reconcile token counts (`uncached + cacheRead + cacheWrite + output`), per-routed-model USD cost estimation via `compat/pricing.cjs` (including Claude cache-write billing), and unified `usage-cli` / `#usage` metrics.
   - Adds a full `14 days` (`近 14 天`) summary row and a square-root scaled `14d trend` (`14日趋势`) sparkline with date range and peak annotation.
   - Reads only `model`, `type`, `source`, `created_at`, and token counts from `transcript.jsonl` to display per-conversation model routing & switch trajectory (never prompt/message text).
3. **Status line & ledger fixes (`cli/ledger.mjs`, `cli/metrics.mjs`, `cli/render.mjs`, `cli/statusline.mjs`)**:
   - Opportunistically cleans stale `.tmp` orphan ledger files (`cleanupStaleTmp`) left behind by killed processes, plus an explicit `clean-cli` subcommand.
   - Preserves the last non-empty `lastTurn` when an empty `working → idle` cycle occurs.
   - Supports all official `agent_state` values (`reviewing`, `authenticating`, `error`), `cacheRateMode` (`avg` / `latest`), `barHidden` (`speed` / `cache`), and `--details` badges (`cycle_mode`, `sandbox`, running `subagents`, `task_count`).
4. **`--details`, `config-cli`, and Windows `.cmd` shim (`manage.py`, `cli/lifecycle.py`)**:
   - `python3 manage.py install-cli --details` enables the extra detail row (and keeps lightweight `.cmd` shims on safe Windows paths).
   - `python3 manage.py config-cli --language zh-CN --cache-mode latest` updates shared `AntigravityPulse/preferences.json`.
   - `python3 manage.py clean-cli` removes stale `*.tmp` files from the local ledger directory.
5. **Isolated `#usage` / `##` multi-color + white base text**: `cli/hook.mjs` enables native multi-color rendering (`colorEnabled()`) and wraps base foreground text with isolated white ANSI (`HOOK_BASE_COLOR = '37'`) so `agy`'s `errorMessage` wrapper does not turn the report red.
6. **Android Termux Python 3.14 compatibility**: `compat/platform_paths.py` accepts `sys.platform == 'android'` alongside `linux`.

## Requirements

- **Antigravity CLI (`agy`)** supporting `statusLine` and `PreInvocation` hooks
- **Node.js 20+**
- **Python 3.10+** (used only by `manage.py`)

## Quick Start

```sh
# Preview status line
node cli/statusline.mjs --preview --language zh-CN --details --no-color

# Install & enable CLI status line + #usage hook
python3 manage.py install-cli --language zh-CN --details

# Check status and environment diagnostics
python3 manage.py status-cli
node cli/statusline.mjs --doctor

# Configure shared language or cache mode (avg | latest)
python3 manage.py config-cli --language zh-CN --cache-mode avg

# Clean stale *.tmp ledger files
python3 manage.py clean-cli

# Watch live usage report in another terminal
python3 manage.py usage-cli --watch
```

Reopen `agy` to load the updated `statusLine`. Inside `agy`, type `#usage` (or `#u`, `#用量`, `##`) for local usage details without calling the model or consuming quota.

## Disable or Uninstall

- Temporarily suspend/resume inside `agy`: `/statusline off` / `/statusline on`
- Completely remove the CLI adapter and restore prior `statusLine` (preserving local usage statistics):
  ```sh
  python3 manage.py uninstall-cli
  ```

## Tests & Full CLI Docs

```sh
node --test cli/tests/*.test.mjs
```

See [docs/CLI.md](docs/CLI.md) for full upstream CLI documentation, display semantics, and privacy boundaries.
