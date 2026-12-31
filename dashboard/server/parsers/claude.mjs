import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  answerQuestions,
  bindAgentId,
  completeTask,
  failTask,
  finishRecord,
  isRunning,
  markOnce,
  noteTimestamp,
  notePrompt,
  openTask,
  raiseQuestions,
  reopenTask,
  settleRunTime,
  TITLE_MAX,
  touchTask,
} from './ledger.mjs';
import { encodeProjectFolder, noteClaudeCwd } from './project.mjs';
import { cleanTitle, MAX_TEXT_CHARS } from './text.mjs';

// How many session logs to follow. The limits are per project so that one busy
// project can never push another one out.
export const MAX_WATCHED_FILES = 10;
export const MAX_FILES_PER_PROJECT = 3;
export const MAX_OTHER_FILES = 15;

const AGENT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const LAUNCH_TOOLS = new Set(['Task', 'Agent']);
const PLAN_TOOLS = new Set(['EnterPlanMode', 'ExitPlanMode', 'TodoWrite', 'TaskCreate']);
const OPEN_STATUS_RE = /launched|spawned|running|pending|queued|progress/i;
const ENDED_BADLY_RE = /fail|error|kill|stop|cancel|abort|interrupt|timeout|timed_out|reject|denied/i;

/**
 * Lists the session logs in ~/.claude/projects/<folder>/*.jsonl, newest first per project.
 * Agent transcripts are not sessions: they live deeper, or are named agent-*.jsonl in older versions.
 */
export async function discoverClaudeLogs(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const rootDir = options.claudeRoot || path.join(homeDir, '.claude', 'projects');
  const watchedFolders = (options.watchedRoots || []).map(encodeProjectFolder);

  let folders;
  try {
    folders = await fs.readdir(rootDir, { withFileTypes: true });
  } catch {
    return { status: 'missing', rootDir, files: [] };
  }

  const groups = [];
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const dir = path.join(rootDir, folder.name);
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl') || entry.name.startsWith('agent-')) continue;
      const filePath = path.join(dir, entry.name);
      try {
        const stat = await fs.stat(filePath);
        files.push({ filePath, folder: folder.name, mtimeMs: stat.mtimeMs });
      } catch {
        // Unreadable or just removed: skip it.
      }
    }
    if (files.length === 0) continue;
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const isWatched = watchedFolders.includes(folder.name);
    // Sub-folders and worktrees of the watched repo share its prefix. So can a sibling
    // ("repo-2"), so these only get priority, not the watched repo's own allowance.
    const related = !isWatched && watchedFolders.some((name) => folder.name.startsWith(`${name}-`));
    groups.push({ files, isWatched, related });
  }

  const newestFirst = (list) => list.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const pick = (filter, perGroup, max) => newestFirst(
    groups.filter(filter).flatMap((group) => group.files.slice(0, perGroup)),
  ).slice(0, max);

  const files = [
    ...pick((g) => g.isWatched, MAX_WATCHED_FILES, MAX_WATCHED_FILES),
    ...pick((g) => g.related, MAX_FILES_PER_PROJECT, MAX_WATCHED_FILES),
    ...pick((g) => !g.isWatched && !g.related, MAX_FILES_PER_PROJECT, MAX_OTHER_FILES),
  ].map((item) => ({
    ...item,
    id: `cc-${crypto.createHash('sha256').update(item.filePath).digest('hex').slice(0, 8)}`,
  }));

  return { status: files.length > 0 ? 'ok' : 'empty', rootDir, files };
}

/** Last time each running agent wrote to its own log. Only the file's date is read. */
export async function readClaudeAgentActivity(filePath, draft) {
  const running = draft.tasks.filter(isRunning);
  if (running.length === 0) return new Map();
  const dir = path.join(filePath.replace(/\.jsonl$/, ''), 'subagents');
  const activity = new Map();
  for (const task of running) {
    if (!AGENT_ID_RE.test(task.agentId)) continue; // The id comes from a log: never let it build a path.
    try {
      const stat = await fs.stat(path.join(dir, `agent-${task.agentId}.jsonl`));
      activity.set(task, Math.round(stat.mtimeMs));
    } catch {
      // A foreground agent has no known id until it returns.
    }
  }
  return activity;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
}

/** A finished foreground agent's text, without the id and usage lines the harness appends. */
function foregroundReport(content) {
  const blocks = Array.isArray(content) ? content : [{ type: 'text', text: String(content ?? '') }];
  return textOf(blocks.filter((block) => !/^\s*agentId:\s/.test(block?.text ?? '')))
    .replace(/\n\s*agentId:\s[^\n]*(?:\n\s*<usage>[\s\S]*)?$/, '')
    .replace(/<usage>[\s\S]*?<\/usage>\s*$/, '');
}

function numberFrom(...candidates) {
  for (const value of candidates) {
    const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value ?? NaN);
    if (Number.isFinite(number)) return number;
  }
  return undefined;
}

function findTask(draft, idOrName) {
  if (!idOrName) return null;
  const byId = draft.taskByAgentId.get(idOrName);
  if (byId) return byId;
  // SendMessage also accepts the name the agent was launched with.
  return draft.tasks.findLast((task) => task.run.name === idOrName) || null;
}

function handleToolUse(draft, block, ctx) {
  const input = block.input && typeof block.input === 'object' ? block.input : {};
  const { name, id } = block;
  if (PLAN_TOOLS.has(name)) {
    draft.planSeen = true;
    return [];
  }
  if (id && !markOnce(draft, `use:${id}`)) return [];

  if (LAUNCH_TOOLS.has(name)) {
    const agentName = String(input.subagent_type || input.agentType || input.name || 'general-purpose');
    const events = openTask(draft, {
      agentName: agentName.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72) || 'subagent',
      agentId: typeof input.agentId === 'string' ? input.agentId : undefined,
      title: ({ brief }) => cleanTitle(input.description, TITLE_MAX, ctx.homeDir) || cleanTitle(brief.goal, TITLE_MAX, ctx.homeDir),
      prompt: input.prompt,
      callId: id,
      ...ctx,
    });
    const task = draft.tasks[draft.tasks.length - 1];
    task.run.name = typeof input.name === 'string' ? input.name : null;
    if (id) draft.calls.set(id, { name, task });
    return events;
  }

  if (name === 'SendMessage') {
    if (id) draft.calls.set(id, { name, to: String(input.to ?? input.recipient ?? '') });
  } else if (name === 'TaskStop' || name === 'KillShell') {
    if (id) draft.calls.set(id, { name: 'TaskStop', to: String(input.task_id ?? input.shell_id ?? '') });
  } else if (name === 'AskUserQuestion') {
    const list = Array.isArray(input.questions) ? input.questions : input.question ? [input.question] : [];
    const questions = list.map((q) => (typeof q === 'string' ? q : q?.question)).filter((q) => typeof q === 'string');
    if (id) draft.calls.set(id, { name, questions });
    return raiseQuestions(draft, questions, ctx);
  }
  return [];
}

function handleLaunchResult(draft, { task }, block, detail, ctx) {
  const text = textOf(block.content);
  if (block.is_error) {
    const reason = /interrupted by (?:the )?user/i.test(text)
      ? 'Interrupted by the user before it reported back.'
      : /doesn't want to|rejected|denied|declined/i.test(text)
        ? 'The launch was declined.'
        : `Failed: ${text.replace(/<\/?[a-z_-]+>/gi, ' ').replace(/\s+/g, ' ').trim() || 'no reason recorded'}`;
    return failTask(draft, task, { reason, ...ctx });
  }

  const agentId = detail?.agentId ?? text.match(/\bagentId:\s*([a-zA-Z0-9_-]+)/)?.[1];
  if (AGENT_ID_RE.test(agentId ?? '')) bindAgentId(draft, task, agentId);

  const status = String(detail?.status ?? '');
  if (detail?.isAsync || OPEN_STATUS_RE.test(status) || (!status && /^\s*(?:Async agent|Agent|Remote agent)[^.\n]*(?:launched|spawned)/i.test(text))) {
    touchTask(task, ctx.timestamp);
    return [];
  }
  const durationMs = numberFrom(detail?.totalDurationMs, text.match(/duration_ms:\s*(\d+)/)?.[1]);
  if (ENDED_BADLY_RE.test(status)) {
    return failTask(draft, task, { reason: 'Ended without finishing its work.', durationMs, ...ctx });
  }
  return completeTask(draft, task, { text: foregroundReport(detail?.content ?? block.content), durationMs, ...ctx });
}

function handleMessageResult(draft, call, callId, block, detail, ctx) {
  const text = textOf(block.content);
  if (block.is_error || detail?.success === false || /"success"\s*:\s*false/.test(text)) return [];
  const resumedId = detail?.resumedAgentId ?? text.match(/"resumedAgentId"\s*:\s*"([a-zA-Z0-9_-]+)"/)?.[1];
  const task = findTask(draft, resumedId) || findTask(draft, detail?.pin?.id) || findTask(draft, call.to);
  if (!task) return []; // Another session, or a teammate this log never launched.
  // A message to an agent that is still working joins its current round.
  if (resumedId || !isRunning(task)) return reopenTask(draft, task, { callId, ...ctx });
  touchTask(task, ctx.timestamp);
  return [];
}

function handleToolResult(draft, block, rawDetail, ctx) {
  const call = draft.calls.get(block.tool_use_id);
  if (!call) return [];
  draft.calls.delete(block.tool_use_id);
  const detail = rawDetail && typeof rawDetail === 'object' ? rawDetail : null;

  if (LAUNCH_TOOLS.has(call.name)) return handleLaunchResult(draft, call, block, detail, ctx);
  if (call.name === 'SendMessage') return handleMessageResult(draft, call, block.tool_use_id, block, detail, ctx);
  if (call.name === 'TaskStop') {
    const task = findTask(draft, detail?.task_id ?? call.to);
    if (block.is_error || !task || !isRunning(task)) return [];
    return failTask(draft, task, { reason: 'Stopped before it reported back.', ...ctx });
  }
  if (call.name === 'AskUserQuestion') {
    const given = !block.is_error && detail?.answers && typeof detail.answers === 'object' ? detail.answers : {};
    return answerQuestions(draft, call.questions, call.questions.map((q) => given[q]), ctx);
  }
  return [];
}

/** A copy delivered late keeps its original date, so it can't close a round that started after it. */
function isFromEarlierRound(task, { timestamp }) {
  return task.run.startedMs !== null && Date.parse(timestamp) < task.run.startedMs;
}

/** `<task-notification>`: the harness says a background agent stopped, and why. */
function handleNotification(draft, raw, ctx) {
  // The agent's own words sit in <result>. Read the harness fields only from around it.
  const resultStart = raw.indexOf('<result>');
  const resultEnd = raw.lastIndexOf('</result>');
  const hasResult = resultStart !== -1 && resultEnd > resultStart;
  const frame = hasResult ? raw.slice(0, resultStart) + raw.slice(resultEnd) : raw;
  const field = (name) => frame.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1].trim();

  const callId = field('tool-use-id');
  const task = findTask(draft, field('task-id')) || draft.tasks.find((t) => t.run.callId && t.run.callId === callId);
  if (!task) return []; // A background command, not an agent.
  const status = field('status') ?? '';
  const durationMs = numberFrom(field('duration_ms'));
  if (!markOnce(draft, `notice:${field('task-id')}:${callId}:${status}:${durationMs}`)) return [];
  // Each round is started by its own tool call. A notice for an earlier round is old news.
  if ((callId && task.run.callId && callId !== task.run.callId) || isFromEarlierRound(task, ctx)) return [];

  if (/^(?:completed|done|success)/i.test(status)) {
    const result = hasResult ? raw.slice(resultStart + '<result>'.length, resultEnd) : '';
    const isPointer = /delivered to you as a message|SubagentHandback/i.test(result.slice(0, 400));
    if (isPointer || !result.trim()) {
      // The report itself comes as a hand-back message, before or after this notice.
      if (task.run.handedBack === task.round) {
        settleRunTime(task, ctx.timestamp, durationMs);
        return [];
      }
      return completeTask(draft, task, { durationMs, ...ctx });
    }
    return completeTask(draft, task, { text: result, durationMs, ...ctx });
  }
  if (ENDED_BADLY_RE.test(status)) {
    const stopped = /kill|stop|cancel/i.test(status);
    const summary = (field('summary') ?? '').replace(/^Agent\s+"[^"]*"\s*/i, '').trim();
    const reason = stopped ? 'Stopped before it reported back.' : `Failed before it reported back${summary ? `: ${summary}` : '.'}`;
    return failTask(draft, task, { reason, durationMs, ...ctx });
  }
  touchTask(task, ctx.timestamp);
  return [];
}

/** `<agent-message>`: the agent's final report, handed to the session as a message. */
function handleHandBack(draft, { from, text }, ctx) {
  const task = findTask(draft, from);
  if (!task || !text) return [];
  const fingerprint = crypto.createHash('sha256').update(text.replace(/\s+/g, ' ').trim()).digest('hex');
  if (!markOnce(draft, `report:${from}:${task.round}:${fingerprint}`) || isFromEarlierRound(task, ctx)) return [];
  task.run.handedBack = task.round;
  return completeTask(draft, task, { text, ...ctx });
}

function parseAgentMessage(raw, origin) {
  const from = origin?.from ?? raw.match(/<agent-message\s+from="([^"]+)"/)?.[1];
  if (!from) return null;
  if (typeof origin?.handbackReportText === 'string') return { from, text: origin.handbackReportText };
  const start = raw.indexOf('[Subagent hand-back]');
  if (start === -1) return null; // A note from a working agent, not its report.
  const body = raw.slice(raw.indexOf('\n', start) + 1).replace(/\n?<\/agent-message>[\s\S]*$/, '');
  return { from, text: body.replace(/^ {2}/gm, '') }; // The harness indents every line by two.
}

/** Messages the harness queues for the session, in whichever of its records they turn up. */
function handleInjected(draft, raw, origin, ctx) {
  const text = String(raw ?? '').slice(0, MAX_TEXT_CHARS * 2);
  if (/^\s*<task-notification>/.test(text)) return { handled: true, events: handleNotification(draft, text, ctx) };
  if (origin?.kind === 'peer' || /^\s*<agent-message\s/.test(text)) {
    const message = parseAgentMessage(text, origin);
    return { handled: true, events: message ? handleHandBack(draft, message, ctx) : [] };
  }
  return { handled: Boolean(origin?.kind && origin.kind !== 'human'), events: [] };
}

function applyUser(draft, record, ctx) {
  const content = (record.message && typeof record.message === 'object' ? record.message : record).content;
  const results = Array.isArray(content) ? content.filter((block) => block?.type === 'tool_result') : [];
  if (results.length > 0) {
    draft.turnOpen = true;
    const detail = results.length === 1 ? record.toolUseResult : null;
    return results.flatMap((block) => handleToolResult(draft, block, detail, ctx));
  }

  const text = textOf(content);
  const injected = handleInjected(draft, text, record.origin, ctx);
  if (/^\s*\[Request interrupted by user/i.test(text)) {
    draft.turnOpen = false;
    draft.openQuestion = false;
    return [];
  }
  if (record.isCompactSummary || record.isVisibleInTranscriptOnly) return [];
  if (/<local-command-(?:stdout|stderr)>/.test(text)) {
    draft.turnOpen = false; // "/model" and the like never reach the model.
    return [];
  }
  draft.turnOpen = true;
  if (injected.handled || record.isMeta) return injected.events;
  draft.openQuestion = false; // Typing a message instead of picking an answer closes the question.
  notePrompt(draft, text, ctx.homeDir);
  return [];
}

function applyAssistant(draft, record, ctx) {
  const message = record.message && typeof record.message === 'object' ? record.message : record;
  const blocks = Array.isArray(message.content) ? message.content : [];
  const stop = message.stop_reason;
  draft.turnOpen = blocks.some((block) => block?.type === 'tool_use') || !stop || stop === 'tool_use' || stop === 'pause_turn';
  return blocks.flatMap((block) => (block?.type === 'tool_use' ? handleToolUse(draft, block, ctx) : []));
}

/**
 * Applies one line of a Claude Code session log. Unknown shapes are ignored.
 * Records of type api-request-* repeat earlier messages, so only the types below count.
 */
export function applyClaudeRecord(draft, record, options = {}) {
  if (!record || typeof record !== 'object' || record.isSidechain === true) return [];
  const type = String(record.type || record.role || '').toLowerCase();
  if (!['user', 'assistant', 'system', 'attachment', 'queue-operation'].includes(type)) return [];

  const rawTs = record.timestamp || record.created_at;
  const dated = typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs));
  const timestamp = dated ? new Date(rawTs).toISOString() : draft.updatedAt;
  if (dated) noteTimestamp(draft, timestamp);
  noteClaudeCwd(draft.project, record.cwd, record.gitBranch);

  const ctx = { timestamp, homeDir: options.homeDir };
  let events = [];
  if (type === 'user') {
    events = applyUser(draft, record, ctx);
  } else if (type === 'assistant') {
    events = applyAssistant(draft, record, ctx);
  } else if (type === 'queue-operation') {
    if (record.operation === 'enqueue') events = handleInjected(draft, record.content, null, ctx).events;
  } else if (type === 'attachment') {
    const item = record.attachment;
    if (item?.type === 'queued_command' && typeof item.prompt === 'string') {
      events = handleInjected(draft, item.prompt, item.origin, ctx).events;
    }
  } else if (['stop_hook_summary', 'turn_duration'].includes(record.subtype)) {
    draft.turnOpen = false;
  }
  return finishRecord(draft, events, timestamp);
}
