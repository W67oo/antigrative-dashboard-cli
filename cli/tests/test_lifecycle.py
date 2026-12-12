import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


def load_module(rel_path, name):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class LifecycleAndPathsTest(unittest.TestCase):
    def test_platform_paths_ignores_empty_xdg_env(self):
        pp = load_module('compat/platform_paths.py', 'pulse_platform_paths')
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            res = pp.platform_paths(platform='linux', home=home, env={'XDG_CONFIG_HOME': '', 'XDG_DATA_HOME': ''})
            self.assertEqual(res['local'], home / '.local' / 'share')
            self.assertEqual(res['profile'], home / '.config' / 'Antigravity')

    def test_regular_allows_symlinked_ancestor_but_rejects_symlink_leaf(self):
        lc = load_module('cli/lifecycle.py', 'pulse_lifecycle')
        with tempfile.TemporaryDirectory() as td:
            real_home = Path(td) / 'real_home'
            real_home.mkdir()
            link_home = Path(td) / 'link_home'
            try:
                link_home.symlink_to(real_home)
            except OSError:
                self.skipTest('Symlinks unsupported in this environment')
            target = link_home / '.gemini' / 'antigravity-cli'
            target.mkdir(parents=True)
            # Ancestor symlink is allowed when the target directory itself is a regular dir.
            lc.regular(target)
            bad_leaf = target / 'bad_link'
            bad_leaf.symlink_to(real_home)
            with self.assertRaises(RuntimeError):
                lc.regular(bad_leaf)

    def test_windows_shim_and_safe_cmd_path_reject_cmd_delimiters(self):
        lc = load_module('cli/lifecycle.py', 'pulse_lifecycle')
        self.assertIsNone(lc.windows_shim('C:\\node!\\node.exe', 'C:\\ok\\dir', 'statusline.mjs'))
        self.assertIsNone(lc.windows_shim('C:\\node.exe', 'C:\\bad,dir', 'statusline.mjs'))
        self.assertIsNone(lc.windows_shim('C:\\node.exe', 'C:\\bad;dir', 'statusline.mjs'))
        self.assertIsNone(lc.windows_shim('C:\\node.exe', 'C:\\bad=dir', 'statusline.mjs'))
        self.assertIsNotNone(lc.windows_shim('C:\\nodejs\\node.exe', 'C:\\Users\\Alice\\dash', 'statusline.mjs', 'zh-CN', details=True))

    def test_install_uninstall_clean_and_install_options_roundtrip(self):
        lc = load_module('cli/lifecycle.py', 'pulse_lifecycle')
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            old_env = os.environ.pop('AG_PULSE_CLI_DATA', None)
            try:
                lc.install(ROOT, home, language='zh-CN', hook=True, details=True)
                _, settings, root, backup = lc.paths(home)
                state = lc.read(backup)
                self.assertEqual(state['installOptions']['language'], 'zh-CN')
                self.assertTrue(state['installOptions']['details'])
                self.assertTrue(state['installOptions']['hook'])
                self.assertTrue((root / 'cli' / 'menu.mjs').is_file())

                # Simulate an obsolete file left from an older version and ensure upgrade prunes it.
                stale_file = root / 'cli' / 'stale_obsolete.mjs'
                stale_file.write_text('x', encoding='utf-8')
                lc.install(ROOT, home, language='zh-TW', hook=True, details=False)
                self.assertFalse(stale_file.exists())

                # clean sweeps root dataDir *.tmp and conversations/*.tmp with age protection
                data_dir = lc.data_path(home)
                (data_dir / 'conversations').mkdir(parents=True, exist_ok=True)
                old_root_tmp = data_dir / 'config.json.1.tmp'
                old_conv_tmp = data_dir / 'conversations' / 'abc.tmp'
                fresh_tmp = data_dir / 'viewport.json.2.tmp'
                for f in (old_root_tmp, old_conv_tmp, fresh_tmp):
                    f.write_text('tmp', encoding='utf-8')
                old_mtime = 1_000_000.0
                os.utime(old_root_tmp, (old_mtime, old_mtime))
                os.utime(old_conv_tmp, (old_mtime, old_mtime))
                removed = lc.clean(home, max_age_seconds=60)
                self.assertEqual(removed, 2)
                self.assertTrue(fresh_tmp.exists())

                lc.uninstall(home)
                self.assertFalse(root.exists())
                self.assertFalse(backup.exists())
            finally:
                if old_env is not None:
                    os.environ['AG_PULSE_CLI_DATA'] = old_env

    def test_manage_config_cli_clean_errors_and_case_insensitive_hide(self):
        with tempfile.TemporaryDirectory() as td:
            env = {**os.environ, 'AG_PULSE_CLI_DATA': td}
            res = subprocess.run(
                [sys.executable, str(ROOT / 'manage.py'), 'config-cli', '--hide', 'NONE', '--theme', 'emerald'],
                capture_output=True, text=True, env=env, check=True,
            )
            parsed = json.loads(res.stdout)
            self.assertEqual(parsed['cliConfig']['hidden'], [])
            self.assertEqual(parsed['cliConfig']['theme'], 'emerald')

            bad = subprocess.run(
                [sys.executable, str(ROOT / 'manage.py'), 'config-cli', '--tz', 'Not/ValidZone'],
                capture_output=True, text=True, env=env,
            )
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn('Invalid timezone', bad.stderr)
            self.assertNotIn('pathToFileURL', bad.stderr)


if __name__ == '__main__':
    unittest.main()
