"""Black-box tests with fake, separate Linux homes. No network or accounts."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SRC=Path(__file__).resolve().parents[1]

class Portable(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="relay-portable-")
        self.addCleanup(self.tmp.cleanup)
        self.home=Path(self.tmp.name)/"Home with spaces"
        self.exe=self.home/"bin/other/codex"
        self.exe.parent.mkdir(parents=True)
        self.exe.write_text("""#!/bin/sh
case "$*" in
--version) echo codex-cli 1.2.3;;
'resume --help') echo 'resume --remote unix://';;
*) echo "PASSED $CODEX_HOME $*";;
esac
""")
        self.exe.chmod(0o700)
        self.ch=self.home/"custom"
        self.bin=self.home/".local/bin"
        self.env=dict(PATH=str(self.exe.parent)+":/usr/bin:/bin",CODEX_HOME=str(self.ch),
                      HOME=str(self.home),LANG="C.UTF-8")
    def run_cmd(self,*cmd,env=None):
        return subprocess.run(cmd,env=env or self.env,timeout=12,text=True,capture_output=True)
    def action(self,*argv):
        return self.run_cmd(sys.executable,SRC/'install.py',*argv)
    def test_diagnosis_is_redacted_and_read_only(self):
        r=self.action('doctor','--json')
        self.assertEqual(r.returncode,0,r.stderr)
        d=json.loads(r.stdout)
        self.assertEqual(d['cli'],'1.2.3')
        self.assertTrue(d['remote_unix'])
        self.assertFalse(d['socket_ready'])
        self.assertNotIn(str(self.home),r.stdout)
        self.assertFalse(self.bin.exists())
        self.assertFalse(self.ch.exists())
    def test_install_without_pip_reduced_path_and_rollback(self):
        def install():
            r=self.action('install')
            self.assertEqual(r.returncode,0,r.stderr)
            return (self.bin/'codex-sidebar').resolve()
        first=install()
        env=dict(HOME=str(self.home),PATH='/usr/bin:/bin')
        r=self.run_cmd(self.bin/'codex-sidebar','exec','hello',env=env)
        self.assertIn('PASSED '+str(self.ch)+' exec hello',r.stdout)
        missing=self.run_cmd(self.bin/'codex-shared','resume',env=env)
        self.assertNotEqual(missing.returncode,0)
        self.assertNotIn('PASSED',missing.stdout)
        self.assertNotEqual(first,install())
        self.assertEqual(self.action('rollback').returncode,0)
        self.assertEqual(first,(self.bin/'codex-sidebar').resolve())
        self.assertEqual(self.action('disable').returncode,0)
        self.assertFalse(os.path.lexists(self.bin/'codex-sidebar'))
        self.assertFalse(os.path.lexists(self.bin/'codex-shared'))
        self.assertTrue(first.is_file())
    def test_preserve_unrelated_paths(self):
        self.bin.mkdir(parents=True)
        link=self.bin/'codex-shared'
        link.write_text("keep")
        for command in ['install','disable','rollback']:
            self.assertNotEqual(self.action(command).returncode,0)
        self.assertEqual(link.read_text(),'keep')
        self.assertFalse(os.path.lexists(self.bin/'codex-sidebar'))
    def test_unsafe_endpoint_and_unsupported_cli(self):
        self.exe.write_text('#!/bin/sh\necho codex-cli 0.1.0\n')
        self.assertNotEqual(self.action('install').returncode,0)
        self.assertFalse(self.bin.exists())
        self.env['CODEX_HOME']='relative'
        self.assertNotEqual(self.action('install').returncode,0)
    def test_missing_vscode_does_not_partially_install(self):
        self.assertNotEqual(self.action('install','--with-vscode').returncode,0)
        self.assertFalse(self.bin.exists())

if __name__=='__main__': unittest.main()
