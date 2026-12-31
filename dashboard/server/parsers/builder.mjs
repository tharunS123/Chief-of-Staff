import path from 'node:path';
import { redactPath, redactSnapshot } from '../redact.mjs';
import { sortAndIndexAgents } from './frontmatter.mjs';
import { unavailableGitSummary } from './git.mjs';

export const EVENT_BUFFER_SIZE = 100;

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

/**
 * Builds a canonical, redacted MissionControlSnapshot for a live session draft.
 */
export function buildSnapshot({
  draft,
  manifestAgents,
  gitSummary,
  watchedRepo,
  homeDir,
  revision = 1,
  recentEvents = [],
  warnings = [],
}) {
  const repoName = path.basename(watchedRepo) || 'repo';
  const repoPathRedacted = redactPath(watchedRepo, 240, { homeDir });
  const nowIso = new Date().toISOString();

  const tasks = (draft?.tasks || []).map((task) => {
    const round = Math.max(0, Math.round(Number(task.round) || 0));
    const escalated = Boolean(task.escalated);
    const status = escalated && round >= 2 ? 'blocked' : task.status;
    return {
      ...task,
      round,
      escalated,
      status,
      progress: Math.max(0, Math.min(100, Math.round(Number(task.progress) || 0))),
    };
  });

  const agents = reconcileAgents(manifestAgents, draft?.extraAgents, tasks);
  const counts = computeCounts(tasks);
  const activeAgentCount = counts.working + counts.verifying;

  const rawSnapshot = {
    schemaVersion: '1.0',
    mode: 'live',
    revision,
    generatedAt: nowIso,
    session: {
      id: draft.id,
      label: draft.label || draft.id,
      source: draft.source,
      repoName,
      repoPathRedacted,
      prompt: draft.prompt || '',
      jobSize: inferJobSize(tasks),
      phase: draft.phase || 'orient',
      startedAt: draft.startedAt || nowIso,
      updatedAt: draft.updatedAt || nowIso,
      clarifyingQuestions: draft.clarifyingQuestions || [],
      clarifyingAnswers: draft.clarifyingAnswers || [],
      activeAgentCount,
      totalAgentRuns: Math.max(draft.totalAgentRuns || 0, tasks.length),
      git: gitSummary || unavailableGitSummary(),
    },
    agents,
    tasks,
    recentEvents: recentEvents.slice(-EVENT_BUFFER_SIZE),
    warnings: Array.from(new Set([...(warnings || []), ...(draft?.warnings || [])])).slice(0, 50),
    counts,
  };

  return redactSnapshot(rawSnapshot, { homeDir });
}

/**
 * Builds an idle repo-roster snapshot when zero transcript sessions exist.
 */
export function buildIdleSnapshot({
  manifestAgents,
  gitSummary,
  watchedRepo,
  homeDir,
  revision = 1,
  warnings = [],
}) {
  const nowIso = new Date().toISOString();
  const repoName = path.basename(watchedRepo) || 'repo';
  const idleDraft = {
    id: 'idle-roster',
    label: `${repoName} (Idle Roster)`,
    source: 'antigravity',
    prompt: '',
    phase: 'orient',
    startedAt: nowIso,
    updatedAt: nowIso,
    clarifyingQuestions: [],
    clarifyingAnswers: [],
    totalAgentRuns: 0,
    tasks: [],
    extraAgents: new Map(),
    warnings: [],
  };

  return buildSnapshot({
    draft: idleDraft,
    manifestAgents,
    gitSummary,
    watchedRepo,
    homeDir,
    revision,
    recentEvents: [],
    warnings,
  });
}
