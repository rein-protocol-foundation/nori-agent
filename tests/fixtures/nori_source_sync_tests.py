"""Real Git source-only updates; no hosted service, account, or message calls."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch

from nori_updater_tests import module


def git(directory, *args):
    result = subprocess.run(['git', '-C', str(directory), *args], capture_output=True, text=True,
                            env={**os.environ, 'GIT_CONFIG_NOSYSTEM': '1'}, timeout=20)
    if result.returncode:
        raise module.UpdateError('fixture_git_failed:' + ' '.join(args))
    return result.stdout.strip()


class LocalHost(module.Host):
    def __init__(self, base, remote):
        self.root, self.state, self.releases = (base / name for name in ('live', 'state', 'releases'))
        self.state.mkdir(); self.releases.mkdir()
        subprocess.run(['git', 'clone', '-q', '--depth=1', remote.as_uri(), str(self.root)], check=True)
        self.remote = remote
        self.config = {'repository': remote.as_uri(), 'preserve': ['runtime'], 'minimumFreeGiB': 0,
                       'reporting': True}
        self.events = []
        (self.root / 'runtime').mkdir()
        (self.root / 'runtime/session').write_text('private session survives')

    def command(self, args, **kwargs):
        self.events.append(list(map(str, args)))
        result = subprocess.run(args, cwd=kwargs.get('cwd'), capture_output=True, text=True, timeout=20)
        if result.returncode:
            raise module.UpdateError('fixture_command_failed')
        return result.stdout.strip()

    def latest(self):
        return git(self.remote, 'rev-parse', 'HEAD')

    def active(self):
        self.events.append('active')

    def health(self):
        self.events.append('health')

    def build(self, *args):
        self.events.append('build')
        raise module.UpdateError('fixture_runtime_build')

    def stop(self):
        raise AssertionError('documentation sync must not stop services')

    def start(self):
        raise AssertionError('documentation sync must not start services')


class SourceSyncFixture(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(); self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve(); self.remote = self.base / 'remote'; self.remote.mkdir()
        git(self.remote, 'init', '-q', '-b', 'main')
        git(self.remote, 'config', 'user.email', 'fixture@example.invalid')
        git(self.remote, 'config', 'user.name', 'Fixture')
        self.commit({'.gitignore': 'runtime/\n', 'README.md': 'old docs\n',
                     'docs/guide.md': 'guide\n', 'scripts/runtime.py': 'old runtime\n'})
        self.old = git(self.remote, 'rev-parse', 'HEAD')
        self.host = LocalHost(self.base, self.remote)
        self.updater = module.Updater(self.host)
        self.stdout = io.StringIO()
        self.output = contextlib.redirect_stdout(self.stdout); self.output.__enter__()
        self.addCleanup(self.output.__exit__, None, None, None)

    def commit(self, files):
        for name, content in files.items():
            p = self.remote / name; p.parent.mkdir(parents=True, exist_ok=True)
            if content is None:
                p.unlink()
            else:
                p.write_text(content)
        git(self.remote, 'add', '-A'); git(self.remote, 'commit', '-qm', 'fixture update')
        return git(self.remote, 'rev-parse', 'HEAD')


class SourceSyncTests(SourceSyncFixture):
    def test_real_shallow_clone_syncs_docs_without_build_restart_or_report(self):
        target = self.commit({'README.md': 'new docs\n', 'docs/new guide.md': 'new\n'})
        before = (self.host.root / 'scripts/runtime.py').stat()
        manifest = {'identity': {'synthetic': True}, 'fingerprint': 'unchanged'}
        module.atomic_json(self.host.artifact_record(self.old), manifest)
        self.updater.run()
        self.assertEqual(self.host.revision(self.host.root), target)
        self.assertEqual((self.host.root / 'README.md').read_text(), 'new docs\n')
        self.assertEqual((self.host.root / 'scripts/runtime.py').stat().st_ino, before.st_ino)
        self.assertEqual((self.host.root / 'runtime/session').read_text(), 'private session survives')
        status = module.read_json(self.updater.status)
        self.assertEqual(status['state'], 'source_synced'); self.assertEqual(status['runtimeRevision'], self.old)
        self.assertEqual(module.read_json(self.host.artifact_record(target)), manifest)
        self.assertFalse(self.updater.journal.exists()); self.assertFalse((self.host.state / 'reports').exists())
        self.assertNotIn('build', self.host.events)
        self.assertEqual(git(self.host.root, 'status', '--porcelain'), '')
        self.assertTrue(any(isinstance(e, list) and 'core.hooksPath=/dev/null' in e for e in self.host.events))

    def test_two_syncs_and_duplicate_delivery_keep_runtime_revision(self):
        self.commit({'README.md': 'first'}); self.updater.run()
        target = self.commit({'README.md': 'second'}); self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['runtimeRevision'], self.old)
        # Avoid unrelated rollback-budget accounting for this no-op replay.
        with patch.object(self.updater, 'prune_rollbacks'), patch.object(self.updater, 'required_build_bytes', return_value=0):
            self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['state'], 'up_to_date')
        self.assertEqual(module.read_json(self.updater.status)['runtimeRevision'], self.old)
        self.assertEqual(self.host.revision(self.host.root), target)

    def test_docs_merge_after_undeployed_code_change_still_builds(self):
        self.commit({'scripts/runtime.py': 'new runtime'})
        target = self.commit({'README.md': 'later docs'})
        self.assertFalse(self.host.documentation_only(self.old, target))
        # Full updater follows the existing build path even when the last PR was docs.
        with patch.object(self.updater, 'required_build_bytes', return_value=0), patch.object(self.updater, 'check_space'), patch.object(self.updater, 'prune_rollbacks'):
            with self.assertRaisesRegex(module.UpdateError, 'fixture_runtime_build'):
                self.updater.run()
        self.assertIn('build', self.host.events)
        self.assertEqual(self.host.revision(self.host.root), self.old)

    def test_workspace_markdown_always_requires_deployment(self):
        for name in ('workspace/AGENTS.md', 'workspace/skills/example/SKILL.md', 'AGENTS.md', 'config/example.md'):
            with self.subTest(name=name):
                target = self.commit({name: 'runtime instructions'})
                self.assertFalse(self.host.documentation_only(self.old, target))

    def test_docs_rename_to_runtime_is_not_source_only(self):
        git(self.remote, 'mv', 'docs/guide.md', 'scripts/guide.md')
        git(self.remote, 'commit', '-qm', 'rename')
        self.assertFalse(self.host.documentation_only(self.old, self.host.latest()))

    def test_docs_rename_delete_and_spaces_are_supported(self):
        git(self.remote, 'mv', 'docs/guide.md', 'docs/new name.md')
        target = self.commit({'README.md': None})
        self.updater.run()
        self.assertEqual(self.host.revision(self.host.root), target)
        self.assertFalse((self.host.root / 'README.md').exists())
        self.assertTrue((self.host.root / 'docs/new name.md').exists())

    def test_symlink_and_executable_docs_require_deployment(self):
        p = self.remote / 'docs/guide.md'; p.unlink(); p.symlink_to('../scripts/runtime.py')
        git(self.remote, 'add', '-A'); git(self.remote, 'commit', '-qm', 'symlink')
        self.assertFalse(self.host.documentation_only(self.old, self.host.latest()))
        p.unlink(); p.write_text('executable doc'); p.chmod(0o755)
        git(self.remote, 'add', '-A'); git(self.remote, 'commit', '-qm', 'executable')
        self.assertFalse(self.host.documentation_only(self.old, self.host.latest()))

    def test_dirty_checkout_keeps_local_edit_and_defers(self):
        self.commit({'README.md': 'remote update'})
        (self.host.root / 'README.md').write_text('local edit')
        with self.assertRaisesRegex(module.UpdateError, 'checkout_has_local_changes'):
            self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['state'], 'deferred')
        self.assertEqual((self.host.root / 'README.md').read_text(), 'local edit')
        self.assertEqual(self.host.revision(self.host.root), self.old)

    def test_failed_fetch_is_retryable_and_never_builds(self):
        self.commit({'README.md': 'remote'})
        with patch.object(self.host, 'fetch_source', side_effect=module.SourceFetchError('unavailable')):
            with self.assertRaises(module.SourceFetchError): self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['state'], 'deferred')
        self.assertNotIn('build', self.host.events); self.assertEqual(self.host.revision(self.host.root), self.old)

    def test_superseded_docs_does_not_sync_stale_revision(self):
        target = self.commit({'README.md': 'first'})
        newer = self.commit({'README.md': 'second'})
        with patch.object(self.host, 'latest', side_effect=[target, newer]): self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['state'], 'superseded')
        self.assertEqual(self.host.revision(self.host.root), self.old)

    def test_recovery_before_and_after_git_merge_is_idempotent(self):
        target = self.commit({'README.md': 'new'})
        with patch.object(self.host, 'sync_documentation', side_effect=module.UpdateError('interrupted')):
            with self.assertRaises(module.UpdateError): self.updater.run()
        self.assertTrue(self.updater.journal.exists()); self.assertEqual(self.host.revision(self.host.root), self.old)
        with patch.object(self.host, 'carry_artifacts', side_effect=OSError('interrupted after git')):
            with self.assertRaises(OSError): module.Updater(self.host).recover()
        self.assertEqual(self.host.revision(self.host.root), target); self.assertTrue(self.updater.journal.exists())
        self.assertTrue(module.Updater(self.host).recover())
        self.assertEqual(module.read_json(self.updater.status)['state'], 'source_synced')
        self.assertFalse(self.updater.journal.exists()); self.assertFalse((self.host.state / 'reports').exists())

    def test_recovery_never_resets_concurrent_local_changes(self):
        self.commit({'README.md': 'new'})
        with patch.object(self.host, 'carry_artifacts', side_effect=OSError('interrupted')):
            with self.assertRaises(OSError): self.updater.run()
        (self.host.root / 'README.md').write_text('concurrent edit')
        with self.assertRaisesRegex(module.UpdateError, 'checkout_has_local_changes'): self.updater.recover()
        self.assertEqual((self.host.root / 'README.md').read_text(), 'concurrent edit')
        self.assertTrue(self.updater.journal.exists())

    def test_recovery_rejects_a_foreign_head_without_reset(self):
        target = self.commit({'README.md': 'new'})
        self.host.documentation_only(self.old, target)
        module.atomic_json(self.updater.journal, {'phase': 'source_sync', 'previousRevision': self.old,
                          'target': 'c' * 40, 'runtimeRevision': self.old})
        git(self.host.root, 'checkout', '--detach', target)
        with self.assertRaisesRegex(module.UpdateError, 'manual_recovery_required'): self.updater.recover()
        self.assertEqual(self.host.revision(self.host.root), target)

    def test_preserved_documentation_is_not_overwritten(self):
        target = self.commit({'docs/guide.md': 'new'})
        self.host.config['preserve'].append('docs/guide.md')
        self.assertFalse(self.host.documentation_only(self.old, target))

    def test_non_fast_forward_docs_fall_back_to_deploy(self):
        first = self.commit({'README.md': 'first'}); self.updater.run()
        git(self.remote, 'reset', '--hard', self.old)
        second = self.commit({'README.md': 'different history'})
        self.assertFalse(self.host.documentation_only(first, second))

    def test_post_merge_hook_is_not_executed(self):
        marker = self.base / 'hook-ran'
        hook = self.host.root / '.git/hooks/post-merge'
        hook.write_text('#!/bin/sh\ntouch "' + str(marker) + '"\n'); hook.chmod(0o755)
        self.commit({'README.md': 'new'}); self.updater.run()
        self.assertFalse(marker.exists())

    def test_malformed_diff_and_unknown_paths_fail_closed(self):
        for raw in ('broken', ':100644 100644 bad hash M\0docs/a.md\0',
                    ':100644 100644 ' + 'a'*40 + ' ' + 'b'*40 + ' M\0docs/a.py\0'):
            self.assertFalse(module.documentation_diff(raw, []))
        self.assertTrue(module.documentation_diff('', []))
        self.assertFalse(module.documentation_path('docs/../scripts/run.md'))

    def event_directories(self):
        events = self.base / 'events'; events.mkdir()
        (events / 'pending').mkdir(); (events / 'received').mkdir()
        return events

    def test_queue_records_source_sync_and_duplicate_is_idle(self):
        target = self.commit({'README.md': 'new'})
        events = self.event_directories(); name = str(uuid.uuid4()) + '.json'
        (events / 'pending' / name).write_text('{}')
        module.drain_events(self.updater, events)
        receipt = module.read_json(events / 'received' / name)
        self.assertEqual(receipt['outcome'], 'source_synced'); self.assertEqual(receipt['revision'], target)
        self.assertFalse((events / 'pending' / name).exists())
        # Replay after receipt write, or an entirely empty queue, must never poll GitHub.
        (events / 'pending' / name).write_text('{}')
        with patch.object(self.host, 'latest', side_effect=AssertionError('must stay idle')):
            module.drain_events(self.updater, events)
            module.drain_events(self.updater, events)

    def test_queue_keeps_failed_fetch_then_syncs_on_retry(self):
        target = self.commit({'README.md': 'new'})
        events = self.event_directories(); name = str(uuid.uuid4()) + '.json'
        pending = events / 'pending' / name; pending.write_text('{}')
        with patch.object(self.host, 'fetch_source', side_effect=module.SourceFetchError('unavailable')):
            with self.assertRaises(module.SourceFetchError): module.drain_events(self.updater, events)
        self.assertTrue(pending.exists()); self.assertFalse((events / 'received' / name).exists())
        module.drain_events(self.updater, events)
        self.assertFalse(pending.exists()); self.assertEqual(self.host.revision(self.host.root), target)

    def test_later_code_change_builds_after_documentation_sync(self):
        docs = self.commit({'README.md': 'new'}); self.updater.run()
        self.commit({'scripts/runtime.py': 'new runtime'})
        with patch.object(self.updater, 'required_build_bytes', return_value=0), patch.object(self.updater, 'check_space'), patch.object(self.updater, 'prune_rollbacks'):
            with self.assertRaisesRegex(module.UpdateError, 'fixture_runtime_build'): self.updater.run()
        self.assertIn('build', self.host.events)
        self.assertEqual(self.host.revision(self.host.root), docs)
        self.assertEqual(module.read_json(self.updater.status)['runtimeRevision'], self.old)

    def test_empty_commit_updates_source_without_deploy(self):
        git(self.remote, 'commit', '--allow-empty', '-qm', 'metadata only')
        self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['state'], 'source_synced')
        self.assertNotIn('build', self.host.events)

    def test_deferred_second_sync_keeps_original_runtime_revision(self):
        self.commit({'README.md': 'first'}); self.updater.run()
        self.commit({'README.md': 'second'})
        with patch.object(self.host, 'fetch_source', side_effect=module.SourceFetchError('unavailable')):
            with self.assertRaises(module.SourceFetchError): self.updater.run()
        self.updater.run()
        self.assertEqual(module.read_json(self.updater.status)['runtimeRevision'], self.old)


class MergeDecisionTests(SourceSyncFixture):
    """Issue #287: a merge commit is judged by its diff against the deployed revision."""

    def merge(self, files, message='Merge pull request'):
        git(self.remote, 'checkout', '-q', '-b', 'topic')
        self.commit(files)
        git(self.remote, 'checkout', '-q', 'main')
        git(self.remote, 'merge', '-q', '--no-ff', '-m', message, 'topic')
        git(self.remote, 'branch', '-q', '-D', 'topic')
        return git(self.remote, 'rev-parse', 'HEAD')

    def decisions(self):
        lines = [json.loads(line) for line in self.stdout.getvalue().splitlines() if line.startswith('{"decision"')]
        return [line['decision'] for line in lines]

    def run_release(self):
        with patch.object(self.updater, 'required_build_bytes', return_value=0), \
                patch.object(self.updater, 'check_space'), patch.object(self.updater, 'prune_rollbacks'):
            with self.assertRaisesRegex(module.UpdateError, 'fixture_runtime_build'):
                self.updater.run()

    def test_docs_only_merge_commit_syncs_without_build_or_restart(self):
        target = self.merge({'docs/agent/verification/record.md': 'merged record\n', 'README.md': 'docs\n'})
        self.updater.run()  # LocalHost.stop/start raise, so any restart fails this test.
        self.assertEqual(self.host.revision(self.host.root), target)
        self.assertEqual(module.read_json(self.updater.status)['state'], 'source_synced')
        self.assertNotIn('build', self.host.events)
        self.assertFalse((self.host.state / 'reports').exists())
        decision, = self.decisions()
        self.assertEqual((decision['mode'], decision['base'], decision['target'], decision['reason']),
                         ('documentation_sync', self.old, target, 'documentation_only'))

    def test_code_merge_commit_builds_and_logs_blocking_paths(self):
        target = self.merge({'scripts/runtime.py': 'new runtime\n', 'docs/guide.md': 'new guide\n'})
        self.run_release()
        self.assertIn('build', self.host.events)
        self.assertEqual(self.host.revision(self.host.root), self.old)
        decision, = self.decisions()
        self.assertEqual((decision['mode'], decision['base'], decision['target'], decision['reason'], decision['paths']),
                         ('release', self.old, target, 'non_documentation_changes', ['scripts/runtime.py']))
        building, = [json.loads(line) for line in self.stdout.getvalue().splitlines() if '"state": "building"' in line]
        self.assertEqual(building['decision'], {'base': self.old, 'reason': 'non_documentation_changes',
                                                'paths': ['scripts/runtime.py']})

    def test_docs_merge_on_undeployed_code_merge_names_the_code_path(self):
        self.merge({'scripts/runtime.py': 'new runtime\n'})
        target = self.merge({'docs/guide.md': 'later docs\n'})
        self.run_release()
        decision, = self.decisions()
        self.assertEqual((decision['mode'], decision['target'], decision['paths']),
                         ('release', target, ['scripts/runtime.py']))

    def gitlink(self, sha):
        git(self.remote, 'update-index', '--add', '--cacheinfo', f'160000,{sha},vendor/openclaw')
        git(self.remote, 'commit', '-qm', 'pin upstream')
        return git(self.remote, 'rev-parse', 'HEAD')

    def deploy_pinned_checkout(self):
        """Live checkout at an existing upstream pin, configured to hide submodule changes."""
        (self.remote / '.gitmodules').write_text(
            '[submodule "vendor/openclaw"]\n\tpath = vendor/openclaw\n\turl = https://example.invalid/openclaw.git\n\tignore = all\n')
        git(self.remote, 'add', '.gitmodules')
        pinned = self.gitlink('1' * 40)
        git(self.host.root, 'fetch', '-q', self.remote.as_uri(), pinned)
        git(self.host.root, 'checkout', '-q', '--detach', pinned)
        git(self.host.root, 'config', 'diff.ignoreSubmodules', 'all')
        return pinned

    def test_submodule_pointer_merge_builds_even_when_git_ignores_submodules(self):
        pinned = self.deploy_pinned_checkout()
        git(self.remote, 'checkout', '-q', '-b', 'topic')
        self.commit({'docs/guide.md': 'upgrade notes\n'})
        self.gitlink('2' * 40)
        git(self.remote, 'checkout', '-q', 'main')
        git(self.remote, 'merge', '-q', '--no-ff', '-m', 'Upgrade OpenClaw', 'topic')
        target = git(self.remote, 'rev-parse', 'HEAD')
        self.run_release()
        self.assertIn('build', self.host.events)
        self.assertEqual(self.host.revision(self.host.root), pinned)
        decision, = self.decisions()
        self.assertEqual((decision['mode'], decision['base'], decision['target'], decision['paths']),
                         ('release', pinned, target, ['vendor/openclaw']))

    def test_first_submodule_pin_is_not_documentation(self):
        pinned = self.gitlink('1' * 40)
        self.assertEqual(self.host.documentation_check(self.old, pinned)['paths'], ['vendor/openclaw'])

    def test_stale_installed_controller_is_reported_in_status(self):
        deploy = self.host.root / 'deploy'; deploy.mkdir()
        (deploy / 'nori-update.py').write_text('# merged controller that is not installed yet\n')
        self.updater.record('up_to_date', revision=self.old)
        drift = module.read_json(self.updater.status)['controllerDrift']
        self.assertEqual((drift['stale'], drift['action']), (['nori-update.py'], 'reinstall_controller_from_deployed_checkout'))
        (deploy / 'nori-update.py').write_bytes(Path(module.__file__).read_bytes())
        self.updater.record('up_to_date', revision=self.old)
        self.assertNotIn('controllerDrift', module.read_json(self.updater.status))


class ControllerDriftTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(); self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.installed, self.checkout = base / 'opt', base / 'live'
        self.installed.mkdir(); (self.checkout / 'deploy').mkdir(parents=True)
        for name in ('nori-update.py', 'nori_storage.py'):
            for directory in (self.installed, self.checkout / 'deploy'):
                (directory / name).write_text('same ' + name)

    def test_matching_files_and_missing_checkout_report_nothing(self):
        self.assertEqual(module.controller_drift(self.installed, self.checkout), {})
        # Mid-rollback the live root can be absent; that is not drift.
        self.assertEqual(module.controller_drift(self.installed, self.checkout / 'absent'), {})

    def test_required_reporter_absent_everywhere_asks_for_inspection(self):
        self.assertEqual(module.controller_drift(self.installed, self.checkout, reporting=True),
                         {'missing': ['nori-report.py'], 'action': 'inspect_controller_files'})

    def test_fifo_swapped_in_after_lstat_does_not_block(self):
        # lstat sees the regular file; a FIFO replaces it before open. A blocking open
        # would hang, so run in a child process that is killed if it does.
        script = (
            'import os, sys\n'
            'sys.path.insert(0, sys.argv[1]); from nori_updater_tests import module\n'
            'installed, checkout = sys.argv[2], sys.argv[3]\n'
            'regular = os.lstat(os.path.join(installed, "nori_storage.py"))\n'
            'target = os.path.join(checkout, "deploy", "nori_storage.py")\n'
            'os.unlink(target); os.mkfifo(target)\n'
            'real = module.regular_file\n'
            'module.regular_file = lambda path: regular if str(path) == target else real(path)\n'
            'print(module.json.dumps(module.controller_drift(installed, checkout), sort_keys=True))\n')
        result = subprocess.run([sys.executable, '-B', '-c', script, str(Path(__file__).resolve().parent),
                                 str(self.installed), str(self.checkout)],
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout.splitlines()[-1]),
                         {'action': 'inspect_controller_files', 'unreadable': ['nori_storage.py']})

    def test_required_reporter_missing_only_when_reporting_is_enabled(self):
        (self.checkout / 'deploy/nori-report.py').write_text('reporter')
        self.assertEqual(module.controller_drift(self.installed, self.checkout), {})
        self.assertEqual(module.controller_drift(self.installed, self.checkout, reporting=True),
                         {'missing': ['nori-report.py'], 'action': 'reinstall_controller_from_deployed_checkout'})

    def test_symlinked_or_large_checkout_file_is_never_read_whole(self):
        (self.checkout / 'deploy/nori_storage.py').unlink()
        (self.checkout / 'deploy/nori_storage.py').symlink_to('/dev/zero')
        big = self.checkout / 'deploy/nori-update.py'
        with open(big, 'wb') as stream:
            stream.truncate(1 << 40)  # Sparse 1 TiB file: a size check, not a read.
        with patch.object(module, 'read_prefix', side_effect=AssertionError('size mismatch must not read')):
            drift = module.controller_drift(self.installed, self.checkout)
        # One stale file plus an unreadable source: inspect before reinstalling anything.
        self.assertEqual(drift, {'stale': ['nori-update.py'], 'unreadable': ['nori_storage.py'],
                                 'action': 'inspect_controller_files'})

    def test_same_size_comparison_reads_at_most_installed_size_plus_one(self):
        (self.installed / 'nori-update.py').write_text('x' * 10)
        (self.checkout / 'deploy/nori-update.py').write_text('y' * 10)
        limits = []
        real = module.read_prefix
        with patch.object(module, 'read_prefix', side_effect=lambda path, limit: limits.append(limit) or real(path, limit)):
            drift = module.controller_drift(self.installed, self.checkout)
        self.assertEqual(drift['stale'], ['nori-update.py']); self.assertEqual(set(limits[:2]), {11})
        self.assertEqual(module.read_prefix(self.checkout / 'deploy/nori-update.py', 4), b'yyyy')

    def test_unreadable_matching_file_asks_for_inspection_not_reinstall(self):
        with patch.object(module, 'read_prefix', side_effect=PermissionError()):
            drift = module.controller_drift(self.installed, self.checkout)
        self.assertEqual(drift['action'], 'inspect_controller_files')
        self.assertEqual(sorted(drift['unreadable']), ['nori-update.py', 'nori_storage.py'])
