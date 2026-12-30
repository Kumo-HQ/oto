"""Tests for the analyzer's package check. No external downloads."""
import runpy
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

checks = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'src-tauri/src/analyzer_check.py'))


class AnalyzerTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / "repair"
        self.addCleanup(sys.path.__setitem__, slice(None), sys.path[:])

    def test_healthy_works_offline(self):
        with patch('subprocess.run') as run:
            checks['check']([], 'unused', self.folder)
            run.assert_not_called()
        self.assertFalse(self.folder.exists())

    def test_cooldown_after_failed_download(self):
        with patch('subprocess.run', side_effect=TimeoutError) as run:
            for code in (1, 2):
                with self.assertRaises(SystemExit) as result:
                    checks['check'](['oto-missing-package==1'], 'unused', self.folder)
                self.assertEqual(result.exception.code, code)
            self.assertEqual(run.call_count, 1)
        self.assertIn('oto-missing-package', (self.folder / 'repair.log').read_text())

    def test_repair_only_targets_missing_packages(self):
        with patch.dict(checks['check'].__globals__, missing=Mock(side_effect=[['certifi==1'], []])), patch('subprocess.run') as run:
            checks['check'](['certifi==1', 'other==1'], 'unused', self.folder)
            cmd = run.call_args.args[0]
            self.assertIn('certifi==1', cmd)
            self.assertNotIn('other==1', cmd)
            self.assertEqual(cmd[cmd.index('--target') + 1], str(self.folder / 'packages'))


if __name__ == '__main__':
    unittest.main()
