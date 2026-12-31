import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LIMITS, redactText } from '../redact.mjs';
import { VALID_COLORS } from './frontmatter.mjs';

export const MAX_CHUNK_BYTES = 512 * 1024; // 512 KiB per poll tick
export const MAX_PARTIAL_BYTES = 2 * 1024 * 1024; // Safety bound for runaway single line
export const MAX_ANTIGRAVITY_DIRS = 10;

const VERIFY_CMD_RE = /(?:^|[\s/;&|(])(test|tests|lint|eslint|build|typecheck|tsc|vitest|jest|mocha|pytest|cargo\s+test|go\s+test|ci\.sh|npm\s+run\s+(?:test|lint|build|check|typecheck)|node\s+--test)(?:$|[\s/;&|)])/i;
const SEND_BACK_RE = /\b(send[- ]?back|still failing|failing check|failed check|not met|missing|please fix|fix the|revise|redo|re-run|issue persists|round\s+[123]|done[- ]?when.*fail)\b/i;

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

function splitListLines(sectionText) {
  if (!sectionText) return [];
  const items = [];
  for (const line of sectionText.split(/\r?\n/)) {
    const trimmed = line.trim().replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '').trim();
    if (!trimmed) continue;
    if (/^(none|n\/a|-)$/i.test(trimmed)) continue;
    items.push(trimmed);
  }
  return items;
}

function extractLabeledSections(text) {
  const sections = {};
  const headingRe = /^(?:\*\*)?(GOAL|CONTEXT|CREATE(?:\s*\/\s*CHANGED)?|CREATED\s*\/\s*CHANGED|DONE\s*WHEN|CONSTRAINTS(?:\s*\/\s*OUT OF SCOPE)?|IF\s*BLOCKED|STATUS|HOW\s*TO\s*VERIFY|ASSUMPTIONS|QUESTIONS|PROPOSED\s*DELETIONS)(?:\*\*)?\s*:\s*(.*)$/i;
  let currentKey = null;
  let buffer = [];

  const flush = () => {
    if (currentKey) {
      sections[currentKey] = buffer.join('\n').trim();
    }
    buffer = [];
  };

  for (const line of String(text || '').split(/\r?\n/)) {
    const stripped = line.replace(/^#{1,4}\s+/, '').trim();
    const match = stripped.match(headingRe);
    if (match) {
      flush();
      const rawKey = match[1].toUpperCase().replace(/\s+/g, ' ');
      if (rawKey.startsWith('CREATED')) currentKey = 'CREATED';
      else if (rawKey.startsWith('CONSTRAINTS')) currentKey = 'CONSTRAINTS';
      else currentKey = rawKey;
      if (match[2] && match[2].trim()) {
        buffer.push(match[2].trim());
      }
    } else if (currentKey) {
      if (/^REPORT\s+BACK\b/i.test(stripped)) {
        flush();
      } else {
        buffer.push(line);
      }
    }
  }
  flush();
  return sections;
}

export function parseBriefText(text, homeDir) {
  const sections = extractLabeledSections(text);
  const goal = sections.GOAL
    ? redactText(sections.GOAL.replace(/\s+/g, ' '), LIMITS.briefGoal, { homeDir })
    : redactText(String(text || '').replace(/\s+/g, ' ').trim(), LIMITS.briefGoal, { homeDir });
  const context = splitListLines(sections.CONTEXT).map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));
  const create = splitListLines(sections.CREATE || sections.CREATED).map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));
  const doneWhenItems = splitListLines(sections['DONE WHEN']);
  const doneWhen = doneWhenItems.map((label, idx) => ({
    id: `dw-${idx + 1}`,
    label: redactText(label, LIMITS.arrayEntry, { homeDir }),
    state: 'pending',
  }));
  const constraints = splitListLines(sections.CONSTRAINTS).map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));
  const ifBlocked = sections['IF BLOCKED']
    ? redactText(sections['IF BLOCKED'].replace(/\s+/g, ' '), LIMITS.arrayEntry, { homeDir })
    : 'Return a QUESTIONS block.';

  return { goal, context, create, doneWhen, constraints, ifBlocked };
}

export function parseReportBack(text, timestamp, homeDir) {
  if (!/REPORT\s+BACK/i.test(String(text || ''))) return null;
  const sections = extractLabeledSections(text);
  const statusRaw = (sections.STATUS || '').replace(/[*_`]/g, '').trim().toLowerCase();
  let status = 'partial';
  if (/\bblocked\b/.test(statusRaw)) status = 'blocked';
  else if (/\bpartial\b/.test(statusRaw)) status = 'partial';
  else if (/\bdone\b|\bpass(?:ed)?\b|\bcomplete(?:d)?\b|\bsuccess\b/.test(statusRaw)) status = 'done';

  const createdOrChanged = splitListLines(sections.CREATED || sections.CREATE)
    .map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));
  const howToVerify = redactText((sections['HOW TO VERIFY'] || '').replace(/\s+/g, ' ').trim(), LIMITS.howToVerify, { homeDir });
  const assumptions = splitListLines(sections.ASSUMPTIONS)
    .map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));
  const questions = splitListLines(sections.QUESTIONS)
    .map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));
  const proposedDeletions = splitListLines(sections['PROPOSED DELETIONS'])
    .map((s) => redactText(s, LIMITS.arrayEntry, { homeDir }));

  return {
    status,
    createdOrChanged,
    howToVerify,
    assumptions,
    questions,
    proposedDeletions,
    reportedAt: timestamp,
  };
}

export function parseQuestionsBlock(text, homeDir) {
  const sections = extractLabeledSections(text);
  if (!sections.QUESTIONS) return [];
  return splitListLines(sections.QUESTIONS).map((q) => redactText(q, LIMITS.blockedQuestion, { homeDir }));
}

export function isCorrectiveFeedback(text) {
  return SEND_BACK_RE.test(String(text || ''));
}

export function isVerifyCommand(cmd) {
  return VERIFY_CMD_RE.test(String(cmd || ''));
}

function cleanUserPrompt(raw) {
  let text = String(raw || '').trim();
  const reqMatch = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  if (reqMatch) text = reqMatch[1].trim();
  const msgMatch = text.match(/\[Message\][^\n]*content=([\s\S]*?)(?:<\/SYSTEM_MESSAGE>|$)/i);
  if (msgMatch) text = msgMatch[1].trim();
  return text.replace(/\s+/g, ' ').trim();
}

function extractSenderId(raw) {
  const match = String(raw || '').match(/\bsender=([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function inferLabel(prompt, fallback) {
  const cleaned = String(prompt || '')
    .replace(/^\/chief-of-staff\s*/i, '')
    .replace(/^GOAL:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > 52 ? `${cleaned.slice(0, 51)}…` : cleaned;
}

function inferAgentName(args, promptText) {
  const explicit = args?.agentName || args?.agent_name || args?.Name || args?.name || args?.SubagentType || args?.subagent_type || args?.role;
  if (typeof explicit === 'string' && explicit.trim()) {
    return sanitizeSlug(explicit.trim().toLowerCase(), 'agent');
  }
  const roleHint = String(promptText || '').match(/\b(chief-of-staff|ux-designer|design-systems|systems-architect|data-architect|frontend-developer|swift-macos-engineer|voice-ai-engineer|privacy-engineer|watcher-engineer)\b/i);
  if (roleHint) return roleHint[1].toLowerCase();
  return 'subagent';
}

function extractDeliverablesFromCreate(createList) {
  const out = [];
  for (const item of createList) {
    const pathMatch = item.match(/`([^`]+)`/);
    if (pathMatch) {
      out.push(pathMatch[1]);
    } else {
      out.push(item.split(/\s+[—–-]\s+/)[0].trim());
    }
  }
  return out.filter(Boolean).slice(0, 20);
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

export function createSessionDraft({ id, source, filePath, mtimeMs = Date.now(), label }) {
  const nowIso = new Date(mtimeMs).toISOString();
  return {
    id,
    source,
    filePath,
    label: label || id,
    prompt: '',
    phase: 'orient',
    startedAt: nowIso,
    updatedAt: nowIso,
    hasTimestamp: false,
    clarifyingQuestions: [],
    clarifyingAnswers: [],
    totalAgentRuns: 0,
    tasks: [],
    taskById: new Map(),
    taskByAgentId: new Map(),
    extraAgents: new Map(),
    warnings: [],
    lastInvokedTaskId: null,
    taskSeq: 0,
  };
}

function findMatchingTask(draft, { agentId, agentName } = {}) {
  if (agentId && draft.taskByAgentId.has(agentId)) {
    return draft.taskByAgentId.get(agentId);
  }
  if (agentName) {
    for (let i = draft.tasks.length - 1; i >= 0; i -= 1) {
      if (draft.tasks[i].agentName === agentName) return draft.tasks[i];
    }
  }
  if (draft.lastInvokedTaskId && draft.taskById.has(draft.lastInvokedTaskId)) {
    return draft.taskById.get(draft.lastInvokedTaskId);
  }
  for (let i = draft.tasks.length - 1; i >= 0; i -= 1) {
    const t = draft.tasks[i];
    if (t.status !== 'done' && t.status !== 'partial') return t;
  }
  return draft.tasks.length > 0 ? draft.tasks[draft.tasks.length - 1] : null;
}

function touchTaskElapsed(task, timestamp) {
  if (task.startedAt) {
    const diff = Date.parse(timestamp) - Date.parse(task.startedAt);
    if (Number.isFinite(diff) && diff >= 0) {
      task.elapsedMs = Math.max(task.elapsedMs, Math.round(diff));
    }
  }
  task.updatedAt = timestamp;
}

function makeEvent(draft, kind, summary, timestamp, extra = {}) {
  return {
    kind,
    phase: extra.phase || draft.phase,
    timestamp,
    summary,
    ...(extra.taskId ? { taskId: extra.taskId } : {}),
    ...(extra.agentName ? { agentName: extra.agentName } : {}),
    ...(extra.payload ? { payload: extra.payload } : {}),
  };
}

function updateDraftTimestamps(draft, timestamp) {
  if (!draft.hasTimestamp) {
    draft.startedAt = timestamp;
    draft.hasTimestamp = true;
  }
  if (Date.parse(timestamp) >= Date.parse(draft.updatedAt)) {
    draft.updatedAt = timestamp;
  }
}

export function applyToolCallToDraft(draft, toolCall, timestamp, options = {}) {
  const homeDir = options.homeDir;
  const rawName = toolCall?.name || toolCall?.tool || '';
  const name = String(rawName).trim();
  const args = (toolCall?.args && typeof toolCall.args === 'object')
    ? toolCall.args
    : (toolCall?.input && typeof toolCall.input === 'object')
      ? toolCall.input
      : {};
  const events = [];
  if (!name) return events;

  updateDraftTimestamps(draft, timestamp);

  if (name === 'update_steps') {
    const steps = Array.isArray(args.Steps) ? args.Steps : Array.isArray(args.steps) ? args.steps : [];
    let completed = 0;
    let hasVerify = false;
    for (const step of steps) {
      const label = typeof step === 'string' ? step : String(step?.title || step?.label || step?.text || '');
      const state = typeof step === 'object' ? String(step?.status || step?.state || '').toLowerCase() : '';
      if (/(done|complete|completed|pass|passed)/i.test(state)) completed += 1;
      if (/(verify|test|lint|check|review)/i.test(label) && !/(done|complete|completed)/i.test(state)) {
        hasVerify = true;
      }
    }
    const nextPhase = hasVerify ? 'verify' : 'plan';
    if (draft.phase !== nextPhase) {
      draft.phase = nextPhase;
      events.push(makeEvent(draft, 'phase_changed', `Phase moved to ${nextPhase}.`, timestamp, { phase: nextPhase }));
    }
    if (steps.length > 0) {
      const pct = Math.min(95, Math.round((completed / steps.length) * 100));
      const active = findMatchingTask(draft);
      if (active && active.status !== 'done' && active.status !== 'partial') {
        active.progress = Math.max(active.progress, pct);
        touchTaskElapsed(active, timestamp);
        events.push(makeEvent(draft, 'task_updated', `Updated progress for ${active.title} (${active.progress}%).`, timestamp, {
          taskId: active.id,
          agentName: active.agentName,
          payload: { id: active.id, progress: active.progress, status: active.status, phase: draft.phase },
        }));
      }
    }
    return events;
  }

  if (name === 'define_subagent') {
    const agentName = sanitizeSlug(String(args.Name || args.name || 'subagent').toLowerCase(), 'agent');
    const colorRaw = String(args.Color || args.color || '').toLowerCase();
    const spec = {
      name: agentName,
      description: redactText(args.Description || args.description || args.Instructions || `Dynamic subagent ${agentName}`, LIMITS.arrayEntry, { homeDir }),
      disallowedTools: [],
      color: VALID_COLORS.has(colorRaw) ? colorRaw : 'slate',
      tier: 'other',
      isHub: false,
      sourcePath: 'runtime:define_subagent',
      sectorIndex: 0,
    };
    draft.extraAgents.set(agentName, spec);
    events.push(makeEvent(draft, 'session_updated', `Defined subagent ${agentName}.`, timestamp, { agentName }));
    return events;
  }

  if (name === 'invoke_subagent' || name === 'Task' || name === 'Agent') {
    const promptText = String(args.Prompt || args.prompt || args.Message || args.message || args.brief || args.description || '');
    const agentName = inferAgentName(args, promptText);
    const brief = parseBriefText(promptText, homeDir);
    draft.taskSeq += 1;
    const taskId = `t${draft.taskSeq}`;
    const explicitId = args.agentId || args.agent_id || args.Id || args.id || `${draft.id}-${taskId}`;
    const titleRaw = args.Title || args.title || args.Name || args.description || brief.goal || `Task ${taskId}`;
    const title = redactText(String(titleRaw).replace(/\s+/g, ' ').trim(), 120, { homeDir });
    const deliverables = extractDeliverablesFromCreate(brief.create);
    const dependsOn = Array.isArray(args.dependsOn)
      ? args.dependsOn.map((d) => String(d))
      : [];

    const task = {
      id: taskId,
      title: title || `Task ${taskId}`,
      agentName,
      agentId: String(explicitId),
      status: 'briefing',
      phase: 'delegate',
      dependsOn,
      deliverables,
      progress: 15,
      round: 0,
      escalated: false,
      startedAt: timestamp,
      updatedAt: timestamp,
      completedAt: null,
      elapsedMs: 0,
      brief,
      reportBack: null,
      archived: false,
    };

    draft.tasks.push(task);
    draft.taskById.set(task.id, task);
    draft.taskByAgentId.set(task.agentId, task);
    draft.lastInvokedTaskId = task.id;
    draft.totalAgentRuns += 1;
    draft.phase = 'delegate';

    // Move briefed task to working to reflect active dispatch.
    task.status = 'working';
    if (!draft.prompt && brief.goal) {
      draft.prompt = redactText(brief.goal, LIMITS.prompt, { homeDir });
      draft.label = inferLabel(draft.prompt, draft.id);
    }

    events.push(makeEvent(draft, 'agent_dispatched', `Dispatched ${agentName}: ${task.title}`, timestamp, {
      taskId: task.id,
      agentName: task.agentName,
      phase: 'delegate',
      payload: {
        id: task.id,
        title: task.title,
        agentName: task.agentName,
        agentId: task.agentId,
        status: task.status,
        phase: task.phase,
        progress: task.progress,
      },
    }));
    return events;
  }

  if (name === 'send_message' || name === 'SendMessage') {
    const messageText = String(args.Message || args.message || args.content || '');
    const recipient = String(args.Recipient || args.recipient || args.to || '').trim();
    const sender = String(args.Sender || args.sender || '').trim();
    const matchedTask = findMatchingTask(draft, {
      agentId: recipient || sender || undefined,
    });

    const msgEvents = applyMessageTextToDraft(draft, messageText, timestamp, {
      homeDir,
      task: matchedTask,
      fromParent: Boolean(recipient && matchedTask && recipient === matchedTask.agentId),
      recipient,
    });
    return msgEvents;
  }

  if (name === 'ask_question' || name === 'AskUserQuestion') {
    const questionsRaw = Array.isArray(args.Questions)
      ? args.Questions
      : Array.isArray(args.questions)
        ? args.questions
        : args.Question || args.question
          ? [args.Question || args.question]
          : [];
    const extracted = questionsRaw
      .map((q) => (typeof q === 'string' ? q : q?.question || q?.text || q?.prompt || ''))
      .map((q) => redactText(String(q).trim(), LIMITS.arrayEntry, { homeDir }))
      .filter(Boolean);

    const hasActiveTask = draft.tasks.some((t) => t.status === 'briefing' || t.status === 'working' || t.status === 'verifying');
    draft.phase = hasActiveTask ? 'questions' : 'clarify';
    for (const q of extracted) {
      if (!draft.clarifyingQuestions.includes(q)) {
        draft.clarifyingQuestions.push(q);
      }
    }
    const summary = extracted[0]
      ? redactText(`Question raised: ${extracted[0]}`, LIMITS.summary, { homeDir })
      : 'Clarifying question raised.';
    events.push(makeEvent(draft, 'question_raised', summary, timestamp, { phase: draft.phase }));
    return events;
  }

  if (name === 'run_command' || name === 'read_file' || name === 'Bash' || name === 'Read') {
    const active = findMatchingTask(draft);
    if (!active) return events;
    touchTaskElapsed(active, timestamp);

    const cmd = name === 'run_command' || name === 'Bash'
      ? String(args.CommandLine || args.command || args.cmd || '')
      : '';
    if (cmd && isVerifyCommand(cmd) && active.status !== 'done' && active.status !== 'partial' && active.status !== 'blocked') {
      active.status = 'verifying';
      active.phase = 'verify';
      active.progress = Math.max(active.progress, 80);
      draft.phase = 'verify';
      events.push(makeEvent(draft, 'task_updated', `Verifying ${active.agentName} via command check.`, timestamp, {
        taskId: active.id,
        agentName: active.agentName,
        phase: 'verify',
        payload: { id: active.id, status: 'verifying', phase: 'verify', progress: active.progress },
      }));
    }
    return events;
  }

  return events;
}

export function applyMessageTextToDraft(draft, messageText, timestamp, options = {}) {
  const homeDir = options.homeDir;
  const text = String(messageText || '');
  const events = [];
  const task = options.task || findMatchingTask(draft, { agentId: options.senderId });
  const hasReport = /REPORT\s+BACK/i.test(text);
  const questions = parseQuestionsBlock(text, homeDir);

  if (hasReport) {
    const report = parseReportBack(text, timestamp, homeDir);
    if (task && report) {
      task.reportBack = report;
      touchTaskElapsed(task, timestamp);
      if (report.status === 'blocked') {
        task.status = 'blocked';
        task.blockedQuestion = report.questions[0] || redactText('Blocked awaiting clarification.', LIMITS.blockedQuestion, { homeDir });
        task.phase = 'questions';
        draft.phase = 'questions';
        events.push(makeEvent(draft, 'question_raised', `Blocked: ${task.blockedQuestion}`, timestamp, {
          taskId: task.id,
          agentName: task.agentName,
          phase: 'questions',
          payload: { id: task.id, status: 'blocked', blockedQuestion: task.blockedQuestion, reportBack: report },
        }));
      } else {
        task.status = report.status === 'partial' ? 'partial' : 'done';
        task.progress = report.status === 'partial' ? Math.max(task.progress, 75) : 100;
        task.completedAt = timestamp;
        task.blockedQuestion = undefined;
        for (const check of task.brief.doneWhen) {
          if (report.status === 'done' && check.state === 'pending') check.state = 'pass';
        }
        const allFinished = draft.tasks.length > 0 && draft.tasks.every((t) => t.status === 'done' || t.status === 'partial');
        draft.phase = allFinished ? 'close-out' : 'verify';
        task.phase = 'verify';
        events.push(makeEvent(draft, 'report_received', `Report received from ${task.agentName} (${report.status}).`, timestamp, {
          taskId: task.id,
          agentName: task.agentName,
          phase: draft.phase,
          payload: { id: task.id, status: task.status, progress: task.progress, reportBack: report },
        }));
      }
    }
    return events;
  }

  if (questions.length > 0) {
    if (task) {
      task.status = 'blocked';
      task.phase = 'questions';
      task.blockedQuestion = questions[0];
      touchTaskElapsed(task, timestamp);
    }
    draft.phase = 'questions';
    events.push(makeEvent(draft, 'question_raised', `Questions raised: ${questions[0]}`, timestamp, {
      taskId: task?.id,
      agentName: task?.agentName,
      phase: 'questions',
      ...(task ? { payload: { id: task.id, status: 'blocked', blockedQuestion: task.blockedQuestion } } : {}),
    }));
    return events;
  }

  if (task && (options.fromParent || isCorrectiveFeedback(text)) && isCorrectiveFeedback(text)) {
    task.round += 1;
    task.completedAt = null;
    touchTaskElapsed(task, timestamp);
    const snippet = redactText(text.replace(/\s+/g, ' ').trim(), LIMITS.blockedQuestion, { homeDir });
    if (task.round >= 2) {
      task.escalated = true;
      task.status = 'blocked';
      task.phase = 'questions';
      task.blockedQuestion = snippet || `Escalated after send-back round ${task.round}.`;
      draft.phase = 'questions';
    } else {
      task.status = 'working';
      task.phase = 'delegate';
      task.progress = Math.min(task.progress, 60);
      task.blockedQuestion = undefined;
      draft.phase = 'delegate';
    }
    events.push(makeEvent(
      draft,
      'send_back',
      task.escalated
        ? `Escalated ${task.agentName} after round ${task.round} send-back.`
        : `Sent back ${task.agentName} (round ${task.round}).`,
      timestamp,
      {
        taskId: task.id,
        agentName: task.agentName,
        phase: task.phase,
        payload: {
          id: task.id,
          status: task.status,
          round: task.round,
          escalated: task.escalated,
          ...(task.blockedQuestion ? { blockedQuestion: task.blockedQuestion } : {}),
        },
      },
    ));
    return events;
  }

  return events;
}

/**
 * Extracts tool calls from an Antigravity JSONL record (supports both nested
 * `tool_calls` arrays and single `{ name/tool, args/input }` records).
 */
function extractToolCalls(record) {
  const calls = [];
  if (Array.isArray(record.tool_calls)) {
    for (const tc of record.tool_calls) {
      if (tc && typeof tc === 'object') calls.push(tc);
    }
  }
  if (record.tool_call && typeof record.tool_call === 'object') {
    calls.push(record.tool_call);
  }
  if (calls.length === 0 && (typeof record.name === 'string' || typeof record.tool === 'string')) {
    calls.push(record);
  }
  return calls;
}

function captureAgentIdFromResult(draft, content) {
  if (!draft.lastInvokedTaskId) return;
  const task = draft.taskById.get(draft.lastInvokedTaskId);
  if (!task) return;
  const text = typeof content === 'string' ? content : '';
  const match = text.match(/(?:conversation[_\s-]?id|agent[_\s-]?id|id)\s*[:=]\s*["']?([a-f0-9-]{8,36})["']?/i);
  if (match && match[1]) {
    const newId = match[1];
    draft.taskByAgentId.delete(task.agentId);
    task.agentId = newId;
    draft.taskByAgentId.set(newId, task);
  }
}

export function applyAntigravityRecord(draft, record, options = {}) {
  const homeDir = options.homeDir;
  const timestamp = extractTimestamp(record, draft.updatedAt);
  const events = [];

  updateDraftTimestamps(draft, timestamp);

  // Capture initial prompt from user or first system message.
  if (typeof record.content === 'string' && record.content.trim()) {
    const recType = String(record.type || record.role || '').toUpperCase();
    if (!draft.prompt && (recType === 'USER_INPUT' || recType === 'USER' || recType === 'SYSTEM_MESSAGE')) {
      const cleaned = cleanUserPrompt(record.content);
      if (cleaned) {
        draft.prompt = redactText(cleaned, LIMITS.prompt, { homeDir });
        draft.label = inferLabel(draft.prompt, draft.id);
      }
    }

    if (recType === 'GENERIC' || recType === 'TOOL_RESULT') {
      captureAgentIdFromResult(draft, record.content);
    }

    if (recType === 'SYSTEM_MESSAGE' && (/REPORT\s+BACK/i.test(record.content) || /(?:^|\n)\s*(?:\*\*)?QUESTIONS(?:\*\*)?\s*:/i.test(record.content))) {
      const senderId = extractSenderId(record.content);
      events.push(...applyMessageTextToDraft(draft, record.content, timestamp, { homeDir, senderId }));
    }
  }

  const toolCalls = extractToolCalls(record);
  for (const tc of toolCalls) {
    events.push(...applyToolCallToDraft(draft, tc, timestamp, { homeDir }));
  }

  return events;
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
  const top = candidates.slice(0, MAX_ANTIGRAVITY_DIRS);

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
