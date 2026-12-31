import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LIMITS, redactText } from '../redact.mjs';
import { VALID_COLORS } from './frontmatter.mjs';
import {
  answerQuestions,
  bindAgentId,
  completeTask,
  failTask,
  finishRecord,
  isRunning,
  makeEvent,
  markReturning,
  noteTimestamp,
  notePrompt,
  openTask,
  raiseQuestions,
  reopenTask,
  TITLE_MAX,
  touchTask,
} from './ledger.mjs';
import { noteAntigravityPaths } from './project.mjs';
import { cleanTitle, MAX_TEXT_CHARS, parseReport } from './text.mjs';

export const MAX_CHUNK_BYTES = 512 * 1024; // 512 KiB per poll tick
export const MAX_PARTIAL_BYTES = 2 * 1024 * 1024; // Safety bound for runaway single line
// Agents get a conversation of their own, so read enough to reach past them to the real sessions.
export const MAX_ANTIGRAVITY_DIRS = 40;
// Older conversations about the watched repo still get in, however busy the others are.
const MAX_OLDER_WATCHED = 10;
const MAX_OLDER_CHECKED = 200;
const MAX_PEEKS_PER_TICK = 20;
const PEEK_BYTES = 128 * 1024;

export function sanitizeSlug(raw, fallbackPrefix = 'ag') {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 72);
  if (cleaned) return cleaned;
  return `${fallbackPrefix}-${crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0, 8)}`;
}

export function createTailState(filePath) {
  return {
    path: filePath,
    offset: 0,
    partialBuf: Buffer.alloc(0),
    inode: null,
    skippedLines: 0,
    remaining: 0, // Bytes still unread after the last call: > 0 means this log is only partly known.
  };
}

/**
 * Incrementally reads complete JSONL lines from a file (<= 512 KiB per call).
 * Handles truncation/rotation via size & inode, buffers partial trailing lines,
 * and skips malformed JSONL lines without throwing.
 */
export async function readJsonlIncremental(tailState, options = {}) {
  const maxBytes = typeof options.maxBytes === 'number' ? options.maxBytes : MAX_CHUNK_BYTES;
  let stat;
  try {
    stat = await fs.stat(tailState.path);
  } catch (err) {
    return {
      ok: false,
      errorCode: err?.code || 'ERROR',
      reset: false,
      records: [],
      skippedLines: 0,
      bytesRead: 0,
    };
  }

  let reset = false;
  if (stat.size < tailState.offset || (tailState.inode !== null && stat.ino !== tailState.inode)) {
    tailState.offset = 0;
    tailState.partialBuf = Buffer.alloc(0);
    tailState.skippedLines = 0;
    reset = true;
  }
  tailState.inode = stat.ino;

  const remaining = stat.size - tailState.offset;
  if (remaining <= 0) {
    tailState.remaining = 0;
    return {
      ok: true,
      errorCode: null,
      reset,
      records: [],
      skippedLines: 0,
      bytesRead: 0,
      mtimeMs: stat.mtimeMs,
    };
  }

  const toRead = Math.min(remaining, maxBytes);
  const buffer = Buffer.allocUnsafe(toRead);
  let bytesRead = 0;
  let handle;
  try {
    handle = await fs.open(tailState.path, 'r');
    const result = await handle.read(buffer, 0, toRead, tailState.offset);
    bytesRead = result.bytesRead;
  } catch (err) {
    return {
      ok: false,
      errorCode: err?.code || 'ERROR',
      reset,
      records: [],
      skippedLines: 0,
      bytesRead: 0,
    };
  } finally {
    if (handle) {
      await handle.close().catch(() => {});
    }
  }

  tailState.offset += bytesRead;
  tailState.remaining = bytesRead > 0 ? Math.max(0, stat.size - tailState.offset) : 0;
  const chunk = buffer.subarray(0, bytesRead);
  const combined = tailState.partialBuf.length > 0
    ? Buffer.concat([tailState.partialBuf, chunk])
    : chunk;

  const lastNewline = combined.lastIndexOf(0x0a); // '\n'
  if (lastNewline === -1) {
    if (combined.length > MAX_PARTIAL_BYTES) {
      tailState.partialBuf = Buffer.alloc(0);
      tailState.skippedLines += 1;
      return {
        ok: true,
        errorCode: null,
        reset,
        records: [],
        skippedLines: 1,
        bytesRead,
        mtimeMs: stat.mtimeMs,
      };
    }
    tailState.partialBuf = combined;
    return {
      ok: true,
      errorCode: null,
      reset,
      records: [],
      skippedLines: 0,
      bytesRead,
      mtimeMs: stat.mtimeMs,
    };
  }

  const completeBuf = combined.subarray(0, lastNewline);
  tailState.partialBuf = combined.subarray(lastNewline + 1);
  if (tailState.partialBuf.length > MAX_PARTIAL_BYTES) {
    tailState.partialBuf = Buffer.alloc(0);
  }

  const rawLines = completeBuf.toString('utf8').split('\n');
  const records = [];
  let skippedLines = 0;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        records.push(parsed);
      } else {
        skippedLines += 1;
      }
    } catch {
      skippedLines += 1;
    }
  }

  tailState.skippedLines += skippedLines;
  return {
    ok: true,
    errorCode: null,
    reset,
    records,
    skippedLines,
    bytesRead,
    mtimeMs: stat.mtimeMs,
  };
}

// ---------------------------------------------------------------------------
// Tool arguments
// ---------------------------------------------------------------------------

const TRUNCATED_RE = /\s*<truncated \d+ bytes>\s*$/;

/**
 * Antigravity logs every argument as JSON text ("\"GOAL: ...\"") and cuts long
 * ones, which leaves an opening quote and escapes that JSON.parse rejects.
 */
export function decodeArg(value) {
  if (typeof value !== 'string') return value;
  const wasCut = TRUNCATED_RE.test(value);
  const text = value.replace(TRUNCATED_RE, '');
  if (/^\s*["[{]/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      // Cut short, or plain text that happens to start with a quote or bracket.
    }
  }
  if (!wasCut || !text.startsWith('"')) return text;
  const body = text.slice(1).replace(/\\(?:u[0-9a-fA-F]{0,3})?$/, '').replace(/\n/g, '\\n');
  try {
    return `${JSON.parse(`"${body}"`)}…`;
  } catch {
    return body.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\(["\\/])/g, '$1');
  }
}

function decodeArgs(call) {
  const raw = [call?.args, call?.input].find((candidate) => candidate && typeof candidate === 'object') ?? {};
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, decodeArg(value)]));
}

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() ?? '';
}

function readQuestions(args) {
  const raw = args.questions ?? args.Questions ?? args.question ?? args.Question;
  // A list cut mid-way isn't JSON any more. Keep the questions that are whole.
  if (typeof raw === 'string' && /^\s*\[/.test(raw)) {
    return Array.from(raw.matchAll(/"question"\s*:\s*("(?:[^"\\]|\\.)*")/g), (match) => JSON.parse(match[1]));
  }
  return (Array.isArray(raw) ? raw : [raw])
    .map((q) => (typeof q === 'string' ? q : q?.question ?? q?.text ?? q?.prompt))
    .filter((q) => typeof q === 'string');
}

function extractTimestamp(record, fallback) {
  const candidate = record?.created_at || record?.timestamp || record?.ts || record?.time;
  if (typeof candidate === 'string' && !Number.isNaN(Date.parse(candidate))) {
    return new Date(candidate).toISOString();
  }
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return new Date(candidate > 1e12 ? candidate : candidate * 1000).toISOString();
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// Tool calls
// ---------------------------------------------------------------------------

function defineAgent(draft, args, ctx) {
  const name = sanitizeSlug(firstString(args.Name, args.name, 'subagent').toLowerCase(), 'agent');
  const color = firstString(args.Color, args.color).toLowerCase();
  draft.extraAgents.set(name, {
    name,
    description: redactText(firstString(args.Description, args.description) || `Dynamic subagent ${name}`, LIMITS.arrayEntry, ctx),
    disallowedTools: [],
    color: VALID_COLORS.has(color) ? color : 'slate',
    tier: 'other',
    isHub: false,
    sourcePath: 'runtime:define_subagent',
    sectorIndex: 0,
  });
  return [{ ...makeEvent('session_updated', `Defined subagent ${name}.`, ctx.timestamp, ctx), agentName: name }];
}

function invokeAgent(draft, args, ctx) {
  // TypeName is the agent that does the work. Never read a name out of the brief:
  // briefs mention other agents, chief-of-staff most of all.
  const type = firstString(args.TypeName, args.SubagentType, args.subagent_type, args.agentName, args.agent_name, args.Name, args.name, args.Role, args.role);
  const role = firstString(args.Title, args.title, args.Role, args.role);
  const agentId = firstString(args.agentId, args.agent_id, args.Id, args.id);
  const events = openTask(draft, {
    agentName: type ? sanitizeSlug(type.toLowerCase(), 'agent') : 'subagent',
    agentId: agentId || undefined,
    title: ({ brief, hasGoal }) => cleanTitle(hasGoal ? brief.goal : role, TITLE_MAX, ctx.homeDir),
    prompt: firstString(args.Prompt, args.prompt, args.Message, args.message, args.brief, args.description),
    dependsOn: Array.isArray(args.dependsOn) ? args.dependsOn.map(String) : [],
    ...ctx,
  });
  if (!agentId) draft.launching.push(draft.tasks[draft.tasks.length - 1]);
  // A session opened by its first brief still needs a name.
  if (!draft.prompt) notePrompt(draft, draft.tasks[0].brief.goal, ctx.homeDir);
  return events;
}

/** Applies an agent's message to its task. */
function receiveMessage(draft, task, text, ctx) {
  if (parseReport(text, ctx.timestamp, ctx.homeDir)) return completeTask(draft, task, { text, ...ctx });
  // A follow-up note from an agent that already reported changes nothing.
  return isRunning(task) ? markReturning(task, ctx) : [];
}

function sendMessage(draft, args, ctx) {
  const text = firstString(args.Message, args.message, args.content);
  const recipient = firstString(args.Recipient, args.recipient, args.to);
  if (/^(?:parent|main|chief-of-staff)$/i.test(recipient)) {
    const sender = firstString(args.Sender, args.sender);
    const task = draft.taskByAgentId.get(sender) ?? draft.tasks[draft.tasks.length - 1];
    return task ? receiveMessage(draft, task, text, ctx) : [];
  }
  const task = draft.taskByAgentId.get(recipient);
  if (!task) return []; // Not an agent of this session, so nothing here changes.
  // A message to an agent that is still working joins its current round.
  if (!isRunning(task)) return reopenTask(draft, task, ctx);
  touchTask(task, ctx.timestamp);
  return [];
}

function applyToolCall(draft, call, ctx) {
  const name = String(call?.name || call?.tool || '').trim();
  const args = decodeArgs(call);
  noteAntigravityPaths(draft.project, args, ctx.homeDir);

  switch (name) {
    case 'update_steps':
      draft.planSeen = true; // The session's own checklist. It says nothing about any one agent's progress.
      return [];
    case 'define_subagent':
      return defineAgent(draft, args, ctx);
    case 'invoke_subagent':
      return invokeAgent(draft, args, ctx);
    case 'send_message':
      return sendMessage(draft, args, ctx);
    case 'ask_question':
      draft.asked = readQuestions(args);
      return raiseQuestions(draft, draft.asked, ctx);
    default:
      return [];
  }
}

/** Supports `tool_calls` arrays, a single `tool_call`, and bare `{ name, args }` records. */
function extractToolCalls(record) {
  const calls = Array.isArray(record.tool_calls) ? record.tool_calls.filter((tc) => tc && typeof tc === 'object') : [];
  if (record.tool_call && typeof record.tool_call === 'object') calls.push(record.tool_call);
  if (calls.length === 0 && (typeof record.name === 'string' || typeof record.tool === 'string')) calls.push(record);
  return calls;
}

// ---------------------------------------------------------------------------
// Tool results and messages
// ---------------------------------------------------------------------------

function applyToolResult(draft, content, status, ctx) {
  if (draft.launching.length > 0) {
    // Results come back in the order of the calls, so the oldest launch without an id gets the next one.
    const created = /subagent/i.test(content.slice(0, 400))
      && content.match(/"?(?:conversation[_\s-]?id|agent[_\s-]?id)"?\s*[:=]\s*["']?([a-zA-Z0-9-]{8,64})/i);
    if (created) {
      const task = draft.launching.shift();
      bindAgentId(draft, task, created[1]);
      return [];
    }
    if (status === 'ERROR' || status === 'CANCELED') draft.launchErrors += 1;
  }
  if (draft.asked.length > 0 && draft.openQuestion) {
    const answers = [];
    for (const match of content.matchAll(/^A(\d+):\s*(.*)$/gm)) answers[Number(match[1]) - 1] = match[2];
    if (answers.length > 0 || status === 'CANCELED') {
      const { asked } = draft;
      draft.asked = [];
      return answerQuestions(draft, asked, answers, ctx);
    }
  }
  return [];
}

/** The next model turn proves every launch of the last one has been answered. */
function settleLaunches(draft, ctx) {
  const events = [];
  if (draft.launchErrors > 0) {
    for (const task of draft.launching) {
      events.push(...failTask(draft, task, { reason: 'The agent could not be started.', ...ctx }));
    }
  }
  draft.launching = [];
  draft.launchErrors = 0;
  return events;
}

function applySystemMessage(draft, content, ctx) {
  const sender = content.match(/\bsender=([a-zA-Z0-9_/-]+)/)?.[1];
  if (!draft.sawFirstMessage && sender) draft.parentConversationId = sender.split('/')[0];
  draft.sawFirstMessage = true;

  const body = (content.match(/\bcontent=([\s\S]*?)(?:\s*<\/SYSTEM_MESSAGE>|$)/)?.[1] ?? content)
    .replace(/\S*\s*<truncated \d+ bytes>\s*\S*/g, '\n'); // Drop the half words on both sides of the cut.
  if (draft.parentConversationId && !draft.prompt) {
    notePrompt(draft, body, ctx.homeDir); // An agent's own conversation starts with its brief.
    return [];
  }
  // "sender=<id>/task-47" is a background command, not an agent.
  const task = sender && draft.taskByAgentId.get(sender);
  return task ? receiveMessage(draft, task, body, ctx) : [];
}

/** Applies one line of an Antigravity transcript. Unknown shapes are ignored. */
export function applyAntigravityRecord(draft, record, options = {}) {
  if (!record || typeof record !== 'object') return [];
  draft.launching ??= [];
  draft.launchErrors ??= 0;
  draft.asked ??= [];

  const timestamp = extractTimestamp(record, draft.updatedAt);
  noteTimestamp(draft, timestamp);
  const ctx = { timestamp, homeDir: options.homeDir };
  const type = String(record.type || record.role || '').toUpperCase();
  const content = typeof record.content === 'string' ? record.content.slice(0, MAX_TEXT_CHARS) : '';
  const calls = extractToolCalls(record);
  const events = [];

  if (type === 'USER_INPUT' || type === 'USER') {
    draft.sawFirstMessage = true;
    draft.turnOpen = true;
    draft.openQuestion = false;
    draft.asked = [];
    notePrompt(draft, content.match(/<USER_REQUEST>([\s\S]*?)(?:<\/USER_REQUEST>|$)/i)?.[1] ?? content, ctx.homeDir);
  } else if (type === 'SYSTEM_MESSAGE') {
    draft.turnOpen = true;
    events.push(...applySystemMessage(draft, content, ctx));
  } else if (type === 'GENERIC' || type === 'TOOL_RESULT') {
    events.push(...applyToolResult(draft, content, String(record.status || '').toUpperCase(), ctx));
  } else if (type === 'PLANNER_RESPONSE') {
    events.push(...settleLaunches(draft, ctx));
    draft.turnOpen = calls.length > 0; // The model answers without a tool call when its turn is over.
  }

  for (const call of calls) events.push(...applyToolCall(draft, call, ctx));
  return finishRecord(draft, events, timestamp);
}

/**
 * Uses an agent's own conversation to settle what its parent's log leaves open:
 * when it last did something, and whether a free-text message was its last.
 */
export function syncWithAgentLogs(draft, findConversation, options = {}) {
  const events = [];
  let latestMs = 0;
  for (const task of draft.tasks.filter(isRunning)) {
    const agent = findConversation(task.agentId);
    if (agent) {
      task.run.activityMs = Math.max(task.run.activityMs, Date.parse(agent.updatedAt) || 0);
      latestMs = Math.max(latestMs, task.run.activityMs);
    }
    if (task.status === 'returning' && (!agent || !agent.turnOpen)) {
      events.push(...completeTask(draft, task, { timestamp: task.updatedAt, homeDir: options.homeDir }));
    }
  }
  return { events: finishRecord(draft, events, draft.updatedAt), latestMs };
}

/** Reads the start of a transcript to see whether it mentions the watched repo's path. */
async function mentionsPath(filePath, roots) {
  let handle;
  try {
    handle = await fs.open(filePath, 'r');
    const buffer = Buffer.alloc(PEEK_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, PEEK_BYTES, 0);
    const text = buffer.toString('utf8', 0, bytesRead);
    return roots.some((root) => text.includes(`${root}/`) || text.includes(`${root}"`) || text.includes(`${root} `));
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

/** A transcript doesn't name its project up front, so check older ones a few at a time and remember the answer. */
async function findOlderWatched(older, { watchedRoots = [], peekCache }) {
  if (watchedRoots.length === 0 || !peekCache) return [];
  const found = [];
  let peeks = 0;
  for (const item of older.slice(0, MAX_OLDER_CHECKED)) {
    if (found.length >= MAX_OLDER_WATCHED) break;
    if (!peekCache.has(item.filePath)) {
      if (peeks >= MAX_PEEKS_PER_TICK) break;
      peeks += 1;
      peekCache.set(item.filePath, await mentionsPath(item.filePath, watchedRoots));
    }
    if (peekCache.get(item.filePath)) found.push(item);
  }
  return found;
}

/**
 * Discovers newest Antigravity conversation directories with transcript.jsonl.
 */
export async function discoverAntigravityTranscripts(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const rootDir = options.antigravityRoot || path.join(homeDir, '.gemini', 'antigravity', 'brain');

  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return { status: 'missing', rootDir, files: [] };
    }
    return { status: 'missing', rootDir, files: [], errorCode: err?.code || 'ERROR' };
  }

  const candidates = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const transcriptPath = path.join(rootDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
    let stat;
    try {
      stat = await fs.stat(transcriptPath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const shortId = sanitizeSlug(entry.name.slice(0, 8), 'ag');
    candidates.push({
      id: `ag-${shortId}`,
      dirName: entry.name,
      filePath: transcriptPath,
      mtimeMs: stat.mtimeMs,
    });
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const top = [
    ...candidates.slice(0, MAX_ANTIGRAVITY_DIRS),
    ...await findOlderWatched(candidates.slice(MAX_ANTIGRAVITY_DIRS), options),
  ];

  // Guard against rare 8-char prefix collisions.
  const seen = new Set();
  for (const item of top) {
    if (seen.has(item.id)) {
      const hash = crypto.createHash('sha256').update(item.dirName).digest('hex').slice(0, 6);
      item.id = `ag-${sanitizeSlug(item.dirName.slice(0, 8), 'ag')}-${hash}`.slice(0, 80);
    }
    seen.add(item.id);
  }

  return {
    status: top.length > 0 ? 'ok' : 'empty',
    rootDir,
    files: top,
  };
}
