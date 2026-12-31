import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  BUNDLED_AGENTS,
  DEMO_SCENARIOS,
  getDemoScenario,
  type DemoScenario,
} from '../demo/scenarios';
import {
  buildEventsUrl,
  fetchHealth,
  fetchSessions,
  fetchSnapshot,
  getReconnectDelayMs,
  isValidEvent,
  isValidSnapshot,
  MissionApiError,
} from './api';
import { computeTaskCounts, isFinished, isRealQuestion } from './palette';
import type {
  HealthResponse,
  MissionControlSnapshot,
  MissionEvent,
  ModeSource,
  SessionSummary,
  TaskNode,
} from '../types/mission';

export type ReplaySpeed = 1 | 2 | 4;
export type ConnectionState = 'demo' | 'loading' | 'live' | 'offline' | 'error';
export type SessionsStatus = 'idle' | 'loading' | 'error';

/** What went wrong with the live connection. The HUD owns the wording. */
export type LiveIssue =
  | { kind: 'unreachable' }
  | { kind: 'watcher-error'; code: string }
  | { kind: 'session-gone' }
  | { kind: 'unreadable-update' };

/** How often to look for a first session while Live has nothing to watch. */
const FIRST_SESSION_POLL_MS = 5_000;

export interface LiveReducerState {
  snapshot: MissionControlSnapshot | null;
  lastSeq: number;
}

/**
 * Pure reducer applying an incoming MissionEvent delta to the current snapshot.
 * Exported for unit tests.
 */
export function applyMissionEvent(
  state: LiveReducerState,
  event: MissionEvent,
): LiveReducerState {
  if (!state.snapshot) return state;
  if (event.seq <= state.lastSeq) return state;

  const prev = state.snapshot;
  let nextTasks: TaskNode[] = prev.tasks;
  let nextSession = { ...prev.session, updatedAt: event.timestamp };
  let nextWarnings = prev.warnings;

  if (event.kind === 'phase_changed') {
    nextSession = { ...nextSession, phase: event.phase };
  }

  if (event.payload?.git) {
    nextSession = { ...nextSession, git: event.payload.git };
  }

  if (event.taskId && event.payload) {
    const idx = prev.tasks.findIndex((t) => t.id === event.taskId);
    const partial = event.payload;
    if (idx >= 0) {
      const existing = prev.tasks[idx]!;
      const updatedTask: TaskNode = {
        ...existing,
        ...partial,
        brief: partial.brief ?? existing.brief,
        reportBack: partial.reportBack !== undefined ? partial.reportBack : existing.reportBack,
        updatedAt: event.timestamp,
      };
      nextTasks = prev.tasks.map((t, i) => (i === idx ? updatedTask : t));
    } else if (partial.title && partial.agentName) {
      const created: TaskNode = {
        id: event.taskId,
        title: partial.title,
        agentName: partial.agentName,
        agentId: partial.agentId ?? `agent-${event.taskId}`,
        status: partial.status ?? 'queued',
        phase: partial.phase ?? event.phase,
        dependsOn: partial.dependsOn ?? [],
        deliverables: partial.deliverables ?? [],
        progress: partial.progress ?? 0,
        round: partial.round ?? 0,
        escalated: partial.escalated ?? false,
        startedAt: partial.startedAt ?? null,
        updatedAt: event.timestamp,
        completedAt: partial.completedAt ?? null,
        elapsedMs: partial.elapsedMs ?? 0,
        brief: partial.brief ?? {
          goal: partial.title,
          context: [],
          create: partial.deliverables ?? [],
          doneWhen: [],
          constraints: [],
          ifBlocked: 'Return QUESTIONS.',
        },
        reportBack: partial.reportBack ?? null,
        blockedQuestion: partial.blockedQuestion,
        archived: Boolean(partial.archived),
      };
      nextTasks = [...prev.tasks, created];
    }
  }

  if (event.kind === 'warning' && event.summary) {
    nextWarnings = [...prev.warnings, event.summary].slice(-20);
  }

  const nextEvents = [...prev.recentEvents, event].slice(-100);

  return {
    lastSeq: event.seq,
    snapshot: {
      ...prev,
      revision: prev.revision + 1,
      generatedAt: event.timestamp,
      session: nextSession,
      tasks: nextTasks,
      recentEvents: nextEvents,
      warnings: nextWarnings,
      counts: computeTaskCounts(nextTasks),
    },
  };
}

export interface MissionStore {
  mode: ModeSource;
  connectionState: ConnectionState;
  /** False in Live until a snapshot arrives. Demo always has data. */
  hasData: boolean;
  issue: LiveIssue | null;
  watcherHealth: HealthResponse | null;
  sessions: ReadonlyArray<SessionSummary>;
  sessionsStatus: SessionsStatus;
  selectedSessionId: string | null;

  scenarios: ReadonlyArray<DemoScenario>;
  selectedScenarioId: string;
  activeScenario: DemoScenario;
  frameIndex: number;
  frameCount: number;
  isPlaying: boolean;
  replaySpeed: ReplaySpeed;

  snapshot: MissionControlSnapshot;
  selectedTaskId: string | null;
  selectedTask: TaskNode | null;
  /** An agent picked in the colony that has no task in this session. */
  selectedAgentName: string | null;
  inspectorOpen: boolean;
  showArchived: boolean;
  focusNonce: number;

  setMode: (mode: ModeSource) => void;
  selectScenario: (scenarioId: string) => void;
  selectSession: (sessionId: string) => void;
  refreshSessions: () => Promise<void>;
  setFrameIndex: (index: number) => void;
  togglePlay: () => void;
  setReplaySpeed: (speed: ReplaySpeed) => void;
  restartReplay: () => void;
  selectTask: (taskId: string, opts?: { focus?: boolean; openInspector?: boolean }) => void;
  selectAgent: (agentName: string) => void;
  closeInspector: () => void;
  toggleArchiveTask: (taskId: string) => void;
  toggleShowArchived: () => void;
  dismissIssue: () => void;
  retryLive: () => void;
  resetView: () => void;
}

export interface MissionStoreState {
  live: LiveReducerState;
  connectionState: Exclude<ConnectionState, 'demo'>;
  issue: LiveIssue | null;
  /** The issue the user closed. Background retries must not bring the same one back. */
  dismissed: LiveIssue | null;
}

export type LiveAction =
  | { type: 'LOADING' }
  | { type: 'SNAPSHOT'; snapshot: MissionControlSnapshot }
  | { type: 'DELTA'; event: MissionEvent }
  | { type: 'UNREADABLE' }
  | { type: 'FAILED'; issue: LiveIssue }
  | { type: 'DISMISS' }
  | { type: 'RESET' };

const INITIAL_LIVE_STATE: MissionStoreState = {
  live: { snapshot: null, lastSeq: 0 },
  connectionState: 'loading',
  issue: null,
  dismissed: null,
};

function isSameIssue(a: LiveIssue | null, b: LiveIssue): boolean {
  if (a === null || a.kind !== b.kind) return false;
  return a.kind !== 'watcher-error' || b.kind !== 'watcher-error' || a.code === b.code;
}

function getLastSeq(snapshot: MissionControlSnapshot): number {
  return snapshot.recentEvents.reduce((max, ev) => Math.max(max, ev.seq), 0);
}

export function liveReducer(state: MissionStoreState, action: LiveAction): MissionStoreState {
  switch (action.type) {
    case 'LOADING':
      return { ...state, connectionState: 'loading', issue: null, dismissed: null };
    case 'SNAPSHOT':
      return {
        live: { snapshot: action.snapshot, lastSeq: getLastSeq(action.snapshot) },
        connectionState: 'live',
        issue: null,
        dismissed: null,
      };
    case 'DELTA':
      return {
        live: applyMissionEvent(state.live, action.event),
        connectionState: 'live',
        issue: null,
        dismissed: null,
      };
    case 'UNREADABLE':
      // The connection is fine, so the pill keeps saying Live.
      return { ...state, issue: { kind: 'unreadable-update' } };
    case 'FAILED':
      return {
        ...state,
        connectionState: action.issue.kind === 'unreachable' ? 'offline' : 'error',
        issue: isSameIssue(state.dismissed, action.issue) ? null : action.issue,
      };
    case 'DISMISS':
      return { ...state, issue: null, dismissed: state.issue };
    case 'RESET':
      return INITIAL_LIVE_STATE;
    default:
      return state;
  }
}

export function toLiveIssue(err: unknown): LiveIssue {
  if (!(err instanceof MissionApiError)) return { kind: 'unreachable' };
  if (err.isUnreachable) return { kind: 'unreachable' };
  if (err.code === 'NOT_FOUND' || err.code === 'INVALID_SESSION_ID') return { kind: 'session-gone' };
  return { kind: 'watcher-error', code: err.code };
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/** Shown in Live until the first snapshot arrives: the agent roster, and nothing that looks like work. */
export const EMPTY_LIVE_SNAPSHOT: MissionControlSnapshot = {
  schemaVersion: '1.0',
  mode: 'live',
  revision: 0,
  generatedAt: '',
  session: {
    id: '',
    label: '',
    source: 'claude',
    repoName: '',
    repoPathRedacted: '',
    prompt: '',
    jobSize: 'question',
    phase: 'orient',
    startedAt: '',
    updatedAt: '',
    clarifyingQuestions: [],
    clarifyingAnswers: [],
    activeAgentCount: 0,
    totalAgentRuns: 0,
    git: { branch: null, statusShort: [], recentCommits: [], available: false },
  },
  agents: BUNDLED_AGENTS.map((agent) => ({ ...agent })),
  tasks: [],
  recentEvents: [],
  warnings: [],
  counts: { working: 0, blocked: 0, verifying: 0, done: 0, queued: 0 },
};

/** Archiving is per session: task ids like "t1" repeat in every one. */
function archiveKey(sessionId: string, taskId: string): string {
  return `${sessionId}:${taskId}`;
}

/**
 * Applies the user's archive choices, and two rules that hold whatever the source says:
 * only finished tasks can be archived, and a finished report whose question is "None." is not blocked.
 */
export function presentTasks(
  tasks: ReadonlyArray<TaskNode>,
  sessionId: string,
  archivedKeys: ReadonlySet<string>,
): TaskNode[] {
  return tasks.map((task) => {
    const reported = task.reportBack?.status;
    const isMisread =
      task.status === 'blocked' &&
      Boolean(task.blockedQuestion) &&
      !isRealQuestion(task.blockedQuestion) &&
      (reported === 'done' || reported === 'partial');
    const status = isMisread ? reported : task.status;
    const archived =
      (task.archived || archivedKeys.has(archiveKey(sessionId, task.id))) && isFinished({ status });
    return status === task.status && archived === task.archived
      ? task
      : { ...task, status, archived };
  });
}

export function useMissionStore(): MissionStore {
  const [mode, setModeState] = useState<ModeSource>('demo');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('demo-full-build');
  // Step 3: work in parallel, with one task waiting for an answer.
  const [frameIndex, setFrameIndexState] = useState<number>(2);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(1);

  const [watcherHealth, setWatcherHealth] = useState<HealthResponse | null>(null);
  const [sessions, setSessions] = useState<ReadonlyArray<SessionSummary>>([]);
  const [sessionsStatus, setSessionsStatus] = useState<SessionsStatus>('idle');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [connectToken, setConnectToken] = useState<number>(0);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedAgentName, setSelectedAgentName] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [archivedKeys, setArchivedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const [focusNonce, setFocusNonce] = useState<number>(0);

  const [liveState, dispatchLive] = useReducer(liveReducer, INITIAL_LIVE_STATE);

  const activeScenario = useMemo(() => getDemoScenario(selectedScenarioId), [selectedScenarioId]);
  const frameCount = activeScenario.frames.length;
  const clampedFrameIndex = Math.max(0, Math.min(frameIndex, frameCount - 1));
  const isLastFrame = clampedFrameIndex >= frameCount - 1;

  // The session to connect to. A ref, so picking the default while connecting does not reconnect.
  const sessionIdRef = useRef<string | null>(null);
  const chooseSessionId = useCallback((sessionId: string | null) => {
    sessionIdRef.current = sessionId;
    setSelectedSessionId(sessionId);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedTaskId(null);
    setSelectedAgentName(null);
    setInspectorOpen(false);
  }, []);

  // The camera only moves when the nonce does. Whatever drops a selection has to come through here,
  // or the colony stays zoomed in on a building that no longer matters.
  const resetView = useCallback(() => {
    clearSelection();
    setFocusNonce((n) => n + 1);
  }, [clearSelection]);

  // Playback timer for Demo Replay. Stops on the last step so Play can offer to start over.
  useEffect(() => {
    if (mode !== 'demo' || !isPlaying) return;
    const delayMs = Math.max(450, Math.round(activeScenario.defaultDurationPerFrameMs / replaySpeed));
    const timer = window.setTimeout(() => {
      setFrameIndexState(clampedFrameIndex + 1);
      if (clampedFrameIndex + 1 >= frameCount - 1) setIsPlaying(false);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [mode, isPlaying, replaySpeed, clampedFrameIndex, frameCount, activeScenario]);

  // Live Watcher lifecycle: read the session, stream updates, and reconnect with backoff
  // (1s -> 2s -> 4s -> 8s -> 15s cap).
  useEffect(() => {
    if (mode !== 'live') return;

    let cancelled = false;
    let failures = 0;
    let stream: EventSource | null = null;
    let reconnectTimer: number | undefined;
    const controller = new AbortController();

    const reconnectLater = () => {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => void connect(), getReconnectDelayMs(failures));
      failures += 1;
    };

    const openStream = (sessionId: string | null, lastSeq: number) => {
      if (typeof EventSource === 'undefined') return;
      const source = new EventSource(buildEventsUrl(sessionId, lastSeq));
      stream = source;

      const onMessage = (apply: (data: unknown) => boolean) => (ev: Event) => {
        if (cancelled) return;
        let isApplied = false;
        try {
          isApplied = apply(JSON.parse((ev as MessageEvent<string>).data));
        } catch {
          isApplied = false;
        }
        if (isApplied) failures = 0;
        else dispatchLive({ type: 'UNREADABLE' });
      };

      source.addEventListener(
        'snapshot',
        onMessage((data) => {
          if (!isValidSnapshot(data)) return false;
          dispatchLive({ type: 'SNAPSHOT', snapshot: data });
          return true;
        }),
      );
      source.addEventListener(
        'delta',
        onMessage((data) => {
          if (!isValidEvent(data)) return false;
          dispatchLive({ type: 'DELTA', event: data });
          return true;
        }),
      );
      source.onerror = () => {
        if (cancelled) return;
        // Say nothing yet: a single drop often recovers. The next attempt finds out what is wrong.
        source.close();
        reconnectLater();
      };
    };

    async function connect() {
      try {
        const [health, list] = await Promise.all([
          fetchHealth(controller.signal),
          fetchSessions(controller.signal),
        ]);
        if (cancelled) return;
        setWatcherHealth(health);
        setSessions(list.sessions);
        setSessionsStatus('idle');
        if (sessionIdRef.current === null) chooseSessionId(list.defaultSessionId);

        const sessionId = sessionIdRef.current;
        const snapshot = await fetchSnapshot(sessionId, controller.signal);
        if (cancelled) return;
        dispatchLive({ type: 'SNAPSHOT', snapshot });
        openStream(sessionId, getLastSeq(snapshot));
      } catch (err) {
        if (cancelled || isAbort(err)) return;
        const issue = toLiveIssue(err);
        dispatchLive({ type: 'FAILED', issue });
        // A missing session stays missing; the user has to choose another one.
        if (issue.kind !== 'session-gone') reconnectLater();
      }
    }

    dispatchLive({ type: 'LOADING' });
    void connect();

    return () => {
      cancelled = true;
      controller.abort();
      stream?.close();
      window.clearTimeout(reconnectTimer);
    };
  }, [mode, connectToken, chooseSessionId]);

  const refreshSessions = useCallback(async () => {
    setSessionsStatus('loading');
    try {
      const list = await fetchSessions();
      setSessions(list.sessions);
      setSessionsStatus('idle');
      if (sessionIdRef.current === null && list.defaultSessionId !== null) {
        chooseSessionId(list.defaultSessionId);
        setConnectToken((token) => token + 1);
      }
    } catch {
      setSessionsStatus('error');
    }
  }, [chooseSessionId]);

  // With nothing to watch, keep looking, so the first session shows up without a click.
  const isWaitingForSession =
    mode === 'live' && liveState.connectionState === 'live' && sessions.length === 0;
  useEffect(() => {
    if (!isWaitingForSession) return;
    const timer = window.setInterval(() => void refreshSessions(), FIRST_SESSION_POLL_MS);
    return () => window.clearInterval(timer);
  }, [isWaitingForSession, refreshSessions]);

  const hasData = mode === 'demo' || liveState.live.snapshot !== null;
  const baseSnapshot =
    mode === 'demo'
      ? activeScenario.frames[clampedFrameIndex]!.snapshot
      : liveState.live.snapshot ?? EMPTY_LIVE_SNAPSHOT;

  const snapshot = useMemo<MissionControlSnapshot>(() => {
    const tasks = presentTasks(baseSnapshot.tasks, baseSnapshot.session.id, archivedKeys);
    return { ...baseSnapshot, tasks, counts: computeTaskCounts(tasks) };
  }, [baseSnapshot, archivedKeys]);

  // A task that starts again leaves the archive for good, instead of vanishing when it next finishes.
  useEffect(() => {
    const sessionId = baseSnapshot.session.id;
    const reopened = baseSnapshot.tasks
      .filter((task) => !isFinished(task))
      .map((task) => archiveKey(sessionId, task.id));
    setArchivedKeys((prev) =>
      reopened.some((key) => prev.has(key))
        ? new Set([...prev].filter((key) => !reopened.includes(key)))
        : prev,
    );
  }, [baseSnapshot]);

  const selectedTask = useMemo(
    () => snapshot.tasks.find((task) => task.id === selectedTaskId) ?? null,
    [snapshot.tasks, selectedTaskId],
  );
  const isSelectionGone = selectedTaskId !== null && selectedTask === null;
  useEffect(() => {
    if (isSelectionGone) resetView();
  }, [isSelectionGone, resetView]);

  const setMode = useCallback(
    (nextMode: ModeSource) => {
      setModeState(nextMode);
      setIsPlaying(false);
      resetView();
    },
    [resetView],
  );

  const selectScenario = useCallback(
    (scenarioId: string) => {
      setSelectedScenarioId(scenarioId);
      setFrameIndexState(0);
      setIsPlaying(false);
      resetView();
    },
    [resetView],
  );

  const selectSession = useCallback(
    (sessionId: string) => {
      if (sessionId !== sessionIdRef.current) {
        chooseSessionId(sessionId);
        dispatchLive({ type: 'RESET' });
        resetView();
      }
      setConnectToken((token) => token + 1);
    },
    [chooseSessionId, resetView],
  );

  const setFrameIndex = useCallback(
    (index: number) => {
      setFrameIndexState(Math.max(0, Math.min(index, frameCount - 1)));
    },
    [frameCount],
  );

  const restartReplay = useCallback(() => {
    setFrameIndexState(0);
    setIsPlaying(true);
  }, []);

  const togglePlay = useCallback(() => {
    if (isLastFrame) restartReplay();
    else setIsPlaying((prev) => !prev);
  }, [isLastFrame, restartReplay]);

  const selectTask = useCallback(
    (taskId: string, opts?: { focus?: boolean; openInspector?: boolean }) => {
      setSelectedTaskId(taskId);
      setSelectedAgentName(null);
      if (opts?.focus) setFocusNonce((n) => n + 1);
      if (opts?.openInspector) setInspectorOpen(true);
    },
    [],
  );

  const selectAgent = useCallback(
    (agentName: string) => {
      clearSelection();
      setSelectedAgentName(agentName);
    },
    [clearSelection],
  );

  const closeInspector = useCallback(() => {
    setInspectorOpen(false);
  }, []);

  const activeSessionId = baseSnapshot.session.id;
  const toggleArchiveTask = useCallback(
    (taskId: string) => {
      const key = archiveKey(activeSessionId, taskId);
      setArchivedKeys((prev) => {
        const next = new Set(prev);
        if (!next.delete(key)) next.add(key);
        return next;
      });
    },
    [activeSessionId],
  );

  const toggleShowArchived = useCallback(() => {
    setShowArchived((prev) => !prev);
  }, []);

  const dismissIssue = useCallback(() => {
    dispatchLive({ type: 'DISMISS' });
  }, []);

  const retryLive = useCallback(() => {
    setConnectToken((token) => token + 1);
  }, []);

  return {
    mode,
    connectionState: mode === 'demo' ? 'demo' : liveState.connectionState,
    hasData,
    issue: mode === 'live' ? liveState.issue : null,
    watcherHealth,
    sessions,
    sessionsStatus,
    selectedSessionId,

    scenarios: DEMO_SCENARIOS,
    selectedScenarioId,
    activeScenario,
    frameIndex: clampedFrameIndex,
    frameCount,
    isPlaying,
    replaySpeed,

    snapshot,
    selectedTaskId,
    selectedTask,
    selectedAgentName,
    inspectorOpen: inspectorOpen && selectedTask !== null,
    showArchived,
    focusNonce,

    setMode,
    selectScenario,
    selectSession,
    refreshSessions,
    setFrameIndex,
    togglePlay,
    setReplaySpeed,
    restartReplay,
    selectTask,
    selectAgent,
    closeInspector,
    toggleArchiveTask,
    toggleShowArchived,
    dismissIssue,
    retryLive,
    resetView,
  };
}
