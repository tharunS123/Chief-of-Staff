import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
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
  MissionApiError,
} from './api';
import { computeTaskCounts } from './palette';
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
  isInitialLoading: boolean;
  errorMessage: string | null;
  lastUpdatedAt: string | null;
  offlineSince: string | null;
  watcherHealth: HealthResponse | null;
  watcherOffline: boolean;
  sessions: ReadonlyArray<SessionSummary>;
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
  inspectorOpen: boolean;
  archivedTaskIds: ReadonlySet<string>;
  showArchived: boolean;
  focusNonce: number;

  setMode: (mode: ModeSource) => void;
  selectScenario: (scenarioId: string) => void;
  selectSession: (sessionId: string) => void;
  setFrameIndex: (index: number) => void;
  togglePlay: () => void;
  setReplaySpeed: (speed: ReplaySpeed) => void;
  restartReplay: () => void;
  selectTask: (taskId: string | null, opts?: { focus?: boolean; openInspector?: boolean }) => void;
  openInspector: () => void;
  closeInspector: () => void;
  toggleArchiveTask: (taskId: string) => void;
  toggleShowArchived: () => void;
  dismissError: () => void;
  retryLive: () => void;
  resetView: () => void;
}

export interface MissionStoreState {
  live: LiveReducerState;
  errorMessage: string | null;
  connectionState: ConnectionState;
  offlineSince: string | null;
}

type LiveAction =
  | { type: 'LOADING' }
  | { type: 'SNAPSHOT'; snapshot: MissionControlSnapshot }
  | { type: 'DELTA'; event: MissionEvent }
  | { type: 'OFFLINE'; message?: string }
  | { type: 'ERROR'; message: string }
  | { type: 'CLEAR_ERROR' };

function liveReducer(state: MissionStoreState, action: LiveAction): MissionStoreState {
  switch (action.type) {
    case 'LOADING':
      return { ...state, connectionState: 'loading', errorMessage: null };
    case 'SNAPSHOT': {
      const lastSeq = action.snapshot.recentEvents.reduce((max, ev) => Math.max(max, ev.seq), 0);
      return {
        live: { snapshot: action.snapshot, lastSeq },
        errorMessage: null,
        connectionState: 'live',
        offlineSince: null,
      };
    }
    case 'DELTA':
      return {
        ...state,
        live: applyMissionEvent(state.live, action.event),
        connectionState: 'live',
        offlineSince: null,
      };
    case 'OFFLINE':
      return {
        ...state,
        connectionState: 'offline',
        offlineSince: state.offlineSince ?? new Date().toISOString(),
        errorMessage: action.message ?? null,
      };
    case 'ERROR':
      return {
        ...state,
        connectionState: state.live.snapshot ? 'offline' : 'error',
        errorMessage: action.message,
      };
    case 'CLEAR_ERROR':
      return { ...state, errorMessage: null };
    default:
      return state;
  }
}

export function useMissionStore(): MissionStore {
  const [mode, setModeState] = useState<ModeSource>('demo');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('demo-full-build');
  const [frameIndex, setFrameIndexState] = useState<number>(2); // Opens on the iconic parallel wave + amber QUESTIONS beacon!
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(1);

  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [watcherHealth, setWatcherHealth] = useState<HealthResponse | null>(null);
  const [watcherOffline, setWatcherOffline] = useState<boolean>(false);
  const [sessions, setSessions] = useState<ReadonlyArray<SessionSummary>>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>('t2');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [archivedTaskIds, setArchivedTaskIds] = useState<Set<string>>(() => new Set());
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const [focusNonce, setFocusNonce] = useState<number>(0);

  const [liveState, dispatchLive] = useReducer(liveReducer, {
    live: { snapshot: null, lastSeq: 0 },
    errorMessage: null,
    connectionState: 'demo',
    offlineSince: null,
  });

  const activeScenario = useMemo(() => getDemoScenario(selectedScenarioId), [selectedScenarioId]);
  const frameCount = activeScenario.frames.length;
  const clampedFrameIndex = Math.max(0, Math.min(frameIndex, frameCount - 1));
  const demoSnapshot = activeScenario.frames[clampedFrameIndex]!.snapshot;

  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const consecutiveFailuresRef = useRef<number>(0);
  const lastSeqRef = useRef<number>(0);

  useEffect(() => {
    lastSeqRef.current = liveState.live.lastSeq;
  }, [liveState.live.lastSeq]);

  // Initial health probe on mount: quietly detects live watcher without blocking Demo Replay.
  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    async function probe() {
      try {
        const health = await fetchHealth(controller.signal);
        if (!mounted) return;
        setWatcherHealth(health);
        setWatcherOffline(false);
        const sessionList = await fetchSessions(controller.signal);
        if (!mounted) return;
        setSessions(sessionList.sessions);
        if (sessionList.defaultSessionId) {
          setSelectedSessionId(sessionList.defaultSessionId);
        }
      } catch (err) {
        if (!mounted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setWatcherOffline(true);
      } finally {
        if (mounted) setIsInitialLoading(false);
      }
    }

    void probe();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  // Playback timer for Demo Replay
  useEffect(() => {
    if (mode !== 'demo' || !isPlaying) return;
    const intervalMs = Math.max(450, Math.round(activeScenario.defaultDurationPerFrameMs / replaySpeed));
    const timer = window.setInterval(() => {
      setFrameIndexState((prev) => {
        if (prev >= frameCount - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [mode, isPlaying, replaySpeed, frameCount, activeScenario.defaultDurationPerFrameMs]);

  // Live Watcher REST + SSE lifecycle with exponential reconnect backoff (1s -> 2s -> 4s -> 8s -> 15s cap)
  useEffect(() => {
    if (mode !== 'live') {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    consecutiveFailuresRef.current = 0;

    const closeStream = () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connectSse = (sessionId: string | null) => {
      if (cancelled) return;
      closeStream();

      if (typeof EventSource === 'undefined') {
        dispatchLive({ type: 'OFFLINE', message: 'EventSource is unavailable in this browser.' });
        return;
      }

      const url = buildEventsUrl(sessionId, lastSeqRef.current);
      const es = new EventSource(url);
      eventSourceRef.current = es;

      es.addEventListener('snapshot', (ev: Event) => {
        if (cancelled) return;
        const messageEvent = ev as MessageEvent<string>;
        try {
          const parsed = JSON.parse(messageEvent.data) as MissionControlSnapshot;
          consecutiveFailuresRef.current = 0;
          setWatcherOffline(false);
          dispatchLive({ type: 'SNAPSHOT', snapshot: parsed });
        } catch {
          dispatchLive({ type: 'ERROR', message: 'Received malformed snapshot frame from watcher.' });
        }
      });

      es.addEventListener('delta', (ev: Event) => {
        if (cancelled) return;
        const messageEvent = ev as MessageEvent<string>;
        try {
          const parsed = JSON.parse(messageEvent.data) as MissionEvent;
          consecutiveFailuresRef.current = 0;
          setWatcherOffline(false);
          dispatchLive({ type: 'DELTA', event: parsed });
        } catch {
          dispatchLive({ type: 'ERROR', message: 'Received malformed delta event from watcher.' });
        }
      });

      es.onerror = () => {
        if (cancelled) return;
        es.close();
        eventSourceRef.current = null;
        consecutiveFailuresRef.current += 1;

        if (consecutiveFailuresRef.current >= 2) {
          setWatcherOffline(true);
          dispatchLive({
            type: 'OFFLINE',
            message: 'Watcher connection lost. Showing last valid snapshot.',
          });
        }

        const delay = getReconnectDelayMs(consecutiveFailuresRef.current - 1);
        reconnectTimerRef.current = window.setTimeout(() => {
          connectSse(sessionId);
        }, delay);
      };
    };

    async function bootstrapLive() {
      dispatchLive({ type: 'LOADING' });
      try {
        const [health, sessResp] = await Promise.all([
          fetchHealth(controller.signal),
          fetchSessions(controller.signal),
        ]);
        if (cancelled) return;
        setWatcherHealth(health);
        setWatcherOffline(false);
        setSessions(sessResp.sessions);

        const targetSessionId =
          selectedSessionId && sessResp.sessions.some((s) => s.id === selectedSessionId)
            ? selectedSessionId
            : sessResp.defaultSessionId;

        if (targetSessionId !== selectedSessionId) {
          setSelectedSessionId(targetSessionId);
        }

        const snap = await fetchSnapshot(targetSessionId, controller.signal);
        if (cancelled) return;
        dispatchLive({ type: 'SNAPSHOT', snapshot: snap });
        connectSse(targetSessionId);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setWatcherOffline(true);
        const msg =
          err instanceof MissionApiError
            ? err.message
            : 'Unable to connect to local watcher at 127.0.0.1:4174.';
        dispatchLive({ type: 'OFFLINE', message: msg });
      }
    }

    void bootstrapLive();

    return () => {
      cancelled = true;
      controller.abort();
      closeStream();
    };
  }, [mode, selectedSessionId, retryToken]);

  // Apply UI-local archived flags consistently over active snapshot
  const baseSnapshot =
    mode === 'live' && liveState.live.snapshot ? liveState.live.snapshot : demoSnapshot;

  const snapshot = useMemo<MissionControlSnapshot>(() => {
    if (archivedTaskIds.size === 0) return baseSnapshot;
    const tasks = baseSnapshot.tasks.map((t) =>
      archivedTaskIds.has(t.id) ? { ...t, archived: true } : t,
    );
    return { ...baseSnapshot, tasks };
  }, [baseSnapshot, archivedTaskIds]);

  const selectedTask = useMemo(() => {
    if (!selectedTaskId) return null;
    return snapshot.tasks.find((t) => t.id === selectedTaskId) ?? null;
  }, [snapshot.tasks, selectedTaskId]);

  const setMode = useCallback((nextMode: ModeSource) => {
    setModeState(nextMode);
    if (nextMode === 'live') {
      setIsPlaying(false);
    }
  }, []);

  const selectScenario = useCallback((scenarioId: string) => {
    setSelectedScenarioId(scenarioId);
    setFrameIndexState(0);
    setIsPlaying(false);
    setArchivedTaskIds(new Set());
    setSelectedTaskId(null);
    setInspectorOpen(false);
  }, []);

  const selectSession = useCallback((sessionId: string) => {
    setSelectedSessionId(sessionId);
    setSelectedTaskId(null);
    setInspectorOpen(false);
  }, []);

  const setFrameIndex = useCallback(
    (index: number) => {
      setFrameIndexState(Math.max(0, Math.min(index, frameCount - 1)));
    },
    [frameCount],
  );

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && frameIndex >= frameCount - 1) {
        setFrameIndexState(0);
      }
      return !prev;
    });
  }, [frameIndex, frameCount]);

  const restartReplay = useCallback(() => {
    setFrameIndexState(0);
    setIsPlaying(true);
    setArchivedTaskIds(new Set());
  }, []);

  const selectTask = useCallback(
    (taskId: string | null, opts?: { focus?: boolean; openInspector?: boolean }) => {
      setSelectedTaskId(taskId);
      if (opts?.focus && taskId) {
        setFocusNonce((n) => n + 1);
      }
      if (opts?.openInspector) {
        setInspectorOpen(true);
      }
      if (taskId === null) {
        setInspectorOpen(false);
      }
    },
    [],
  );

  const openInspector = useCallback(() => {
    if (selectedTaskId) setInspectorOpen(true);
  }, [selectedTaskId]);

  const closeInspector = useCallback(() => {
    setInspectorOpen(false);
  }, []);

  const toggleArchiveTask = useCallback((taskId: string) => {
    setArchivedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, []);

  const toggleShowArchived = useCallback(() => {
    setShowArchived((prev) => !prev);
  }, []);

  const dismissError = useCallback(() => {
    dispatchLive({ type: 'CLEAR_ERROR' });
  }, []);

  const retryLive = useCallback(() => {
    setWatcherOffline(false);
    setRetryToken((t) => t + 1);
    if (mode !== 'live') setModeState('live');
  }, [mode]);

  const resetView = useCallback(() => {
    setSelectedTaskId(null);
    setInspectorOpen(false);
    setFocusNonce((n) => n + 1);
  }, []);

  const connectionState: ConnectionState =
    mode === 'demo' ? 'demo' : liveState.connectionState;

  return {
    mode,
    connectionState,
    isInitialLoading,
    errorMessage: mode === 'live' ? liveState.errorMessage : null,
    lastUpdatedAt: snapshot.generatedAt,
    offlineSince: liveState.offlineSince,
    watcherHealth,
    watcherOffline,
    sessions,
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
    inspectorOpen,
    archivedTaskIds,
    showArchived,
    focusNonce,

    setMode,
    selectScenario,
    selectSession,
    setFrameIndex,
    togglePlay,
    setReplaySpeed,
    restartReplay,
    selectTask,
    openInspector,
    closeInspector,
    toggleArchiveTask,
    toggleShowArchived,
    dismissError,
    retryLive,
    resetView,
  };
}
