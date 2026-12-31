import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, mock } from 'node:test';
import { createMissionWatcher } from '../watcher.mjs';
import { ag, at, cc, jsonl, makeWorld, REPORT } from './fixtures.mjs';

const cleanups = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()();
});

async function setup() {
  const world = await makeWorld();
  cleanups.push(world.cleanup);
  return world;
}

async function watch(world, options = {}) {
  const watcher = createMissionWatcher({ watchedRepo: world.repo, homeDir: world.home, pollIntervalMs: 0, ...options });
  cleanups.push(() => watcher.close());
  await watcher.ready;
  return watcher;
}

async function until(check, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

async function makeGitRepo(dir, branch, message) {
  await fs.mkdir(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', branch);
  await fs.writeFile(path.join(dir, 'file.txt'), 'x');
  git(dir, 'add', 'file.txt');
  git(dir, 'commit', '-q', '-m', message);
  await fs.writeFile(path.join(dir, `dirty-${branch.replace('/', '-')}.txt`), 'x');
}

describe('which project a session belongs to', () => {
  it('gives each session its own project and branch, and runs git only in the watched repo', async () => {
    const world = await setup();
    const other = path.join(world.home, 'Developer', 'other-app');
    await makeGitRepo(world.repo, 'feat/live', 'Watched commit');
    await makeGitRepo(other, 'really-on-this', 'Other commit');
    await world.claude(world.repo, 'mine', [cc.user(0, 'Mine')], { branch: 'feat/live' });
    await world.claude(other, 'theirs', [cc.user(500, 'Theirs')], { branch: 'feat/from-log' });

    const watcher = await watch(world);
    const { sessions, defaultSessionId } = watcher.getSessions();
    const pickFields = ({ label, repoName, repoPathRedacted, branch, isWatchedRepo }) => ({ label, repoName, repoPathRedacted, branch, isWatchedRepo });
    assert.deepEqual(sessions.map(pickFields), [
      { label: 'Mine', repoName: 'watched-repo', repoPathRedacted: '~/Developer/watched-repo', branch: 'feat/live', isWatchedRepo: true },
      { label: 'Theirs', repoName: 'other-app', repoPathRedacted: '~/Developer/other-app', branch: 'feat/from-log', isWatchedRepo: false },
    ]);
    assert.equal(defaultSessionId, sessions[0].id, 'the watched repo wins even when another project is more recent');
    assert.equal(watcher.resolveDefaultSessionId(), defaultSessionId);

    const mine = watcher.getSnapshot(sessions[0].id).session;
    assert.equal(mine.git.branch, 'feat/live');
    assert.equal(mine.git.recentCommits.length, 1);
    assert.equal(mine.git.statusShort.length, 2); // agents/ and the dirty file

    const theirs = watcher.getSnapshot(sessions[1].id).session;
    assert.equal(theirs.repoName, 'other-app');
    assert.equal(theirs.repoPathRedacted, '~/Developer/other-app');
    assert.deepEqual(theirs.git, { branch: 'feat/from-log', statusShort: [], recentCommits: [], available: false });
  });

  it('keeps the project a session started in, also in sub-folders, worktrees and look-alike folders', async () => {
    const world = await setup();
    const sibling = `${world.repo}-2`;
    const worktree = path.join(world.repo, '.claude', 'worktrees', 'try-it');
    await world.claude(world.repo, 'moved', [cc.user(0, 'Moved'), cc.user(1, 'x', { cwd: '/opt/elsewhere/deep' })]);
    await world.claude(path.join(world.repo, 'dashboard'), 'sub', [cc.user(2, 'Sub-folder')]);
    await world.claude(worktree, 'tree', [cc.user(3, 'Worktree')], { branch: 'try-it' });
    await world.claude(sibling, 'sibling', [cc.user(4, 'Sibling')]);
    await world.claude(world.home, 'home', [cc.user(5, 'Home')], { branch: '' });
    await world.claude(sibling, 'detached', [cc.user(6, 'Detached')], { branch: 'HEAD' });

    const watcher = await watch(world);
    const found = Object.fromEntries(watcher.getSessions().sessions.map((s) => [s.label, [s.repoName, s.isWatchedRepo, s.branch]]));
    assert.deepEqual(found, {
      Moved: ['watched-repo', true, 'main'],
      'Sub-folder': ['watched-repo', true, 'main'],
      Worktree: ['watched-repo', true, 'try-it'],
      Sibling: ['watched-repo-2', false, 'main'],
      Home: ['~', false, null], // The folder name would be the user's name.
      Detached: ['watched-repo-2', false, null],
    });
  });

  it('places Antigravity sessions by the folders their tools use, and says so when it cannot tell', async () => {
    const world = await setup();
    await world.antigravity('aaaaaaaa-0000', [ag.user(0, 'Here'), ag.plan(1, ['read_file', { Path: path.join(world.repo, 'README.md') }])]);
    await world.antigravity('bbbbbbbb-0000', [ag.user(2, 'There'), ag.plan(3, ['run_command', { CommandLine: `cd ${world.home}/Developer/other-app && curl https://example.com/a/b` }])]);
    await world.antigravity('cccccccc-0000', [ag.user(4, 'Nowhere'), ag.plan(5, ['read_file', { Path: path.join(world.home, '.gemini', 'x.md') }])]);

    const watcher = await watch(world);
    const { sessions } = watcher.getSessions();
    assert.deepEqual(sessions.map((s) => [s.label, s.repoName, s.repoPathRedacted, s.isWatchedRepo]), [
      ['Here', 'watched-repo', '~/Developer/watched-repo', true],
      ['Nowhere', 'Unknown project', '', false],
      ['There', 'other-app', '~/Developer/other-app', false],
    ]);
  });
});

describe('which sessions are listed', () => {
  it('does not let a noisy project push this repo out', async () => {
    const world = await setup();
    const noisy = path.join(world.home, 'Developer', 'noisy');
    const old = new Date(Date.parse(at(0)) - 90 * 86_400_000);
    await world.claude(world.repo, 'old', [cc.user(0, 'Old but ours')], { mtime: old });
    for (let i = 0; i < 40; i += 1) await world.claude(noisy, `n${i}`, [cc.user(100 + i, `Noise ${i}`)]);
    await world.antigravity('11111111-old0', [ag.user(0, 'Old Antigravity'), ag.plan(1, ['read_file', { Path: path.join(world.repo, 'a.md') }])], { mtime: old });
    for (let i = 0; i < 60; i += 1) await world.antigravity(`${String(i).padStart(8, '2')}-new`, [ag.user(200 + i, `Noise ${i}`)]);

    const watcher = await watch(world);
    const { sessions, defaultSessionId } = watcher.getSessions();
    assert.deepEqual(sessions.filter((s) => s.isWatchedRepo).map((s) => s.label).sort(), ['Old Antigravity', 'Old but ours']);
    assert.ok(sessions.filter((s) => s.repoName === 'noisy').length <= 3);
    assert.equal(defaultSessionId, sessions[0].id);
    assert.equal(sessions[0].isWatchedRepo, true);
  });

  it('defaults to the most recently active session, not the most recently touched file', async () => {
    const world = await setup();
    await world.claude(world.repo, 'touched', [cc.user(0, 'Touched later')], { mtime: new Date(Date.parse(at(9000))) });
    await world.claude(world.repo, 'active', [cc.user(500, 'Active later')], { mtime: new Date(Date.parse(at(600))) });
    const watcher = await watch(world);
    assert.equal(watcher.getSnapshot().session.label, 'Active later');
  });

  it('falls back to another project when this repo has no sessions', async () => {
    const world = await setup();
    await world.claude(path.join(world.home, 'elsewhere'), 's', [cc.user(0, 'Only one')]);
    const watcher = await watch(world);
    assert.equal(watcher.getSnapshot().session.label, 'Only one');
  });

  it('leaves out agent transcripts, which are tasks and not sessions', async () => {
    const world = await setup();
    const file = await world.claude(world.repo, 'main', [cc.user(0, 'Main')]);
    await fs.mkdir(path.join(file.replace('.jsonl', ''), 'subagents'), { recursive: true });
    await fs.writeFile(path.join(file.replace('.jsonl', ''), 'subagents', 'agent-x1.jsonl'), jsonl([cc.user(5, 'Inner')]));
    await fs.writeFile(path.join(path.dirname(file), 'agent-x2.jsonl'), jsonl([cc.user(5, 'Old-style inner')]));
    await world.antigravity('aaaaaaaa-0000', [ag.user(0, 'Parent'), ag.plan(1, ['invoke_subagent', { TypeName: 'helper', Prompt: 'GOAL: Help.' }]), ag.created(2, 'bbbbbbbb-0000')]);
    await world.antigravity('bbbbbbbb-0000', [ag.message(2, 'aaaaaaaa-0000', 'GOAL: Help.'), ag.plan(30, ['run_command', { CommandLine: 'ls' }])]);

    const watcher = await watch(world);
    assert.deepEqual(watcher.getSessions().sessions.map((s) => s.label).sort(), ['Main', 'Parent']);
    assert.equal(watcher.getHealth().sessionCount, 2);
    assert.equal(watcher.getSnapshot('ag-aaaaaaaa').tasks[0].elapsedMs, 29_000, 'the helper is known to have worked until 30s');
  });
});

describe('live updates', () => {
  it('counts an agent\'s own log as activity without reading it', async () => {
    const world = await setup();
    const file = await world.claude(world.repo, 'main', [
      cc.user(0, 'Go'),
      cc.use(10, 'Agent', { description: 'Work', subagent_type: 'a', prompt: 'GOAL: x' }, 'toolu_1'),
      cc.launched(11, 'toolu_1', 'agent1'),
      cc.use(12, 'Agent', { description: 'Sneaky', subagent_type: 'a', prompt: 'GOAL: x' }, 'toolu_2'),
      cc.result(13, 'toolu_2', 'ok', { isAsync: true, agentId: '../../../outside' }),
      cc.say(14),
    ]);
    const dir = path.join(file.replace('.jsonl', ''), 'subagents');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'agent-agent1.jsonl'), 'not even JSON');
    await fs.utimes(path.join(dir, 'agent-agent1.jsonl'), new Date(at(100)), new Date(at(100)));

    const watcher = await watch(world);
    const snapshot = watcher.getSnapshot();
    assert.equal(snapshot.tasks[0].elapsedMs, 90_000);
    assert.equal(snapshot.tasks[0].updatedAt, at(100));
    assert.equal(snapshot.session.updatedAt, at(100));
    assert.ok(!snapshot.tasks[1].agentId.includes('..'), 'an id that is really a path is not accepted');
  });

  it('sends deltas for task changes and a full snapshot when the session itself changes', async () => {
    const world = await setup();
    const file = await world.claude(world.repo, 'main', [cc.user(0, 'Go')]);
    const watcher = await watch(world);
    const messages = [];
    watcher.subscribe(watcher.resolveDefaultSessionId(), (message) => messages.push(message));

    await fs.appendFile(file, jsonl([cc.use(10, 'Agent', { description: 'Work', subagent_type: 'a', prompt: 'GOAL: x' }, 'toolu_1'), cc.launched(11, 'toolu_1', 'agent1')]));
    await watcher.tick();
    assert.deepEqual(messages.map((m) => m.type), ['snapshot']);
    assert.equal(messages[0].snapshot.session.jobSize, 'small');

    messages.length = 0;
    await fs.appendFile(file, jsonl([cc.handBack(60, 'agent1', REPORT('done')), cc.say(61)]));
    await watcher.tick();
    assert.deepEqual(messages.map((m) => m.event?.kind), ['report_received', 'phase_changed', 'phase_changed']);
    const { payload } = messages[0].event;
    assert.equal(payload.status, 'done');
    assert.equal(payload.elapsedMs, 50_000);
    assert.equal(payload.completedAt, at(60));
    assert.equal(messages[2].event.phase, 'close-out');
  });

  it('sends a snapshot when it finds out which project an Antigravity session belongs to', async () => {
    const world = await setup();
    const file = await world.antigravity('aaaaaaaa-0000', [ag.user(0, 'Hello')]);
    const watcher = await watch(world);
    assert.equal(watcher.getSnapshot().session.repoName, 'Unknown project');
    const messages = [];
    watcher.subscribe(null, (message) => messages.push(message));
    await fs.appendFile(file, jsonl([ag.plan(5, ['read_file', { Path: path.join(world.repo, 'a.md') }])]));
    await watcher.tick();
    assert.equal(messages.at(-1)?.snapshot?.session.repoName, 'watched-repo');
  });

  it('does not spin on a log that turns unreadable half-way', async () => {
    const world = await setup();
    const filler = Array.from({ length: 1000 }, (_, i) => cc.say(20 + i, 'x'.repeat(8000)));
    const file = await world.claude(world.repo, 'long', [cc.user(0, 'Long'), ...filler]);
    const watcher = await watch(world);
    await fs.chmod(file, 0o000);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const readdir = mock.method(fs, 'readdir');
    cleanups.push(() => readdir.mock.restore());
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(readdir.mock.callCount() < 10, `${readdir.mock.callCount()} folder scans in 200 ms`);
    assert.ok(watcher.getSnapshot().warnings.some((w) => w.startsWith('Still reading')), 'and it does not claim to be complete');
  });

  it('reads a long log in bounded chunks, says so meanwhile, and does not wait for the poll', async () => {
    const world = await setup();
    const filler = Array.from({ length: 300 }, (_, i) => cc.say(20 + i, 'x'.repeat(8000)));
    await world.claude(world.repo, 'long', [cc.user(0, 'Long'), ...filler, cc.use(5000, 'Agent', { description: 'Last', subagent_type: 'a', prompt: 'x' })]);
    const watcher = await watch(world);
    const early = watcher.getSnapshot();
    assert.equal(early.tasks.length, 0, 'one tick reads at most 512 KiB');
    assert.ok(early.warnings.some((w) => w.startsWith('Still reading')));

    await until(() => watcher.getSnapshot().tasks.length === 1);
    assert.ok(!watcher.getSnapshot().warnings.some((w) => w.startsWith('Still reading')));
  });
});
