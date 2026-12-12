"""Independent, reversible CLI statusLine installation. No desktop mutation."""
import json
import base64
import hashlib
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from contextlib import contextmanager

NAME = 'antigrative-dashboard-cli'
HOOK_NAME = 'antigrative-dashboard-usage'
LANGUAGES = ('en', 'zh-CN', 'zh-TW')
RUNTIME_FILES = ('cli/analytics.mjs', 'cli/common.mjs', 'cli/config.mjs', 'cli/hook.mjs',
                 'cli/html-report.mjs', 'cli/ledger.mjs', 'cli/menu.mjs', 'cli/metrics.mjs',
                 'cli/render.mjs', 'cli/report.mjs', 'cli/samples.mjs', 'cli/statusline.mjs',
                 'cli/theme.mjs', 'cli/usage.mjs', 'compat/platform.mjs',
                 'compat/preferences.mjs', 'compat/pricing.cjs')
# A .cmd path agy can pass to `cmd /c` unquoted: no spaces or CMD metacharacters.
SAFE_CMD_PATH = re.compile(r'^[A-Za-z]:\\[^\s"%!^&|<>()]*$')


def display_path(path):
    # Redirected Windows consoles may use cp1252 even for a Unicode home path.
    encoding = getattr(os.sys.stdout, 'encoding', None) or 'utf-8'
    return str(path).encode(encoding, errors='backslashreplace').decode(encoding)


def read(file):
    if not file.exists():
        return {}
    value = json.loads(file.read_text(encoding='utf-8-sig'))
    if not isinstance(value, dict):
        raise RuntimeError('CLI configuration must be a JSON object.')
    return value


def write(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=file.name + '.', suffix='.tmp', dir=file.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, file)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def paths(home):
    base = Path(home) / '.gemini' / 'antigravity-cli'
    return base, base / 'settings.json', base / 'antigrative-dashboard', base / '.antigrative-dashboard-install.json'


def hooks_path(home):
    # agy loads global hooks only from here (not from the CLI settings.json).
    return Path(home) / '.gemini' / 'config' / 'hooks.json'


def data_path(home):
    return Path(home) / '.gemini' / 'antigravity-cli' / 'antigrative-dashboard-data'


def regular(path):
    # Includes Windows junctions (is_symlink alone does not cover them).
    if path.is_symlink() or (path.exists() and path.resolve() != path.absolute()):
        raise RuntimeError('CLI installation paths must not contain symlinks or junctions.')


def verify_root(root):
    regular(root)
    if root.exists():
        if read(root / 'installation.json').get('name') != NAME:
            raise RuntimeError('CLI destination is not our installation; refusing to overwrite it.')
        for child in root.rglob('*'):
            regular(child)


@contextmanager
def locked(base):
    regular(base)
    base.mkdir(parents=True, exist_ok=True)
    lock = base / '.antigrative-dashboard.lock'
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        raise RuntimeError('Another CLI lifecycle operation is active. If a prior operation crashed, inspect and remove .antigrative-dashboard.lock before retrying.')
    try:
        os.close(fd)
        yield
    finally:
        lock.unlink()


def command(node, script, language=None, platform=None, details=False):
    platform = platform or os.sys.platform
    values = [str(node), str(script)]
    if platform == 'win32':
        if language and language not in LANGUAGES:
            raise RuntimeError('Language must be en, zh-CN or zh-TW.')
        if any(any(char in value for char in '\r\n\x00') for value in values):
            raise RuntimeError('Node/home path contains unsupported control characters.')
        # agy's Go cmd.exe runner escapes quotes in a multi-argument command.
        # A quote-free encoded invocation avoids both that transport and CMD's
        # percent/delayed expansion. Paths remain literal PowerShell strings.
        literal = lambda value: "'" + value.replace("'", "''") + "'"
        invocation = ' & ' + ' '.join(literal(value) for value in values)
        if language:
            invocation += ' --language ' + language
        if details:
            invocation += ' --details'
        script = ('[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); '
                  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);'
                  + invocation + '; exit $LASTEXITCODE')
        encoded = base64.b64encode(script.encode('utf-16-le')).decode('ascii')
        return 'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + encoded
    else:
        result = ' '.join(shlex.quote(value) for value in values)
    if language:
        if language not in LANGUAGES:
            raise RuntimeError('Language must be en, zh-CN or zh-TW.')
        result += ' --language ' + language
    if details:
        result += ' --details'
    return result


def windows_shim(node, root, script, language=None, details=False):
    """A tiny .cmd launcher avoids a PowerShell start on every refresh/model call.

    Returns (path, body) or None when the paths cannot be expressed safely, in
    which case the PowerShell encoded transport is used instead."""
    node = str(node)
    if not node.isascii() or any(char in node for char in '%"\r\n\x00'):
        return None
    target = (root if hasattr(root, 'joinpath') else Path(root)) / (Path(script).stem + '.cmd')
    if not SAFE_CMD_PATH.match(str(target)):
        return None
    if language and language not in LANGUAGES:
        raise RuntimeError('Language must be en, zh-CN or zh-TW.')
    # %~dp0 is the launcher's own directory (UTF-16 inside CMD); the file is ASCII.
    body = ('@echo off\r\n"' + node + '" "%~dp0cli\\' + script + '"'
            + (' --language ' + language if language else '')
            + (' --details' if details else '') + '\r\n')
    return target, body


def launcher(node, root, script, language=None, platform=None, details=False):
    platform = platform or os.sys.platform
    if platform == 'win32':
        shim = windows_shim(node, root, script, language, details=details)
        if shim:
            return str(shim[0]), shim
    return command(node, root / 'cli' / script, language, platform, details=details), None


def owns_hook(entry, state):
    if not isinstance(entry, dict) or set(entry) - {'PreInvocation', 'enabled'}:
        return False
    handlers = entry.get('PreInvocation')
    known = state.get('hookCommands', [])
    return (isinstance(handlers, list) and len(handlers) > 0 and
            all(isinstance(item, dict) and item.get('command') in known for item in handlers))


def node_path(node=None):
    found = shutil.which(str(node or 'node'))
    if not found:
        raise RuntimeError('Node.js 20+ is required on PATH, or pass --node /absolute/path/to/node.')
    result = subprocess.run([found, '--version'], capture_output=True, text=True, check=True)
    try:
        major = int(result.stdout.strip().lstrip('v').split('.')[0])
    except ValueError:
        raise RuntimeError('The specified executable did not report a Node.js version.')
    if major < 20:
        raise RuntimeError('Node.js 20+ is required.')
    return Path(found).resolve()


def owns(current, state):
    return (state.get('name') == NAME and state.get('schema') == 1 and isinstance(current, dict)
            and current.get('type') == 'command' and isinstance(current.get('command'), str)
            and current['command'] in state.get('commands', [state.get('command')]))


def install(source, home, node=None, language=None, hook=True, details=False):
    node = node_path(node)
    base, settings, root, backup = paths(home)
    hooks_file = hooks_path(home)
    installed_command, status_shim = launcher(node, root, 'statusline.mjs', language, details=details)
    hook_command, hook_shim = launcher(node, root, 'hook.mjs')
    with locked(base):
        regular(settings)
        regular(backup)
        regular(hooks_file)
        verify_root(root)
        before = settings.read_bytes() if settings.exists() else None
        hooks_before = hooks_file.read_bytes() if hooks_file.exists() else None
        config, state, hooks = read(settings), read(backup), read(hooks_file)
        if HOOK_NAME in hooks and not owns_hook(hooks[HOOK_NAME], state):
            raise RuntimeError(f'{hooks_file.name} already has a "{HOOK_NAME}" entry we did not create; refusing to overwrite it.')
        current = config.get('statusLine')
        if root.exists() and (state.get('name') != NAME or state.get('schema') != 1):
            raise RuntimeError('CLI recovery record is missing or invalid; refusing to overwrite the installation.')
        owned = owns(current, state)
        if not owned:
            state = {'name': NAME, 'schema': 1, 'previousPresent': 'statusLine' in config, 'previous': current}
        elif state.get('name') != NAME or state.get('schema') != 1:
            raise RuntimeError('CLI recovery record has an incompatible shape.')
        # Save recovery BEFORE changing the setting, retaining prior backup on upgrades.
        state['commands'] = list(dict.fromkeys(([current['command']] if owned else []) + [installed_command]))
        state['command'] = installed_command
        hook_owned = HOOK_NAME in hooks
        if hook or hook_owned:
            # Remember every command we registered so later upgrades and uninstall recognise them.
            state['hookCommands'] = list(dict.fromkeys(state.get('hookCommands', []) + ([hook_command] if hook else [])))
            if 'hookCreatedFile' not in state:
                state['hookCreatedFile'] = hooks_before is None
        write(backup, state)
        root.mkdir(parents=True, exist_ok=True)
        write(root / 'installation.json', {'name': NAME, 'schema': 1})
        for name in RUNTIME_FILES:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(Path(source) / name, target)
        for shim in (status_shim, hook_shim if hook else None):
            if shim:
                shim[0].write_bytes(shim[1].encode('ascii'))
        if (settings.read_bytes() if settings.exists() else None) != before:
            raise RuntimeError('CLI settings changed during installation; retry without overwriting concurrent edits.')
        if (hooks_file.read_bytes() if hooks_file.exists() else None) != hooks_before:
            raise RuntimeError('hooks.json changed during installation; retry without overwriting concurrent edits.')
        config['statusLine'] = {**(current if owned else {}), 'type': 'command', 'command': installed_command, 'enabled': True}
        write(settings, config)
        if hook:
            hooks[HOOK_NAME] = {'PreInvocation': [{'type': 'command', 'command': hook_command, 'timeout': 10}]}
            write(hooks_file, hooks)
        elif hook_owned:
            remove_hook(hooks_file, hooks, state)
    print('CLI status line installed:', display_path(root))
    if hook:
        print(display_path('Usage details: type #usage (or #u, #用量, ##) in agy; answered locally without a model call.'))
    print('Reopen agy to load it. Desktop installation and statistics are unchanged.')


def remove_hook(hooks_file, hooks, state):
    hooks.pop(HOOK_NAME, None)
    if not hooks and state.get('hookCreatedFile'):
        hooks_file.unlink(missing_ok=True)
    else:
        write(hooks_file, hooks)


def uninstall(home):
    base, settings, root, backup = paths(home)
    hooks_file = hooks_path(home)
    if not root.exists() and not backup.exists():
        print('CLI status line is not installed.')
        return
    with locked(base):
        regular(settings)
        regular(backup)
        regular(hooks_file)
        verify_root(root)
        before = settings.read_bytes() if settings.exists() else None
        state, config = read(backup), read(settings)
        if state.get('name') != NAME or state.get('schema') != 1:
            raise RuntimeError('Missing or invalid CLI recovery record; refusing to remove runtime.')
        hooks = read(hooks_file)
        if owns_hook(hooks.get(HOOK_NAME), state):
            # A replacement entry under our name, written by someone else, is preserved.
            remove_hook(hooks_file, hooks, state)
        current = config.get('statusLine')
        if owns(current, state):
            if state.get('previousPresent'):
                config['statusLine'] = state.get('previous')
            else:
                config.pop('statusLine', None)
            if (settings.read_bytes() if settings.exists() else None) != before:
                raise RuntimeError('CLI settings changed during uninstall; retry without overwriting concurrent edits.')
            write(settings, config)
        # Preserve a replacement configured by the user after installation.
        if root.exists():
            resolved = root.resolve()
            if resolved.parent != base.resolve() or resolved.name != 'antigrative-dashboard':
                raise RuntimeError('CLI removal target is outside its expected directory.')
            shutil.rmtree(resolved)
        backup.unlink(missing_ok=True)
    print('CLI adapter removed; prior statusLine restored if still owned. Reopen agy.')
    if data_path(home).exists():
        print('Local usage statistics kept:', display_path(data_path(home)))


def status(home):
    _, settings, root, backup = paths(home)
    state, config = read(backup), read(settings)
    current = config.get('statusLine')
    configured = owns(current, state)
    hooks_file = hooks_path(home)
    hook = owns_hook(read(hooks_file).get(HOOK_NAME), state)
    print(json.dumps({'installed': (root / 'cli' / 'statusline.mjs').is_file(), 'configured': configured,
                      'enabled': configured and current.get('enabled', True) is not False,
                      'usageHook': hook, 'hooks': str(hooks_file), 'statistics': str(data_path(home)),
                      'directory': str(root), 'settings': str(settings)}, indent=2))


def clean(home, max_age_seconds=0):
    conv_dir = data_path(home) / 'conversations'
    if not conv_dir.exists():
        print('Cleaned 0 stale temporary files.')
        return 0
    removed = 0
    for file in conv_dir.glob('*.tmp'):
        if file.is_symlink() or not file.is_file():
            continue
        if max_age_seconds <= 0 or (time.time() - file.stat().st_mtime) >= max_age_seconds:
            file.unlink(missing_ok=True)
            removed += 1
    print(f'Cleaned {removed} stale temporary file(s) from {display_path(conv_dir)}.')
    return removed


GITHUB_REPO_RE = re.compile(r'^(?:https?://github\.com/|git@github\.com:)([A-Za-z0-9._-]+/[A-Za-z0-9._-]+?)(?:\.git)?/?$')
SIMPLE_REPO_RE = re.compile(r'^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$')


def _parse_github_repo(value):
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    if SIMPLE_REPO_RE.match(text):
        return text
    match = GITHUB_REPO_RE.match(text)
    return match.group(1) if match else None


def _resolve_update_sources(source_dir, home, pkg):
    cfg = read(data_path(home) / 'config.json')
    cfg_update = cfg.get('update') if isinstance(cfg.get('update'), dict) else {}

    repo_field = pkg.get('repository')
    pkg_repo_url = repo_field.get('url') if isinstance(repo_field, dict) else repo_field
    pkg_fork = _parse_github_repo(pkg_repo_url)
    pkg_upstream = _parse_github_repo(pkg.get('upstream'))

    git_fork = None
    git_branch = None
    if (source_dir / '.git').exists():
        try:
            remote_res = subprocess.run(
                ['git', '-C', str(source_dir), 'remote', 'get-url', 'origin'],
                capture_output=True, text=True, check=True,
            )
            git_fork = _parse_github_repo(remote_res.stdout.strip())
        except (OSError, subprocess.CalledProcessError):
            pass
        try:
            branch_res = subprocess.run(
                ['git', '-C', str(source_dir), 'rev-parse', '--abbrev-ref', 'HEAD'],
                capture_output=True, text=True, check=True,
            )
            b = branch_res.stdout.strip()
            if b and b != 'HEAD':
                git_branch = b
        except (OSError, subprocess.CalledProcessError):
            pass

    fork_repo = (
        _parse_github_repo(os.environ.get('AG_PULSE_CLI_FORK_REPO'))
        or _parse_github_repo(cfg_update.get('forkRepo'))
        or git_fork
        or pkg_fork
    )
    fork_branch = (
        (os.environ.get('AG_PULSE_CLI_FORK_BRANCH') or '').strip()
        or (cfg_update.get('forkBranch') or '').strip()
        or git_branch
        or 'main'
    )
    upstream_repo = (
        _parse_github_repo(os.environ.get('AG_PULSE_CLI_UPSTREAM_REPO'))
        or _parse_github_repo(cfg_update.get('upstreamRepo'))
        or pkg_upstream
    )
    return fork_repo, fork_branch, upstream_repo


def _fetch_json(url):
    req = urllib.request.Request(url, headers={
        'User-Agent': NAME,
        'Accept': 'application/vnd.github+json',
    })
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode('utf-8'))


def _download_file(url, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': NAME})
    fd, temporary = tempfile.mkstemp(prefix=dest.name + '.', suffix='.tmp', dir=dest.parent)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp, os.fdopen(fd, 'wb') as stream:
            shutil.copyfileobj(resp, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, dest)
    except Exception:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise


def update(source_dir, home, source='fork', apply=False, force=False):
    source_dir = Path(source_dir).resolve()
    pkg = read(source_dir / 'package.json')
    local_version = pkg.get('version', 'unknown')
    fork_repo, fork_branch, upstream_repo = _resolve_update_sources(source_dir, home, pkg)

    local_commit = None
    if (source_dir / '.git').exists():
        try:
            res = subprocess.run(
                ['git', '-C', str(source_dir), 'rev-parse', '--short', 'HEAD'],
                capture_output=True, text=True, check=True,
            )
            local_commit = res.stdout.strip() or None
        except (OSError, subprocess.CalledProcessError):
            local_commit = None

    fork_data = None
    if fork_repo:
        fork_url = f'https://api.github.com/repos/{fork_repo}/commits/{fork_branch}'
        try:
            fork_data = _fetch_json(fork_url)
        except (OSError, urllib.error.URLError, ValueError, json.JSONDecodeError) as error:
            if apply and source == 'fork':
                raise RuntimeError(f'Failed to query fork updates from GitHub: {error}') from error
            print(f'Warning: could not query fork updates ({error})', file=os.sys.stderr)
    elif apply and source == 'fork':
        raise RuntimeError('Fork repository is not configured (set git origin, package.json repository, or AG_PULSE_CLI_FORK_REPO).')

    upstream_data = None
    if upstream_repo:
        upstream_url = f'https://api.github.com/repos/{upstream_repo}/releases/latest'
        try:
            upstream_data = _fetch_json(upstream_url)
        except (OSError, urllib.error.URLError, ValueError, json.JSONDecodeError) as error:
            if apply and source == 'upstream':
                raise RuntimeError(f'Failed to query upstream releases from GitHub: {error}') from error
            print(f'Warning: could not query upstream releases ({error})', file=os.sys.stderr)
    elif apply and source == 'upstream':
        raise RuntimeError('Upstream repository is not configured (set package.json upstream or AG_PULSE_CLI_UPSTREAM_REPO).')

    local_label = f'{local_version} ({local_commit})' if local_commit else f'{local_version} (no git HEAD)'
    print(f'Local: {local_label}')

    fork_label = fork_repo or 'unconfigured'
    if isinstance(fork_data, dict):
        fork_sha = (fork_data.get('sha') or 'unknown')[:7]
        commit_info = fork_data.get('commit') or {}
        fork_date = (commit_info.get('committer') or {}).get('date') or 'unknown'
        raw_msg = commit_info.get('message') or ''
        fork_msg = raw_msg.splitlines()[0] if raw_msg.splitlines() else ''
        print(f'Fork ({fork_label}@{fork_branch}): {fork_sha} ({fork_date}) {fork_msg}'.rstrip())
    else:
        print(f'Fork ({fork_label}@{fork_branch}): unavailable')

    tag = 'unknown'
    zip_asset = None
    sha_asset = None
    upstream_label = upstream_repo or 'unconfigured'
    if isinstance(upstream_data, dict):
        tag = upstream_data.get('tag_name') or 'unknown'
        published_at = upstream_data.get('published_at') or 'unknown'
        assets = upstream_data.get('assets') or []
        for asset in assets:
            if not isinstance(asset, dict):
                continue
            name = asset.get('name') or ''
            if name.endswith('.zip') and zip_asset is None:
                zip_asset = asset
            elif name.endswith('.sha256') and sha_asset is None:
                sha_asset = asset
        print(f'Upstream ({upstream_label}): {tag} ({published_at})')
    else:
        print(f'Upstream ({upstream_label}): unavailable')

    if not apply:
        return 0

    _, settings, _, _ = paths(home)
    hooks_file = hooks_path(home)
    cur_cmd = (read(settings).get('statusLine') or {}).get('command', '')
    lang = None
    lang_match = re.search(r'--language\s+(en|zh-CN|zh-TW)\b', cur_cmd)
    if lang_match:
        lang = lang_match.group(1)
    details = '--details' in cur_cmd
    hook = HOOK_NAME in read(hooks_file)

    if source == 'fork':
        if not (source_dir / '.git').exists():
            raise RuntimeError(f'Local source directory is not a git clone of {fork_label}.')
        status_res = subprocess.run(
            ['git', '-C', str(source_dir), 'status', '--porcelain'],
            capture_output=True, text=True, check=True,
        )
        if status_res.stdout.strip() and not force:
            raise RuntimeError('Local repository has uncommitted changes; commit/stash or pass --force.')
        subprocess.run(['git', '-C', str(source_dir), 'pull', '--ff-only', 'origin', fork_branch], check=True)
        install(source_dir, home, language=lang, hook=hook, details=details)
        print('Updated CLI adapter from fork and re-deployed to runtime.')
        return 0

    if not force:
        raise RuntimeError(
            'Upstream ZIP does not include local CLI enhancements (pricing, routing, analytics, Termux fix). '
            'Pass --force to download upstream release into a sibling directory without overwriting local fork.'
        )

    if not zip_asset or not zip_asset.get('browser_download_url'):
        raise RuntimeError('Upstream release does not include a downloadable ZIP asset.')
    ver = tag.lstrip('v')
    if not ver or tag == 'unknown':
        raise RuntimeError('Upstream release tag_name is missing.')

    zip_name = zip_asset.get('name') or f'antigrative-dashboard-{ver}.zip'
    zip_dest = source_dir.parent / zip_name
    try:
        _download_file(zip_asset['browser_download_url'], zip_dest)
    except (OSError, urllib.error.URLError) as error:
        raise RuntimeError(f'Failed to download upstream ZIP: {error}') from error

    expected_hashes = []
    if sha_asset and sha_asset.get('browser_download_url'):
        sha_name = sha_asset.get('name') or f'{zip_name}.sha256'
        sha_dest = source_dir.parent / sha_name
        try:
            _download_file(sha_asset['browser_download_url'], sha_dest)
        except (OSError, urllib.error.URLError) as error:
            raise RuntimeError(f'Failed to download upstream SHA256 file: {error}') from error
        tokens = sha_dest.read_text(encoding='utf-8').strip().split()
        if tokens:
            expected_hashes.append(tokens[0].lower())

    asset_digest = zip_asset.get('digest')
    if isinstance(asset_digest, str) and asset_digest.strip():
        digest_hex = asset_digest.split(':', 1)[-1].strip().lower()
        if digest_hex:
            expected_hashes.append(digest_hex)

    if not expected_hashes:
        raise RuntimeError('Upstream release did not provide a SHA256 checksum; refusing to extract.')

    actual_sha = hashlib.sha256(zip_dest.read_bytes()).hexdigest().lower()
    if any(expected != actual_sha for expected in expected_hashes):
        raise RuntimeError(
            f'SHA256 verification failed for {zip_dest.name}: expected {expected_hashes[0]}, got {actual_sha}.'
        )

    extract_dir = source_dir.parent / f'antigrative-dashboard-{ver}'
    if extract_dir.resolve() == source_dir.resolve():
        raise RuntimeError(f'Refusing to extract upstream release over active source directory: {display_path(extract_dir)}')

    extract_dir.mkdir(parents=True, exist_ok=True)
    extract_root = extract_dir.resolve()
    with zipfile.ZipFile(zip_dest, 'r') as archive:
        for member in archive.infolist():
            member_path = (extract_root / member.filename).resolve()
            if member_path != extract_root and extract_root not in member_path.parents:
                raise RuntimeError(f'Refusing unsafe path in upstream ZIP: {member.filename}')
        archive.extractall(extract_root)

    print(f'Extracted upstream release {tag} to: {display_path(extract_dir)}')
    return 0
