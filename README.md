# Antigrative Dashboard CLI

> **Upstream / Attribution (原作者与来源声明)**  
> - **Upstream Repository**: [ATtacK030130/antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard) (derived from release `v0.9.25`)  
> - **Original Authors**: **ATtacK030130** & **AG Pulse contributors**  
> - **License**: MIT License — see [LICENSE](LICENSE)

Standalone **CLI-only** export of **Antigrative Dashboard** for **Antigravity CLI (`agy`)**, without Desktop App or standalone IDE modules.

## Enhancements on top of upstream `v0.9.25`

1. **Pure CLI distribution**: Includes only `cli/`, required `compat/` modules (`platform.mjs`, `preferences.mjs`, `pricing.cjs`, `platform_paths.py`), `docs/CLI.md`, and a dedicated CLI-only `manage.py`.
2. **Local USD cost estimation (`compat/pricing.cjs`)**: When `agy` omits `cost.total_usd`, `cli/ledger.mjs`, `cli/statusline.mjs`, `cli/render.mjs`, and `cli/report.mjs` estimate session, turn, and daily/weekly/monthly spend (`≈$`) from observed token counts and model pricing.
3. **`--details` installer flag**: `python3 manage.py install-cli --details` enables the extra status-line detail row (model name, context capacity, and current request token counts).
4. **Isolated `#usage` / `##` multi-color + white base text**: `cli/hook.mjs` enables native multi-color rendering (`colorEnabled()`) and wraps base foreground text with isolated white ANSI (`HOOK_BASE_COLOR = '37'`) so `agy`'s `errorMessage` wrapper does not turn the report red.
5. **Per-conversation model routing & trajectory (`transcript.jsonl`)**: When `transcriptPath` is supplied by `agy`, `cli/report.mjs` (`readTranscriptRouting`) reads only `model`, `type`, and `source` metadata (never prompt/message text) to show per-model call counts, share bars, and the compressed switching trajectory in `#usage` / `##`.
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
