// Synthetic log records in the shapes Claude Code and Antigravity write. Nothing here is copied from a real log.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyAntigravityRecord } from '../parsers/antigravity.mjs';
import { applyClaudeRecord } from '../parsers/claude.mjs';
import { createSessionDraft } from '../parsers/ledger.mjs';
import { encodeProjectFolder } from '../parsers/project.mjs';

export const HOME = '/Users/testuser';
export const T0 = Date.parse('2026-01-05T10:00:00.000Z');
/** Timestamp `seconds` after the start of the synthetic session. */
export const at = (seconds) => new Date(T0 + seconds * 1000).toISOString();

export const REPORT = (status, extra = '') => `STATUS: ${status}\nCREATED / CHANGED:\n- \`src/widget.ts\`\nHOW TO VERIFY: npm test\nASSUMPTIONS:\n- Node 20\n${extra}PROPOSED DELETIONS: none`;

let nextId = 0;
const base = (seconds, extra) => ({ timestamp: at(seconds), isSidechain: false, ...extra });

export const cc = {
  user: (seconds, content, extra = {}) => base(seconds, { type: 'user', message: { role: 'user', content }, ...extra }),
  use: (seconds, name, input, id = `toolu_${(nextId += 1)}`) => base(seconds, {
    type: 'assistant',
    message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] },
  }),
  say: (seconds, text = 'All done.') => base(seconds, {
    type: 'assistant',
    message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] },
  }),
  result: (seconds, id, text, toolUseResult, extra = {}) => base(seconds, {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], ...extra }] },
    toolUseResult,
  }),
  launched: (seconds, id, agentId) => cc.result(
    seconds,
    id,
    `Async agent launched successfully.\nagentId: ${agentId} (internal ID)`,
    { isAsync: true, status: 'async_launched', agentId },
  ),
  notice: (seconds, { agentId, callId, status = 'completed', durationMs, result, summary = `Agent "x" ${status}` }) => base(seconds, {
    type: 'queue-operation',
    operation: 'enqueue',
    content: [
      '<task-notification>',
      `<task-id>${agentId}</task-id>`,
      `<tool-use-id>${callId}</tool-use-id>`,
      `<status>${status}</status>`,
      `<summary>${summary}</summary>`,
      `<result>${result ?? `This agent's report was delivered to you as a message from "${agentId}" (its SubagentHandback call).`}</result>`,
      ...(durationMs === undefined ? [] : [`<usage><tool_uses>3</tool_uses><duration_ms>${durationMs}</duration_ms></usage>`]),
      '</task-notification>',
    ].join('\n'),
  }),
  handBack: (seconds, agentId, report) => base(seconds, {
    type: 'user',
    isMeta: true,
    origin: { kind: 'peer', from: agentId, handback: true, handbackReportText: report },
    message: { role: 'user', content: `Another session sent a message:\n<agent-message from="${agentId}">\n[Subagent hand-back] The report follows:\n  ${report.replace(/\n/g, '\n  ')}\n</agent-message>` },
  }),
};

export function claudeDraft(records = [], { folder = null, id = 'cc-test0001' } = {}) {
  const draft = createSessionDraft({ id, source: 'claude', mtimeMs: T0, project: { folder } });
  feedClaude(draft, records);
  return draft;
}

export function feedClaude(draft, records) {
  return records.flatMap((record) => applyClaudeRecord(draft, record, { homeDir: HOME }));
}

/** One launched background agent, ready for whatever happens next. */
export function withBackgroundAgent({ prompt = 'GOAL: Build the widget.\nDONE WHEN:\n- Tests pass', agentId = 'agent00000000001', callId = 'toolu_launch' } = {}) {
  const draft = claudeDraft([
    cc.user(0, 'Build a widget'),
    cc.use(10, 'Agent', { description: 'Build widget', subagent_type: 'frontend-developer', prompt }, callId),
    cc.launched(11, callId, agentId),
    cc.say(12, 'Waiting for the agent.'),
  ]);
  return { draft, task: draft.tasks[0], agentId, callId };
}

export const ag = {
  user: (seconds, text) => ({ type: 'USER_INPUT', status: 'DONE', created_at: at(seconds), content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: noon.\n</ADDITIONAL_METADATA>` }),
  // Antigravity logs each argument as JSON text.
  plan: (seconds, ...calls) => ({
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: at(seconds),
    ...(calls.length > 0
      ? { tool_calls: calls.map(([name, args]) => ({ name, args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, JSON.stringify(v)])) })) }
      : { content: 'Finished.' }),
  }),
  result: (seconds, content, status = 'DONE') => ({ type: 'GENERIC', status, created_at: at(seconds), content }),
  created: (seconds, conversationId) => ag.result(seconds, `Created At: x\nCreated the following subagent:\n{\n  "conversationId":  "${conversationId}"\n}`),
  message: (seconds, sender, body) => ({
    type: 'SYSTEM_MESSAGE',
    status: 'DONE',
    created_at: at(seconds),
    content: `The following is a <SYSTEM_MESSAGE> not actually sent by the user.\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=${at(seconds)} sender=${sender} priority=MESSAGE_PRIORITY_HIGH content=${body}\n</SYSTEM_MESSAGE>`,
  }),
};

export function agDraft(records = [], id = 'ag-test0001') {
  const draft = createSessionDraft({ id, source: 'antigravity', mtimeMs: T0 });
  feedAg(draft, records);
  return draft;
}

export function feedAg(draft, records) {
  return records.flatMap((record) => applyAntigravityRecord(draft, record, { homeDir: HOME }));
}

export const jsonl = (records) => `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;

/** A temporary home folder with a watched repo, for tests that go through the file system. */
export async function makeWorld() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cos-world-')));
  const home = path.join(root, 'home');
  const repo = path.join(home, 'Developer', 'watched-repo');
  await fs.mkdir(path.join(repo, 'agents'), { recursive: true });
  await fs.writeFile(path.join(repo, 'agents', 'chief-of-staff.md'), '---\nname: chief-of-staff\ndescription: Hub\ncolor: purple\n---\n');

  return {
    root,
    home,
    repo,
    cleanup: () => fs.rm(root, { recursive: true, force: true }),
    /** Writes a Claude session log for a project folder and returns its path. */
    async claude(projectDir, name, records, { cwd = projectDir, branch = 'main', mtime } = {}) {
      const dir = path.join(home, '.claude', 'projects', encodeProjectFolder(projectDir));
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, `${name}.jsonl`);
      await fs.writeFile(file, jsonl(records.map((record) => ({ cwd, gitBranch: branch, ...record }))));
      if (mtime) await fs.utimes(file, mtime, mtime);
      return file;
    },
    async antigravity(conversationId, records, { mtime } = {}) {
      const dir = path.join(home, '.gemini', 'antigravity', 'brain', conversationId, '.system_generated', 'logs');
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, 'transcript.jsonl');
      await fs.writeFile(file, jsonl(records));
      if (mtime) await fs.utimes(file, mtime, mtime);
      return file;
    },
  };
}
