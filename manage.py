"""Dependency-free standalone CLI lifecycle manager for Antigrative Dashboard."""
import argparse
import importlib.util
import json
from pathlib import Path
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
    p.add_argument('--no-hook', action='store_true', help='Do not register the #usage hook in ~/.gemini/config/hooks.json')
    p.add_argument('--details', action='store_true', help='Include capacity and current request token counts in statusLine')

    for action in ('uninstall-cli', 'status-cli'):
        sub.add_parser(action)

    sub.add_parser('clean-cli', help='Remove stale temporary ledger files')

    p = sub.add_parser('config-cli', help='Read or update shared CLI preferences (language / cache mode)')
    p.add_argument('--language', choices=('en', 'zh-CN', 'zh-TW'))
    p.add_argument('--cache-mode', choices=('avg', 'latest'))

    p = sub.add_parser('usage-cli', help='Print CLI usage details (same as #usage inside agy)')
    p.add_argument('--watch', action='store_true')
    p.add_argument('--language', choices=('en', 'zh-CN', 'zh-TW'))
    p.add_argument('--html', nargs='?', const='__default__', help='Export a standalone HTML dashboard report')

    p = sub.add_parser('update-cli', help='Check for updates or update CLI adapter from fork/upstream')
    group = p.add_mutually_exclusive_group()
    group.add_argument('--check', action='store_true', help='Check latest fork and upstream versions (default)')
    group.add_argument('--apply', action='store_true', help='Pull latest fork updates and reinstall CLI runtime')
    p.add_argument('--source', choices=('fork', 'upstream'), default='fork', help='Update source (default: fork)')
    p.add_argument('--force', action='store_true', help='Allow downloading upstream ZIP or pulling with dirty tree')

    args = parser.parse_args()
    try:
        if args.action == 'usage-cli':
            node = shutil.which('node')
            if not node:
                raise RuntimeError('Node.js 20+ is required on PATH.')
            extra = (['--watch'] if args.watch else []) + (['--language', args.language] if args.language else [])
            if args.html is not None:
                extra.append('--html')
                if args.html != '__default__':
                    extra.append(args.html)
            try:
                return subprocess.call([node, str(SOURCE / 'cli' / 'usage.mjs'), *extra])
            except KeyboardInterrupt:
                return 0

        if args.action == 'config-cli':
            node = shutil.which('node')
            if not node:
                raise RuntimeError('Node.js 20+ is required on PATH.')
            prefs_path = SOURCE / 'compat' / 'preferences.mjs'
            payload = {}
            if args.language:
                payload['language'] = args.language
            if args.cache_mode:
                payload['cacheRateMode'] = args.cache_mode
            call = 'set(JSON.parse(process.argv[2]))' if payload else 'get()'
            script = (
                "import { pathToFileURL } from 'node:url'; "
                "import(pathToFileURL(process.argv[1]).href).then(async m => "
                f"console.log(JSON.stringify(await new m.PreferencesStore().{call}, null, 2)))"
            )
            cmd = [node, '--input-type=module', '-e', script, str(prefs_path)]
            if payload:
                cmd.append(json.dumps(payload))
            subprocess.run(cmd, check=True)
            return 0

        spec = importlib.util.spec_from_file_location('pulse_cli_lifecycle', SOURCE / 'cli' / 'lifecycle.py')
        cli = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cli)
        if args.action == 'install-cli':
            cli.install(SOURCE, HOME, args.node, args.language, hook=not args.no_hook, details=args.details)
        elif args.action == 'uninstall-cli':
            cli.uninstall(HOME)
        elif args.action == 'clean-cli':
            cli.clean(HOME)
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
