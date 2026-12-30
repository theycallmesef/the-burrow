// The exit status of scripts/agent-loop/run.sh is its contract with loop.sh (docs/agent-loop.md).
// Runs the real scripts with stand-ins for git, gh, jq, claude, podman and pkill first on PATH, so
// no network, repository or session is touched. The stand-ins walk issue #7 to a shipped PR #9.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPTS = join(import.meta.dir, '..', 'scripts', 'agent-loop');

// Every stand-in first checks its own command line against the glob $FAIL_ON, and exits $FAIL_RC on a match.
const STUBS: Record<string, string> = {
  git: `case "$*" in
    *--show-toplevel) echo "$STUB_ROOT" ;;
    *--git-common-dir) echo "$STUB_ROOT/.git" ;;
    'rev-parse '* | commit-tree*) echo abc123 ;;
    show-ref* | ls-remote*) exit 2 ;;
    'worktree add '*) mkdir -p "$6" ;;
    *rev-list*) echo 1 ;;
  esac`,
  gh: `case "$*" in
    *.sub_issues_summary*) echo 0 ;;
    'issue view '*) echo 'A title' ;;
  esac`,
  jq: `case "$*" in
    '-r --arg n '*) ;;
    '-r --arg kind '*) echo "$STUB_QUEUE" ;;
    *implement.jsonl) echo 'AGENT-RESULT: implemented #7' ;;
    *review.jsonl) echo 'AGENT-RESULT: reviewed #7' ;;
    *ship.jsonl) echo 'AGENT-RESULT: shipped #7 PR#9' ;;
    length) echo 1 ;;
    '-c --arg b '*) echo '{}' ;;
    '-r .number') echo 9 ;;
    '-r .url') echo https://example.test/pull/9 ;;
  esac`,
  claude: `cat >/dev/null
  if [ -n "\${STUB_HANG:-}" ]; then : >"$STUB_ROOT/in-stage"; exec sleep 30; fi`,
  podman: '',
  pkill: '',
};

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-loop-'));
  mkdirSync(join(root, 'bin'));
  for (const [name, body] of Object.entries(STUBS)) {
    const file = join(root, 'bin', name);
    writeFileSync(file, `#!/bin/sh\ncase "${name} $*" in \${FAIL_ON:-none}) exit "$FAIL_RC" ;; esac\n${body}\n`);
    chmodSync(file, 0o755);
  }
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function start(script: string, args: string[], env: Record<string, string>) {
  return Bun.spawn(['sh', join(SCRIPTS, script), ...args], {
    cwd: root,
    env: { PATH: `${join(root, 'bin')}:${process.env.PATH}`, STUB_ROOT: root, STUB_QUEUE: '7', ...env },
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });
}

async function run(script: string, env: Record<string, string> = {}, args: string[] = []) {
  const child = start(script, args, env);
  const stderr = await new Response(child.stderr).text();
  return { code: await child.exited, stderr };
}

function runLogs(): string[] {
  const runs = join(root, '.scratch', 'agent-runs');
  return readdirSync(runs)
    .filter((name) => name.startsWith('7-'))
    .map((name) => readFileSync(join(runs, name, 'run.log'), 'utf8'));
}

test('an undocumented status exits 4, with the original in run.log', async () => {
  const { code } = await run('run.sh', { FAIL_ON: 'git *rev-list*', FAIL_RC: '128' });
  expect(code).toBe(4);
  expect(runLogs().join()).toContain('undocumented exit status 128');
});

test('an undocumented status before an issue is picked exits 4, with the original on stderr', async () => {
  for (const FAIL_ON of ['git *--show-toplevel', 'jq *kind*']) {
    const { code, stderr } = await run('run.sh', { FAIL_ON, FAIL_RC: '128' });
    expect(code).toBe(4);
    expect(stderr).toContain('undocumented exit status 128');
  }
});

test('loop.sh retries an undocumented status as an infrastructure failure', async () => {
  const { code, stderr } = await run('loop.sh', { FAIL_ON: 'git *rev-list*', FAIL_RC: '128', AGENT_INFRA_RETRY_SECS: '0' });
  expect(code).toBe(4);
  expect(stderr).toContain('infrastructure failure (2 in a row); retrying');
  expect(runLogs()).toHaveLength(3);
});

test('documented statuses pass through unchanged', async () => {
  expect((await run('run.sh')).code).toBe(0);
  expect((await run('run.sh', { FAIL_ON: 'git worktree add*', FAIL_RC: '128' })).code).toBe(1);
  expect((await run('run.sh', {}, ['nonsense'])).code).toBe(2);
  expect((await run('run.sh', { STUB_QUEUE: '' })).code).toBe(3);
  expect((await run('run.sh', { FAIL_ON: 'git fetch*', FAIL_RC: '128' })).code).toBe(4);
  for (const log of runLogs()) expect(log).not.toContain('undocumented');
});

test('an interrupt mid-stage still exits 130', async () => {
  const child = start('run.sh', [], { STUB_HANG: '1' });
  const deadline = Date.now() + 4000;
  while (!existsSync(join(root, 'in-stage')) && Date.now() < deadline) await Bun.sleep(20);
  expect(existsSync(join(root, 'in-stage'))).toBe(true);
  child.kill('SIGTERM');
  expect(await child.exited).toBe(130);
});
