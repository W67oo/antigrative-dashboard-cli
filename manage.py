"""Dependency-free standalone CLI lifecycle manager for Antigrative Dashboard."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

SOURCE = Path(__file__).resolve().parent
_path_spec = importlib.util.spec_from_file_location('pulse_paths', SOURCE / 'compat' / 'platform_paths.py')
_paths_module = importlib.util.module_from_spec(_path_spec)
_path_spec.loader.exec_module(_paths_module)
HOME = _paths_module.platform_paths()['home']


def main():
    parser = argparse.ArgumentParser(description='Antigrative Dashboard CLI lifecycle manager')
    sub = parser.add_subparsers(dest='action', required=True)

    p = sub.add_parser('install-cli', help='Install the official CLI statusLine adapter independently of desktop')
    p.add_argument('--node', help='Node.js 20+ executable (defaults to PATH)')
    p.add_argument('--language', choices=('en', 'zh-CN', 'zh-TW'), help='Override shared desktop language choice')
    p.add_argument('--no-hook', action='store_true', help='Do not register the #usage/#m/#h hook in ~/.gemini/config/hooks.json')
    p.add_argument('--details', action='store_true', help='Include capacity and current request token counts in statusLine')

    for action in ('uninstall-cli', 'status-cli'):
        sub.add_parser(action)

    p = sub.add_parser('clean-cli', help='Remove stale temporary ledger/config files')
    p.add_argument('--max-age', type=int, default=60, help='Minimum file age in seconds before removal (default: 60)')
    p.add_argument('--all', action='store_true', help='Remove all *.tmp files regardless of age')

    p = sub.add_parser('menu-cli', help='Launch interactive arrow-key appearance & theme menu')
    p.add_argument('--print', action='store_true', help='Print one static preview frame and exit')
    p.add_argument('--language', choices=('en', 'zh-CN', 'zh-TW'))
    p.add_argument('--no-color', action='store_true', help='Disable ANSI colors')

    p = sub.add_parser('config-cli', help='Read or update shared preferences and CLI visual/runtime config')
    p.add_argument('--language', choices=('en', 'zh-CN', 'zh-TW'))
    p.add_argument('--cache-mode', choices=('avg', 'latest'))
    p.add_argument('--theme', choices=('default', 'tokyo', 'catppuccin', 'emerald', 'mono'))
    p.add_argument('--bar-style', choices=('block', 'smooth', 'pill', 'dots'))
    p.add_argument('--report-style', choices=('card', 'plain'))
    p.add_argument('--hook-color', help='Hook base foreground: auto, white/green/cyan/..., or ANSI SGR digits')
    p.add_argument('--tz', help='Timezone for day/hour buckets (auto or IANA name like Asia/Shanghai)')
    p.add_argument('--triggers', help='Comma-separated #usage triggers (e.g. "#usage,#u,#用量,##")')
    p.add_argument('--hide', help='Comma-separated statusLine modules to hide (speed,cache,tokens,cost,turn,quota,hint) or "none"')
    p.add_argument('--details', choices=('on', 'off'), help='Always show --details line in statusLine')
    p.add_argument('--reset', action='store_true', help='Reset CLI config (config.json) back to defaults')

    p = sub.add_parser('usage-cli', help='Print CLI usage details (same as ## inside agy)')
    p.add_argument('--watch', action='store_true')
    p.add_argument('--language', choices=('en', 'zh-CN', 'zh-TW'))
    p.add_argument('--theme', choices=('default', 'tokyo', 'catppuccin', 'emerald', 'mono'))
    p.add_argument('--style', choices=('card', 'plain'))
    p.add_argument('--bar-style', choices=('block', 'smooth', 'pill', 'dots'))
    p.add_argument('--tz', help='Override timezone (auto or IANA)')
    p.add_argument('--json', action='store_true', help='Print aggregated metrics JSON')
    p.add_argument('--no-color', action='store_true', help='Disable ANSI colors')
    glyph_grp = p.add_mutually_exclusive_group()
    glyph_grp.add_argument('--ascii', action='store_true', help='Force ASCII-only symbols')
    glyph_grp.add_argument('--unicode', action='store_true', help='Force Unicode symbols')
    p.add_argument('--html', nargs='?', const='', default=None, help='Export a standalone HTML dashboard report')

    p = sub.add_parser('update-cli', help='Check for updates or update CLI adapter from fork/upstream')
    group = p.add_mutually_exclusive_group()
    group.add_argument('--check', action='store_true', help='Check latest fork and upstream versions (default)')
    group.add_argument('--apply', action='store_true', help='Pull latest fork updates and reinstall CLI runtime')
    p.add_argument('--source', choices=('fork', 'upstream'), default='fork', help='Update source (default: fork)')
    p.add_argument('--force', action='store_true', help='Allow downloading upstream ZIP or pulling with dirty tree')

    args = parser.parse_args()
    try:
        if args.action == 'menu-cli':
            node = shutil.which('node')
            if not node:
                raise RuntimeError('Node.js 20+ is required on PATH.')
            extra = (
                (['--print'] if args.print else [])
                + (['--language', args.language] if args.language else [])
                + (['--no-color'] if args.no_color else [])
            )
            try:
                return subprocess.call([node, str(SOURCE / 'cli' / 'menu.mjs'), *extra])
            except KeyboardInterrupt:
                return 0

        if args.action == 'usage-cli':
            node = shutil.which('node')
            if not node:
                raise RuntimeError('Node.js 20+ is required on PATH.')
            extra = (
                (['--watch'] if args.watch else [])
                + (['--language', args.language] if args.language else [])
                + (['--theme', args.theme] if args.theme else [])
                + (['--style', args.style] if args.style else [])
                + (['--bar-style', args.bar_style] if args.bar_style else [])
                + (['--tz', args.tz] if args.tz is not None else [])
                + (['--json'] if args.json else [])
                + (['--no-color'] if args.no_color else [])
                + (['--ascii'] if args.ascii else [])
                + (['--unicode'] if args.unicode else [])
            )
            if args.html is not None:
                extra.append(f'--html={args.html}' if args.html else '--html')
            try:
                return subprocess.call([node, str(SOURCE / 'cli' / 'usage.mjs'), *extra])
            except KeyboardInterrupt:
                return 0

        if args.action == 'config-cli':
            node = shutil.which('node')
            if not node:
                raise RuntimeError('Node.js 20+ is required on PATH.')
            prefs_path = SOURCE / 'compat' / 'preferences.mjs'
            config_path = SOURCE / 'cli' / 'config.mjs'

            pref_patch = {}
            if args.language:
                pref_patch['language'] = args.language
            if args.cache_mode:
                pref_patch['cacheRateMode'] = args.cache_mode

            cli_patch = {}
            if args.theme:
                cli_patch['theme'] = args.theme
            if args.bar_style:
                cli_patch['barStyle'] = args.bar_style
            if args.report_style:
                cli_patch['reportStyle'] = args.report_style
            if args.hook_color is not None:
                cli_patch['hookBaseColor'] = args.hook_color
            if args.tz is not None:
                cli_patch['timezone'] = args.tz
            if args.triggers is not None:
                cli_patch['triggers'] = [t.strip() for t in args.triggers.split(',') if t.strip()]
            if args.hide is not None:
                raw_hide = args.hide.strip()
                cli_patch['hidden'] = [] if raw_hide.lower() in ('none', '') else [h.strip() for h in raw_hide.split(',') if h.strip()]
            if args.details is not None:
                cli_patch['details'] = (args.details == 'on')

            script = (
                "import { pathToFileURL } from 'node:url'; "
                "try { "
                "  const prefMod = await import(pathToFileURL(process.argv[1]).href); "
                "  const cfgMod = await import(pathToFileURL(process.argv[2]).href); "
                "  const prefPatch = JSON.parse(process.argv[3]); "
                "  const cliPatch = JSON.parse(process.argv[4]); "
                "  const doReset = process.argv[5] === '1'; "
                "  const store = new prefMod.PreferencesStore(); "
                "  const preferences = Object.keys(prefPatch).length ? await store.set(prefPatch) : await store.snapshot(); "
                "  if (doReset) cfgMod.resetConfig(); "
                "  const cliConfig = Object.keys(cliPatch).length ? cfgMod.saveConfig(cliPatch) : cfgMod.loadConfig(); "
                "  console.log(JSON.stringify({ preferences, cliConfig }, null, 2)); "
                "} catch (err) { "
                "  console.error('Antigrative Dashboard: ' + (err && err.message ? err.message : String(err))); "
                "  process.exit(1); "
                "}"
            )
            cmd = [
                node, '--input-type=module', '-e', script,
                str(prefs_path), str(config_path),
                json.dumps(pref_patch), json.dumps(cli_patch),
                '1' if args.reset else '0',
            ]
            res = subprocess.run(cmd)
            if res.returncode != 0:
                return res.returncode

            # Warn if settings.json pins --language or --details that shadows config-cli changes.
            settings_file = Path(HOME) / '.gemini' / 'antigravity-cli' / 'settings.json'
            if settings_file.exists():
                try:
                    cur_cmd = (json.loads(settings_file.read_text(encoding='utf-8-sig')).get('statusLine') or {}).get('command', '')
                    if isinstance(cur_cmd, str):
                        pinned_lang = re.search(r'--language\s+(en|zh-CN|zh-TW)\b', cur_cmd)
                        if args.language and pinned_lang and pinned_lang.group(1) != args.language:
                            print(f'Note: statusLine command in settings.json pins --language {pinned_lang.group(1)}; rerun `python3 manage.py install-cli --language {args.language}` to update statusLine language.', file=sys.stderr)
                        if args.details == 'off' and '--details' in cur_cmd:
                            print('Note: statusLine command in settings.json pins --details; rerun `python3 manage.py install-cli` without --details to hide details in statusLine.', file=sys.stderr)
                except (OSError, ValueError):
                    pass
            return 0

        spec = importlib.util.spec_from_file_location('pulse_cli_lifecycle', SOURCE / 'cli' / 'lifecycle.py')
        cli = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cli)
        if args.action == 'install-cli':
            cli.install(SOURCE, HOME, args.node, args.language, hook=not args.no_hook, details=args.details)
        elif args.action == 'uninstall-cli':
            cli.uninstall(HOME)
        elif args.action == 'clean-cli':
            age = 0 if args.all else max(0, args.max_age)
            cli.clean(HOME, max_age_seconds=age)
        elif args.action == 'update-cli':
            return cli.update(SOURCE, HOME, source=args.source, apply=args.apply, force=args.force)
        else:
            cli.status(HOME)
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'Antigrative Dashboard: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
