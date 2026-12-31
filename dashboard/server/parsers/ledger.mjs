import { LIMITS, redactText } from '../redact.mjs';
import { cleanTitle, isRealQuestion, parseBrief, parseReport } from './text.mjs';

/**
 * The logs never say how far along an agent is, so there are only three honest
 * values: not started, started, finished.
 */
export const PROGRESS = Object.freeze({ queued: 0, started: 50, done: 100 });
export const TITLE_MAX = 120;
const RUNNING = new Set(['briefing', 'working', 'verifying', 'returning']);
const REPORTED_EVIDENCE = 'Reported by the agent, not checked by the watcher.';

export function isRunning(task) {
  return RUNNING.has(task.status);
}

export function createSessionDraft({ id, source, filePath, mtimeMs = Date.now(), label = '', project = {} }) {
  const nowIso = new Date(mtimeMs).toISOString();
  return {
    id,
    source,
    filePath,
    label,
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
    project: { folder: null, root: null, branch: null, cwd: null, paths: new Map(), dirs: new Map(), ...project },
    // Evidence the phase is derived from.
    openQuestion: false,
    planSeen: false,
    turnOpen: false,
    newRequest: false,
    dispatchCount: 0,
    // Parser scratch space: tool calls waiting for a result, notices already applied.
    calls: new Map(),
    seen: new Set(),
  };
}

export function noteTimestamp(draft, timestamp) {
  if (!timestamp) return;
  if (!draft.hasTimestamp) {
    // Before the first dated record these held the file's mtime, which is not activity.
    draft.startedAt = timestamp;
    draft.updatedAt = timestamp;
    draft.hasTimestamp = true;
  } else if (Date.parse(timestamp) > Date.parse(draft.updatedAt)) {
    draft.updatedAt = timestamp;
  }
}

/** True the first time a key is seen. The same notice is logged up to four times. */
export function markOnce(draft, key) {
  if (draft.seen.has(key)) return false;
  draft.seen.add(key);
  if (draft.seen.size > 2000) draft.seen.delete(draft.seen.values().next().value);
  return true;
}

export function makeEvent(kind, summary, timestamp, { task, payload, homeDir } = {}) {
  return {
    kind,
    timestamp,
    summary: redactText(summary, LIMITS.summary, { homeDir }),
    ...(task ? { taskId: task.id, agentName: task.agentName } : {}),
    ...(payload ? { payload } : {}),
  };
}

function taskPayload(task) {
  return {
    id: task.id,
    title: task.title,
    agentName: task.agentName,
    agentId: task.agentId,
    status: task.status,
    phase: task.phase,
    progress: task.progress,
    round: task.round,
    escalated: task.escalated,
    startedAt: task.startedAt,
    completedAt: task.completedAt,
    elapsedMs: task.elapsedMs,
    deliverables: task.deliverables,
    ...(task.blockedQuestion ? { blockedQuestion: task.blockedQuestion } : {}),
    ...(task.reportBack ? { reportBack: task.reportBack } : {}),
  };
}

function taskEvent(kind, summary, timestamp, task, homeDir) {
  return makeEvent(kind, summary, timestamp, { task, payload: taskPayload(task), homeDir });
}

/** Records a new agent launch. */
export function openTask(draft, { agentName, agentId, title, prompt, callId, dependsOn = [], timestamp, homeDir }) {
  const { brief, deliverables, hasGoal } = parseBrief(prompt, homeDir);
  const id = `t${draft.tasks.length + 1}`;
  const task = {
    id,
    title: title({ brief, hasGoal }) || brief.goal.slice(0, TITLE_MAX) || agentName,
    agentName,
    agentId: agentId || `${draft.id}-${id}`,
    status: 'working',
    phase: 'delegate',
    dependsOn,
    deliverables,
    progress: PROGRESS.started,
    round: 0,
    escalated: false,
    startedAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
    elapsedMs: 0,
    brief,
    reportBack: null,
    archived: false,
    // Server-side only: redactTaskNode() never copies it out.
    run: { startedMs: Date.parse(timestamp), priorMs: 0, lastMs: 0, activityMs: 0, callId, cause: null, dispatch: 0 },
  };
  draft.tasks.push(task);
  draft.taskById.set(id, task);
  draft.taskByAgentId.set(task.agentId, task);
  draft.totalAgentRuns += 1;
  noteDispatch(draft, task);
  return [taskEvent('agent_dispatched', `Dispatched ${agentName}: ${task.title}`, timestamp, task, homeDir)];
}

function noteDispatch(draft, task) {
  draft.dispatchCount += 1;
  draft.newRequest = false;
  task.run.dispatch = draft.dispatchCount;
}

export function bindAgentId(draft, task, agentId) {
  if (!agentId || task.agentId === agentId) return;
  draft.taskByAgentId.delete(task.agentId);
  task.agentId = agentId;
  draft.taskByAgentId.set(agentId, task);
}

/**
 * Ends the current run and adds up the time the agent actually ran, leaving out
 * the gaps between rounds. Calling it again only corrects the last run's length.
 */
export function settleRunTime(task, timestamp, durationMs) {
  const { run } = task;
  if (run.startedMs !== null) {
    const measured = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : Date.parse(timestamp) - run.startedMs;
    run.lastMs = Math.max(0, Math.round(measured) || 0);
    run.priorMs += run.lastMs;
    run.startedMs = null;
  } else if (Number.isFinite(durationMs) && durationMs > 0) {
    // The harness's own figure arrives after the hand-back: prefer it to ours.
    run.priorMs += Math.round(durationMs) - run.lastMs;
    run.lastMs = Math.round(durationMs);
  }
  task.elapsedMs = run.priorMs;
}

/** Last sign of life: the session's own log, or the log of an agent it is waiting for. */
export function lastActivityMs(draft) {
  return Math.max(Date.parse(draft.updatedAt) || 0, ...draft.tasks.map((task) => task.run.activityMs));
}

/** A running agent's clock keeps going, but only as far as the logs prove. */
export function liveTaskTimes(draft, task) {
  if (!isRunning(task) || task.run?.startedMs == null) return { elapsedMs: task.elapsedMs, updatedAt: task.updatedAt };
  const { startedMs, priorMs, activityMs } = task.run;
  const lastProof = Math.max(Date.parse(draft.updatedAt) || 0, activityMs, startedMs);
  const updatedMs = Math.max(Date.parse(task.updatedAt) || 0, activityMs);
  return { elapsedMs: priorMs + (lastProof - startedMs), updatedAt: new Date(updatedMs).toISOString() };
}

function settle(draft, task, { status, cause, question, timestamp, durationMs }) {
  settleRunTime(task, timestamp, durationMs);
  task.status = status;
  task.phase = status === 'blocked' ? 'questions' : 'verify';
  task.progress = status === 'done' ? PROGRESS.done : PROGRESS.started;
  task.completedAt = status === 'blocked' ? null : timestamp;
  task.updatedAt = timestamp;
  task.blockedQuestion = status === 'blocked' ? question : undefined;
  task.escalated = status === 'blocked' && cause === 'report' && task.round >= 2;
  task.run.cause = cause;
  task.run.dispatch = draft.dispatchCount;
}

/** The agent handed back. `text` is its final message, or empty when only the harness said it finished. */
export function completeTask(draft, task, { text = '', timestamp, durationMs, homeDir }) {
  const parsed = parseReport(text, timestamp, homeDir);
  const status = parsed?.claimed ?? 'done';
  const question = status === 'blocked'
    ? parsed.report.questions.find(isRealQuestion) || parsed.statusLine || 'Blocked. The report does not say why.'
    : undefined;

  settle(draft, task, { status, cause: 'report', question, timestamp, durationMs });
  task.reportBack = parsed?.report ?? null;
  if (parsed && task.deliverables.length === 0) task.deliverables = parsed.createdPaths;
  if (parsed?.claimed === 'done') {
    for (const check of task.brief.doneWhen) {
      check.state = 'pass';
      check.evidence = REPORTED_EVIDENCE;
    }
  }

  if (status === 'blocked') {
    return [taskEvent('question_raised', `Blocked: ${question}`, timestamp, task, homeDir)];
  }
  const summary = parsed ? `Report received from ${task.agentName} (${status}).` : `${task.agentName} finished without a report.`;
  return [taskEvent('report_received', summary, timestamp, task, homeDir)];
}

/** The run ended without a result: an error, a refused launch or a stop. Never shown as done. */
export function failTask(draft, task, { reason, timestamp, durationMs, homeDir }) {
  settle(draft, task, {
    status: 'blocked',
    cause: 'failure',
    question: redactText(reason, LIMITS.blockedQuestion, { homeDir }),
    timestamp,
    durationMs,
  });
  task.phase = 'delegate';
  return [taskEvent('task_updated', `${task.agentName}: ${reason}`, timestamp, task, homeDir)];
}

/** A follow-up to an agent that had already stopped starts its next round. */
export function reopenTask(draft, task, { timestamp, callId = null, homeDir }) {
  settleRunTime(task, timestamp);
  task.round += 1;
  task.status = 'working';
  task.phase = 'delegate';
  task.progress = PROGRESS.started;
  task.completedAt = null;
  task.blockedQuestion = undefined;
  task.escalated = false;
  task.updatedAt = timestamp;
  for (const check of task.brief.doneWhen) {
    check.state = 'pending';
    delete check.evidence;
  }
  Object.assign(task.run, { startedMs: Date.parse(timestamp), activityMs: 0, callId, cause: null });
  noteDispatch(draft, task);
  return [taskEvent('send_back', `Sent back to ${task.agentName} (round ${task.round}).`, timestamp, task, homeDir)];
}

/** A free-text message from an agent: it may be the final one, so wait for its own log to end. */
export function markReturning(task, { timestamp, homeDir }) {
  task.status = 'returning';
  touchTask(task, timestamp);
  return [taskEvent('task_updated', `${task.agentName} sent a message back.`, timestamp, task, homeDir)];
}

export function touchTask(task, timestamp) {
  if (Date.parse(timestamp) > Date.parse(task.updatedAt)) task.updatedAt = timestamp;
}

/** Records the questions put to the user. Returns [] when none of them is a real question. */
export function raiseQuestions(draft, rawQuestions, { timestamp, homeDir }) {
  const questions = rawQuestions
    .filter(isRealQuestion)
    .map((q) => redactText(String(q).replace(/\s+/g, ' ').trim(), LIMITS.arrayEntry, { homeDir }));
  if (questions.length === 0) return [];
  draft.openQuestion = true;
  for (const question of questions) {
    if (!draft.clarifyingQuestions.includes(question)) {
      draft.clarifyingQuestions.push(question);
      draft.clarifyingAnswers.push('');
    }
  }
  return [makeEvent('question_raised', `Question raised: ${questions[0]}`, timestamp, { homeDir })];
}

const NO_ANSWER = 'No answer recorded';

/** Answers in question order, so index N answers question N. Questions still open are left off the end. */
export function alignedAnswers(draft) {
  const answers = draft.clarifyingAnswers.map((answer) => answer || NO_ANSWER);
  while (answers.length > 0 && answers[answers.length - 1] === NO_ANSWER) answers.pop();
  return answers;
}

/** `answers` lines up with the questions of the latest ask. Empty when the user dismissed it. */
export function answerQuestions(draft, questions, answers, { timestamp, homeDir }) {
  draft.openQuestion = false;
  let answered = 0;
  questions.forEach((raw, idx) => {
    const question = redactText(String(raw).replace(/\s+/g, ' ').trim(), LIMITS.arrayEntry, { homeDir });
    const at = draft.clarifyingQuestions.indexOf(question);
    const answer = redactText(String(answers[idx] ?? '').replace(/\s+/g, ' ').trim(), LIMITS.arrayEntry, { homeDir });
    if (at === -1 || !answer) return;
    draft.clarifyingAnswers[at] = answer;
    answered += 1;
  });
  if (answered === 0) return [];
  draft.planSeen = true;
  return [makeEvent('question_answered', `Answered ${answered} question${answered === 1 ? '' : 's'}.`, timestamp, { homeDir })];
}

/** Keeps the first thing the user typed as the session's prompt and label. */
export function notePrompt(draft, rawText, homeDir) {
  const prompt = cleanTitle(rawText, LIMITS.prompt, homeDir);
  if (!prompt) return;
  if (!draft.prompt) {
    draft.prompt = prompt;
    draft.label = prompt.length > 52 ? `${prompt.slice(0, 51)}…` : prompt;
  }
  if (draft.tasks.length > 0 && !draft.tasks.some(isRunning)) draft.newRequest = true;
}

function derivePhase(draft) {
  const { tasks } = draft;
  if (draft.openQuestion) return tasks.length > 0 ? 'questions' : 'clarify';
  if (tasks.length === 0) return draft.planSeen ? 'plan' : 'orient';
  // A blocked report waits for an answer until the next dispatch shows the job moved on.
  const waiting = tasks.some((t) => t.status === 'blocked' && t.run.cause === 'report' && t.run.dispatch === draft.dispatchCount);
  if (waiting) return 'questions';
  if (tasks.some(isRunning)) return 'delegate';
  if (!draft.turnOpen) return 'close-out';
  return draft.newRequest ? 'orient' : 'verify';
}

/** Recomputes the phase from the evidence and stamps it on the events of this record. */
export function finishRecord(draft, events, timestamp) {
  const next = derivePhase(draft);
  if (next !== draft.phase) {
    draft.phase = next;
    events.push(makeEvent('phase_changed', `Phase moved to ${next}.`, timestamp || draft.updatedAt));
  }
  return events.map((event) => ({ ...event, phase: next }));
}
