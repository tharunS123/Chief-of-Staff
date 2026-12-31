import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  applyAntigravityRecord,
  createTailState,
  readJsonlIncremental,
} from '../parsers/antigravity.mjs';
import { buildSnapshot, createEventRingBuffer } from '../parsers/builder.mjs';
import { applyClaudeRecord, discoverClaudeLogs } from '../parsers/claude.mjs';
import { loadAgentManifests, parseFrontmatter } from '../parsers/frontmatter.mjs';
import { createGitReader } from '../parsers/git.mjs';
import { createSessionDraft } from '../parsers/ledger.mjs';

const tempDirs = [];

async function makeTempDir(prefix) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('frontmatter.mjs', () => {
  it('parses valid frontmatter and rejects malformed frontmatter', () => {
    const valid = `---\nname: systems-architect\ndescription: Designs systems.\ndisallowedTools: NotebookEdit, Bash\ncolor: orange\n---\n# Body`;
    const fm = parseFrontmatter(valid);
    assert.equal(fm.name, 'systems-architect');
    assert.equal(fm.color, 'orange');
    assert.equal(fm.disallowedTools, 'NotebookEdit, Bash');

    assert.equal(parseFrontmatter('# No frontmatter'), null);
    assert.equal(parseFrontmatter('---\nname: broken\n'), null);
  });

  it('applies precedence bundled < user < .agents/agents < .claude/agents and skips _ files', async () => {
    const repo = await makeTempDir('cos-repo-');
    const home = await makeTempDir('cos-home-');

    await fs.mkdir(path.join(repo, 'agents'), { recursive: true });
    await fs.mkdir(path.join(home, '.claude', 'agents'), { recursive: true });
    await fs.mkdir(path.join(repo, '.agents', 'agents'), { recursive: true });
    await fs.mkdir(path.join(repo, '.claude', 'agents'), { recursive: true });

    await fs.writeFile(
      path.join(repo, 'agents', '_template.md'),
      '---\nname: should-skip\ncolor: red\n---\n',
    );
    await fs.writeFile(
      path.join(repo, 'agents', 'notes.txt'),
      'not markdown',
    );
    await fs.writeFile(
      path.join(repo, 'agents', 'chief-of-staff.md'),
      '---\nname: chief-of-staff\ndescription: Hub\ndisallowedTools: Write, Edit\ncolor: purple\n---\n',
    );
    await fs.writeFile(
      path.join(repo, 'agents', 'alpha.md'),
      '---\nname: alpha\ndescription: Bundled alpha\ncolor: cyan\n---\n',
    );
    await fs.writeFile(
      path.join(repo, 'agents', 'malformed.md'),
      '# missing frontmatter',
    );
    await fs.writeFile(
      path.join(home, '.claude', 'agents', 'alpha.md'),
      '---\nname: alpha\ndescription: User alpha\ncolor: yellow\n---\n',
    );
    await fs.writeFile(
      path.join(home, '.claude', 'agents', 'beta.md'),
      '---\nname: beta\ndescription: User beta\ncolor: unknown-color\n---\n',
    );
    await fs.writeFile(
      path.join(repo, '.agents', 'agents', 'alpha.md'),
      '---\nname: alpha\ndescription: Lower project alpha\ncolor: green\n---\n',
    );
    await fs.writeFile(
      path.join(repo, '.claude', 'agents', 'alpha.md'),
      '---\nname: alpha\ndescription: Higher project alpha\ncolor: blue\n---\n',
    );

    const res = await loadAgentManifests({ watchedRepo: repo, homeDir: home });
    assert.equal(res.status, 'ok');
    assert.ok(res.warnings.some((w) => w.includes('malformed.md')));
    assert.ok(!res.agents.some((a) => a.name === 'should-skip'));

    assert.equal(res.agents[0].name, 'chief-of-staff');
    assert.equal(res.agents[0].isHub, true);
    assert.equal(res.agents[0].sectorIndex, 0);

    const alpha = res.agents.find((a) => a.name === 'alpha');
    assert.equal(alpha.description, 'Higher project alpha');
    assert.equal(alpha.color, 'blue');
    assert.equal(alpha.tier, 'project');
    assert.equal(alpha.sectorIndex, 1);

    const beta = res.agents.find((a) => a.name === 'beta');
    assert.equal(beta.color, 'slate');
    assert.equal(beta.tier, 'user');
    assert.equal(beta.sectorIndex, 2);
  });
});

describe('antigravity.mjs incremental JSONL tailing & tool mapping', () => {
  it('handles partial lines, malformed JSONL lines, and truncation reset', async () => {
    const dir = await makeTempDir('cos-tail-');
    const file = path.join(dir, 'transcript.jsonl');
    const state = createTailState(file);

    // First write: valid line + malformed line + partial trailing line (no newline)
    await fs.writeFile(
      file,
      '{"type":"USER_INPUT","content":"hello"}\n{broken json\n{"type":"PLANNER_RESPONSE"',
    );
    const r1 = await readJsonlIncremental(state);
    assert.equal(r1.ok, true);
    assert.equal(r1.reset, false);
    assert.equal(r1.records.length, 1);
    assert.equal(r1.skippedLines, 1);

    // Complete the partial line
    await fs.appendFile(file, ',"content":"done"}\n');
    const r2 = await readJsonlIncremental(state);
    assert.equal(r2.ok, true);
    assert.equal(r2.reset, false);
    assert.equal(r2.records.length, 1);
    assert.equal(r2.records[0].type, 'PLANNER_RESPONSE');
    assert.equal(r2.skippedLines, 0);

    // Truncate file to smaller size -> reset
    await fs.writeFile(file, '{"type":"USER_INPUT","content":"restarted"}\n');
    const r3 = await readJsonlIncremental(state);
    assert.equal(r3.ok, true);
    assert.equal(r3.reset, true);
    assert.equal(r3.records.length, 1);
    assert.equal(r3.records[0].content, 'restarted');
  });

  it('maps invoke_subagent, QUESTIONS, REPORT BACK, send_back, and escalation of an agent still blocked in round 2', () => {
    const draft = createSessionDraft({
      id: 'ag-test0001',
      source: 'antigravity',
      filePath: '/tmp/transcript.jsonl',
      mtimeMs: Date.parse('2026-12-31T01:00:00Z'),
    });

    // 1. invoke_subagent
    const e1 = applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:01Z',
      tool_calls: [
        {
          name: 'invoke_subagent',
          args: {
            Name: 'watcher-engineer',
            agentId: 'sub-111',
            Prompt: 'GOAL: Build live watcher.\nCREATE:\n- `dashboard/server/server.mjs`\nDONE WHEN:\n1. Unit tests pass\nCONSTRAINTS:\n- Read-only\nIF BLOCKED: Return QUESTIONS block.',
          },
        },
      ],
    });
    assert.equal(draft.tasks.length, 1);
    assert.equal(draft.tasks[0].agentName, 'watcher-engineer');
    assert.equal(draft.tasks[0].deliverables[0], 'dashboard/server/server.mjs');
    assert.equal(draft.tasks[0].status, 'working');
    assert.equal(e1[0].kind, 'agent_dispatched');

    // 2. QUESTIONS block -> blocked
    const e2 = applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:05Z',
      tool_calls: [
        {
          name: 'send_message',
          args: {
            Recipient: 'parent',
            Message: 'QUESTIONS:\n- Which port should be default?',
          },
        },
      ],
    });
    assert.equal(draft.tasks[0].status, 'blocked');
    assert.equal(draft.phase, 'questions');
    assert.ok(draft.tasks[0].blockedQuestion.includes('Which port'));
    assert.equal(e2[0].kind, 'question_raised');

    // 3. REPORT BACK (STATUS: done)
    const e3 = applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:10Z',
      tool_calls: [
        {
          name: 'send_message',
          args: {
            Recipient: 'parent',
            Message: 'REPORT BACK\nSTATUS: done\nCREATED / CHANGED:\n- dashboard/server/server.mjs\nHOW TO VERIFY: node --test\nASSUMPTIONS:\n- Node 20+\nQUESTIONS:\n- None\nPROPOSED DELETIONS:\n- None',
          },
        },
      ],
    });
    assert.equal(draft.tasks[0].status, 'done');
    assert.equal(draft.tasks[0].reportBack.status, 'done');
    assert.equal(draft.tasks[0].reportBack.howToVerify, 'node --test');
    assert.equal(draft.tasks[0].brief.doneWhen[0].state, 'pass');
    assert.equal(e3[0].kind, 'report_received');

    // 4. First corrective send_back -> round 1, working
    const e4 = applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:15Z',
      tool_calls: [
        {
          name: 'send_message',
          args: {
            Recipient: 'sub-111',
            Message: 'Please fix the missing Host header check; failing check on 403.',
          },
        },
      ],
    });
    assert.equal(draft.tasks[0].round, 1);
    assert.equal(draft.tasks[0].escalated, false);
    assert.equal(draft.tasks[0].status, 'working');
    assert.equal(e4[0].kind, 'send_back');

    // 5. A message to an agent that is still working joins its round
    applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:17Z',
      tool_calls: [{ name: 'send_message', args: { Recipient: 'sub-111', Message: 'Please fix the port too.' } }],
    });
    assert.equal(draft.tasks[0].round, 1);
    applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:18Z',
      tool_calls: [{ name: 'send_message', args: { Recipient: 'parent', Message: 'STATUS: partial' } }],
    });

    // 6. Second send_back -> round 2, which is work in progress until the agent comes back blocked
    const e5 = applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:20Z',
      tool_calls: [
        {
          name: 'send_message',
          args: {
            Recipient: 'sub-111',
            Message: 'Still failing Host header check on IPv6 loopback; please fix.',
          },
        },
      ],
    });
    assert.equal(draft.tasks[0].round, 2);
    assert.equal(draft.tasks[0].escalated, false);
    assert.equal(draft.tasks[0].status, 'working');
    assert.equal(e5[0].kind, 'send_back');
    applyAntigravityRecord(draft, {
      created_at: '2026-12-31T01:00:25Z',
      tool_calls: [{ name: 'send_message', args: { Recipient: 'parent', Message: 'STATUS: blocked\nQUESTIONS:\n- Is IPv6 required?' } }],
    });
    assert.equal(draft.tasks[0].escalated, true);
    assert.equal(draft.tasks[0].status, 'blocked');

    // 7. Verify builder reconciles unknown agentName with tier: 'other', color: 'slate'
    const snapshot = buildSnapshot({
      draft,
      manifestAgents: [],
      watchedRepo: '/tmp/repo',
      revision: 5,
    });
    assert.equal(snapshot.agents[0].name, 'chief-of-staff');
    assert.equal(snapshot.agents[0].sectorIndex, 0);
    const synthesized = snapshot.agents.find((a) => a.name === 'watcher-engineer');
    assert.ok(synthesized);
    assert.equal(synthesized.tier, 'other');
    assert.equal(synthesized.color, 'slate');
    assert.equal(snapshot.counts.blocked, 1);
    assert.equal(snapshot.counts.working, 0);
  });

  it('caps event ring buffer at 100 entries and supports resume lookup', () => {
    const ring = createEventRingBuffer(100);
    for (let i = 1; i <= 120; i += 1) {
      ring.push({ kind: 'task_updated', phase: 'delegate', timestamp: '2026-12-31T00:00:00Z', summary: `evt ${i}` }, 's1');
    }
    assert.equal(ring.getAll().length, 100);
    assert.equal(ring.getAll()[0].seq, 21);
    assert.equal(ring.getLastSeq(), 120);

    const okResume = ring.getSince(115);
    assert.equal(okResume.needsSnapshot, false);
    assert.equal(okResume.events.length, 5);
    assert.equal(okResume.events[0].seq, 116);

    const staleResume = ring.getSince(5);
    assert.equal(staleResume.needsSnapshot, true);
  });
});

describe('claude.mjs & git.mjs', () => {
  it('returns missing silently when ~/.claude/projects does not exist', async () => {
    const home = await makeTempDir('cos-empty-home-');
    const res = await discoverClaudeLogs({ homeDir: home });
    assert.equal(res.status, 'missing');
    assert.deepEqual(res.files, []);
  });

  it('parses Claude Code tool_use blocks best-effort and ignores unknown shapes', () => {
    const draft = createSessionDraft({
      id: 'cc-abcdef12',
      source: 'claude',
      filePath: '/tmp/claude.jsonl',
    });
    assert.deepEqual(applyClaudeRecord(draft, { type: 'system', unknown: true }), []);
    const events = applyClaudeRecord(draft, {
      type: 'assistant',
      timestamp: '2026-12-31T02:00:00Z',
      message: {
        content: [
          {
            type: 'tool_use',
            name: 'Task',
            input: { name: 'ux-designer', description: 'Draft flows', prompt: 'GOAL: Draft onboarding UX.' },
          },
          {
            type: 'tool_use',
            name: 'AskUserQuestion',
            input: { question: 'Target macOS version?' },
          },
        ],
      },
    });
    assert.equal(draft.tasks.length, 1);
    assert.equal(draft.tasks[0].agentName, 'ux-designer');
    assert.equal(draft.clarifyingQuestions[0], 'Target macOS version?');
    assert.deepEqual(events.map((e) => e.kind), ['agent_dispatched', 'question_raised', 'phase_changed']);
  });

  it('returns unavailable git summary for a non-git directory', async () => {
    const nonGit = await makeTempDir('cos-nogit-');
    const reader = createGitReader({ watchedRepo: nonGit });
    const res = await reader.read();
    assert.equal(res.summary.available, false);
    assert.equal(res.summary.branch, null);
    assert.deepEqual(res.summary.statusShort, []);
    assert.deepEqual(res.summary.recentCommits, []);
  });
});
