# Antigrative Dashboard CLI

English | [简体中文](README.zh-CN.md)

> **Upstream / Attribution (原作者与来源声明)**  
> - **Upstream Repository**: [ATtacK030130/antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard) (derived from release `v0.9.25`)  
> - **Original Authors**: **ATtacK030130** & **AG Pulse contributors**  
> - **License**: MIT License — see [LICENSE](LICENSE)

Standalone **CLI-only** export of **Antigrative Dashboard** for **Antigravity CLI (`agy`)**, without Desktop App or standalone IDE modules.

## Enhancements on top of upstream `v0.9.25`

1. **Pure CLI distribution**: Includes only `cli/`, required `compat/` modules (`platform.mjs`, `preferences.mjs`, `pricing.cjs`, `platform_paths.py`), `docs/CLI.md`, and a dedicated CLI-only `manage.py`.
2. **Desktop-parity analytics & transcript engine (`cli/analytics.mjs`, `cli/report.mjs`, `cli/usage.mjs`)**:
   - **Quota pace forecast & full-window reference**: Estimates burn-rate outlook (`Comfortable` / `Tight` / `Runs out`), depletion ETA, and full-window token/USD reference (`≈ full`) per quota window.
   - **Recursive subagent aggregation**: Traces child/grandchild subagent conversations via `transcript.jsonl` to aggregate descendant token/cache/cost totals alongside the main conversation.
   - **Context compactions & composition**: Counts `🗜` context compactions and breaks down context mix (`User / Reply / Tool / System`) without storing prompt text.
   - **Merged-tier model table & 24h distribution**: Groups multi-tier models (e.g. `Gemini 4 Neon` across `High`/`Medium`/`XHigh`) with per-model cache rate, estimated USD cost, share bar, tier split, and 24-hour activity sparkline (`00–23`).
   - **14-day stats & model routing**: Scans up to 200 most recent `transcript.jsonl` files (sorted by `mtimeMs`, billing Claude `cache_creation_tokens`), adds a `14 days` summary row, square-root scaled `14d trend` with date range & peak, and per-conversation model routing trajectory.
3. **Standalone HTML Dashboard (`cli/html-report.mjs`, `manage.py usage-cli --html`)**:
   - Generates a self-contained, mobile-friendly dark-mode HTML dashboard with KPI cards, 14-day & 24-hour bar charts, merged model table, quota pace cards, context composition bar, and routing trajectory.
4. **Visual beautification engine, full-resolution layout & interactive menu (`cli/theme.mjs`, `cli/config.mjs`, `cli/menu.mjs`)**:
   - **5 TrueColor & ANSI themes** (`tokyo` default, `catppuccin`, `emerald`, `mono`, `default`), **4 progress bar styles** (`smooth` 1/8-block default, `block`, `pill`, `dots`), **left-anchored rounded card layout** (`card` / `plain`), **4-color segmented context composition bar**, and **heat-gradient 14-day / 24h sparklines**.
   - **Full-resolution responsive engine (32–200+ cols)**: `statusline.mjs` syncs real terminal columns to `viewport.json`, and `theme.mjs` / `report.mjs` / `hook.mjs` switch automatically between mobile narrow-card and desktop table layouts with ANSI-aware wrapping so lines never break borders.
   - **Interactive arrow-key TUI (`python3 manage.py menu-cli`)**: Browse and switch theme, bar style, layout, and hook base color with live status-line preview using arrow keys (`↑/↓/←/→`) or `1–5`.
   - **Unified CLI config (`<dataDir>/config.json`)**: customizes theme, bar/report style, `#usage` hook base color (`auto` or ANSI SGR/named color), IANA timezone (`auto` or e.g. `Asia/Shanghai`), custom triggers, hidden status-line modules, thresholds, and scan limits via `manage.py config-cli` or `AG_PULSE_CLI_*` environment variables (keeping Desktop's `preferences.json` schema untouched).
   - **Dynamic updater source discovery**: `manage.py update-cli` resolves fork/upstream repo and branch dynamically from `git remote`, `package.json`, `config.json`, or env vars without hardcoded URLs.
5. **Status line, ledger & lifecycle fixes (`cli/ledger.mjs`, `cli/metrics.mjs`, `cli/render.mjs`, `cli/statusline.mjs`, `cli/lifecycle.py`, `manage.py`)**:
   - Opportunistically cleans stale `.tmp` orphan ledger files (`cleanupStaleTmp`), plus `manage.py clean-cli` and `manage.py config-cli`.
   - Preserves the last non-empty `lastTurn` when an empty `working → idle` cycle occurs.
   - Supports all official `agent_state` values (`reviewing`, `authenticating`, `error`), `cacheRateMode` (`avg` / `latest`), `barHidden` / `hidden`, `--details` badges (`cycle_mode`, `sandbox`, running `subagents`, `task_count`), and Windows `.cmd` shims with `--details`.
   - Adds `manage.py update-cli [--check | --apply] [--source fork|upstream]` to check or pull updates cleanly.
6. **Isolated `#usage` / `##` multi-color + configurable base text**: `cli/hook.mjs` enables native multi-color rendering (`colorEnabled()`) and wraps base foreground text with the active theme's text color (or configured `hookBaseColor`) so `agy`'s `errorMessage` wrapper stays readable.
7. **Android Termux Python 3.14 compatibility**: `compat/platform_paths.py` accepts `sys.platform == 'android'` alongside `linux`.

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

# Check status, updates, and environment diagnostics
python3 manage.py status-cli
python3 manage.py update-cli --check
node cli/statusline.mjs --doctor

# Update from fork (preserving language / --details / hook settings)
python3 manage.py update-cli --apply

# Launch interactive arrow-key theme/bar/layout selector with live preview
python3 manage.py menu-cli

# Configure shared preferences + CLI theme, bars, hook color, timezone, and triggers
python3 manage.py config-cli --language zh-CN --cache-mode avg --theme tokyo --bar-style smooth --report-style card
python3 manage.py config-cli --tz Asia/Shanghai --hook-color auto
python3 manage.py config-cli --reset

# Clean stale *.tmp ledger files
python3 manage.py clean-cli

# Export standalone HTML dashboard report
python3 manage.py usage-cli --html

# Watch live usage report in another terminal
python3 manage.py usage-cli --watch
```

Reopen `agy` to load the updated `statusLine`. Inside `agy` (3 local commands, zero model calls or quota):
- `##` / `#u` / `#usage`: Show local usage details, routing trajectory, and quota pace.
- `#m` / `#menu`: Open unified appearance menu — `#m 1-5` switch theme, `#m t/b/s` cycle theme/bar/layout, `#m b <1-4>` or `#m s <1-2>` pick style, `#m r` reset.
- `#h` / `#help`: Show quick command reference.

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
