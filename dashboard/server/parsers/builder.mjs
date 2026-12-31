import path from 'node:path';
import { redactSnapshot } from '../redact.mjs';
import { sortAndIndexAgents } from './frontmatter.mjs';
import { alignedAnswers, createSessionDraft, isRunning, lastActivityMs, liveTaskTimes } from './ledger.mjs';
import { describeProject } from './project.mjs';

export const EVENT_BUFFER_SIZE = 100;
const QUIET_AFTER_MS = 30 * 60 * 1000;

/** Job size as the Chief of Staff defines it: by how many agents the job has used so far. */
export function inferJobSize(tasks) {
  const count = Array.isArray(tasks) ? tasks.length : 0;
  if (count === 0) return 'question';
  if (count === 1) return 'small';
  if (count <= 3) return 'medium';
  return 'large';
}

export function computeCounts(tasks) {
  const counts = {
    working: 0,
    blocked: 0,
    verifying: 0,
    done: 0,
    queued: 0,
  };
  for (const task of tasks) {
    switch (task.status) {
      case 'briefing':
      case 'working':
      case 'returning':
        counts.working += 1;
        break;
      case 'blocked':
        counts.blocked += 1;
        break;
      case 'verifying':
        counts.verifying += 1;
        break;
      case 'done':
      case 'partial':
        counts.done += 1;
        break;
      case 'queued':
      default:
        counts.queued += 1;
        break;
    }
  }
  return counts;
}

/**
 * Ensures every TaskNode.agentName exists in agents (synthesizes tier: 'other', color: 'slate' when missing)
 * and keeps chief-of-staff pinned at sectorIndex 0.
 */
export function reconcileAgents(manifestAgents, extraAgentsMap, tasks) {
  const merged = new Map();
  for (const agent of manifestAgents || []) {
    if (agent?.name) merged.set(agent.name, { ...agent });
  }
  if (extraAgentsMap && typeof extraAgentsMap.values === 'function') {
    for (const extra of extraAgentsMap.values()) {
      if (extra?.name && !merged.has(extra.name)) {
        merged.set(extra.name, { ...extra });
      }
    }
  }
  for (const task of tasks || []) {
    if (task?.agentName && !merged.has(task.agentName)) {
      merged.set(task.agentName, {
        name: task.agentName,
        description: `Synthesized subagent (${task.agentName}) observed in session logs.`,
        disallowedTools: [],
        color: 'slate',
        tier: 'other',
        isHub: false,
        sourcePath: 'synthesized',
        sectorIndex: 0,
      });
    }
  }
  return sortAndIndexAgents(Array.from(merged.values()));
}

/**
 * Per-session monotonic event ring buffer (capped at 100 events).
 */
export function createEventRingBuffer(maxSize = EVENT_BUFFER_SIZE) {
  let lastSeq = 0;
  const events = [];

  return {
    push(eventDraft, sessionId) {
      lastSeq += 1;
      const evt = {
        ...eventDraft,
        seq: lastSeq,
        sessionId,
      };
      events.push(evt);
      if (events.length > maxSize) {
        events.splice(0, events.length - maxSize);
      }
      return evt;
    },

    getAll() {
      return events.slice();
    },

    getLastSeq() {
      return lastSeq;
    },

    getSince(sinceSeq) {
      if (typeof sinceSeq !== 'number' || !Number.isInteger(sinceSeq) || sinceSeq < 0) {
        return { events: [], needsSnapshot: true };
      }
      if (events.length === 0) {
        return sinceSeq === 0
          ? { events: [], needsSnapshot: false }
          : { events: [], needsSnapshot: true };
      }
      const earliestSeq = events[0].seq;
      if (sinceSeq < earliestSeq - 1 || sinceSeq > lastSeq) {
        return { events: [], needsSnapshot: true };
      }
      const missed = events.filter((e) => e.seq > sinceSeq);
      return { events: missed, needsSnapshot: false };
    },

    clear() {
      lastSeq = 0;
      events.length = 0;
    },
  };
}

/** Says so when a "working" agent has gone quiet. The log can't tell a slow agent from one that died with its session. */
function quietAgentWarnings(tasks, draft, nowMs) {
  return tasks
    .filter((task) => isRunning(task))
    .map((task) => [task, nowMs - Math.max(Date.parse(task.updatedAt) || 0, Date.parse(draft.updatedAt) || 0)])
    .filter(([, quietMs]) => quietMs > QUIET_AFTER_MS)
    .map(([task, quietMs]) => {
      const minutes = Math.round(quietMs / 60000);
      const span = minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
      return `${task.agentName} (${task.id}) has logged nothing for ${span}. It may have stopped with its session.`;
    });
}

/**
 * Builds a canonical, redacted MissionControlSnapshot for a live session draft.
 */
export function buildSnapshot({
  draft,
  manifestAgents,
  gitSummary,
  watchedRepo,
  watchedRoots = [path.resolve(watchedRepo)],
  homeDir,
  revision = 1,
  recentEvents = [],
  warnings = [],
  nowMs = Date.now(),
}) {
  const nowIso = new Date(nowMs).toISOString();
  const project = describeProject({ draft, watchedRoots, gitSummary, homeDir });

  const tasks = draft.tasks.map((task) => ({
    ...task,
    ...liveTaskTimes(draft, task),
    status: task.escalated && task.round >= 2 ? 'blocked' : task.status,
  }));

  const agents = reconcileAgents(manifestAgents, draft.extraAgents, tasks);
  const counts = computeCounts(tasks);

  const rawSnapshot = {
    schemaVersion: '1.0',
    mode: 'live',
    revision,
    generatedAt: nowIso,
    session: {
      id: draft.id,
      label: draft.label,
      source: draft.source,
      repoName: project.repoName,
      repoPathRedacted: project.repoPathRedacted,
      prompt: draft.prompt,
      jobSize: inferJobSize(tasks),
      phase: draft.phase,
      startedAt: draft.startedAt,
      updatedAt: new Date(lastActivityMs(draft)).toISOString(),
      clarifyingQuestions: draft.clarifyingQuestions,
      clarifyingAnswers: alignedAnswers(draft),
      activeAgentCount: counts.working + counts.verifying,
      totalAgentRuns: draft.totalAgentRuns,
      git: project.git,
    },
    agents,
    tasks,
    recentEvents: recentEvents.slice(-EVENT_BUFFER_SIZE),
    warnings: Array.from(new Set([...warnings, ...draft.warnings, ...quietAgentWarnings(tasks, draft, nowMs)])).slice(0, 50),
    counts,
  };

  return redactSnapshot(rawSnapshot, { homeDir });
}

/**
 * Builds an idle repo-roster snapshot when zero transcript sessions exist.
 */
export function buildIdleSnapshot({ watchedRepo, ...rest }) {
  const root = path.resolve(watchedRepo);
  const draft = createSessionDraft({
    id: 'idle-roster',
    source: 'antigravity',
    label: `${path.basename(root) || 'repo'} (Idle Roster)`,
    project: { root },
  });
  return buildSnapshot({ draft, watchedRepo, ...rest, recentEvents: [] });
}
