import { describe, expect, it, vi, afterEach } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import {
  buildEventsUrl,
  fetchSessions,
  fetchSnapshot,
  getReconnectDelayMs,
  MissionApiError,
} from '../lib/api';
import {
  applyMissionEvent,
  EMPTY_LIVE_SNAPSHOT,
  liveReducer,
  presentTasks,
  toLiveIssue,
  type MissionStoreState,
} from '../lib/useMissionStore';
import type { MissionEvent, TaskNode } from '../types/mission';

describe('useMissionStore reducer & api helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies task delta events and recomputes counts accurately', () => {
    const baseSnapshot = getDemoScenario('demo-onboarding').frames[2]!.snapshot;
    const initial = {
      snapshot: { ...baseSnapshot, mode: 'live' as const },
      lastSeq: 3,
    };

    const event: MissionEvent = {
      seq: 4,
      sessionId: baseSnapshot.session.id,
      timestamp: '2026-12-31T03:15:00Z',
      kind: 'task_updated',
      phase: 'delegate',
      taskId: 't1',
      agentName: 'ux-designer',
      summary: 'ux-designer started working',
      payload: { status: 'working', progress: 40 },
    };

    const next = applyMissionEvent(initial, event);
    expect(next.lastSeq).toBe(4);
    expect(next.snapshot?.revision).toBe(baseSnapshot.revision + 1);
    expect(next.snapshot?.counts.working).toBe(1);
    expect(next.snapshot?.counts.queued).toBe(1);
    expect(next.snapshot?.tasks.find((t) => t.id === 't1')?.progress).toBe(40);
  });

  it('ignores duplicate or out-of-order events with seq <= lastSeq', () => {
    const baseSnapshot = getDemoScenario('demo-onboarding').frames[2]!.snapshot;
    const initial = { snapshot: baseSnapshot, lastSeq: 5 };

    const staleEvent: MissionEvent = {
      seq: 5,
      sessionId: baseSnapshot.session.id,
      timestamp: '2026-12-31T03:15:00Z',
      kind: 'phase_changed',
      phase: 'close-out',
      summary: 'stale',
    };

    const next = applyMissionEvent(initial, staleEvent);
    expect(next).toBe(initial);
  });

  it('creates new tasks dynamically when receiving a delta for an unknown taskId', () => {
    const baseSnapshot = getDemoScenario('demo-onboarding').frames[0]!.snapshot;
    const initial = { snapshot: baseSnapshot, lastSeq: 1 };

    const event: MissionEvent = {
      seq: 2,
      sessionId: baseSnapshot.session.id,
      timestamp: '2026-12-31T03:16:00Z',
      kind: 'agent_dispatched',
      phase: 'delegate',
      taskId: 't-new',
      agentName: 'frontend-developer',
      summary: 'Dispatched frontend-developer',
      payload: {
        title: 'Build HUD',
        agentName: 'frontend-developer',
        status: 'briefing',
        deliverables: ['src/App.tsx'],
      },
    };

    const next = applyMissionEvent(initial, event);
    expect(next.snapshot?.tasks).toHaveLength(1);
    expect(next.snapshot?.counts.working).toBe(1);
    expect(next.snapshot?.tasks[0]?.agentName).toBe('frontend-developer');
  });

  it('builds SSE URLs cleanly and caps reconnect backoff at 15s + 400ms jitter', () => {
    expect(buildEventsUrl(null, 0)).toBe('/api/events');
    expect(buildEventsUrl('ag-abc123', 12)).toBe('/api/events?sessionId=ag-abc123&sinceSeq=12');

    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(getReconnectDelayMs(0)).toBe(1200);
    expect(getReconnectDelayMs(1)).toBe(2200);
    expect(getReconnectDelayMs(2)).toBe(4200);
    expect(getReconnectDelayMs(3)).toBe(8200);
    expect(getReconnectDelayMs(10)).toBe(15200);
  });
});

describe('live connection states', () => {
  const snapshot = {
    ...getDemoScenario('demo-full-build').frames[2]!.snapshot,
    mode: 'live' as const,
  };
  const live: MissionStoreState = {
    live: { snapshot, lastSeq: 3 },
    connectionState: 'live',
    issue: null,
    dismissed: null,
  };
  const error = (code: ConstructorParameters<typeof MissionApiError>[1]['code']) =>
    new MissionApiError('raw server text', { status: 0, code, retryable: true });

  it('tells "nothing answered" from "the watcher answered with a problem"', () => {
    expect(toLiveIssue(error('NETWORK_ERROR'))).toEqual({ kind: 'unreachable' });
    expect(toLiveIssue(error('TIMEOUT'))).toEqual({ kind: 'unreachable' });
    expect(toLiveIssue(error('NOT_FOUND'))).toEqual({ kind: 'session-gone' });
    expect(toLiveIssue(error('INVALID_SESSION_ID'))).toEqual({ kind: 'session-gone' });
    expect(toLiveIssue(error('INTERNAL_ERROR'))).toEqual({ kind: 'watcher-error', code: 'INTERNAL_ERROR' });
  });

  it('keeps the last data when the connection drops, and the live state on one bad update', () => {
    const lost = liveReducer(live, { type: 'FAILED', issue: { kind: 'unreachable' } });
    expect(lost.connectionState).toBe('offline');
    expect(lost.live.snapshot).toBe(snapshot);

    const unreadable = liveReducer(live, { type: 'UNREADABLE' });
    expect(unreadable.connectionState).toBe('live');
    expect(unreadable.issue).toEqual({ kind: 'unreadable-update' });
    expect(liveReducer(unreadable, { type: 'SNAPSHOT', snapshot }).issue).toBeNull();
  });

  it('does not bring back an issue the user dismissed while it keeps retrying', () => {
    const issue = { kind: 'watcher-error', code: 'INTERNAL_ERROR' } as const;
    const dismissed = liveReducer(liveReducer(live, { type: 'FAILED', issue }), { type: 'DISMISS' });
    expect(liveReducer(dismissed, { type: 'FAILED', issue: { ...issue } }).issue).toBeNull();
    expect(liveReducer(dismissed, { type: 'FAILED', issue: { kind: 'unreachable' } }).issue).not.toBeNull();
  });

  it('starts Live with the roster and no tasks', () => {
    expect(EMPTY_LIVE_SNAPSHOT.agents).toHaveLength(9);
    expect(EMPTY_LIVE_SNAPSHOT.tasks).toEqual([]);
    expect(EMPTY_LIVE_SNAPSHOT.session.repoName).toBe('');
  });
});

describe('presentTasks', () => {
  const done = getDemoScenario('demo-full-build').frames[7]!.snapshot.tasks[0]!;
  const archived = new Set(['s1:t1']);

  it('archives finished tasks only, and only in their own session', () => {
    expect(presentTasks([done], 's1', archived)[0]!.archived).toBe(true);
    expect(presentTasks([done], 's2', archived)[0]!.archived).toBe(false);
    expect(presentTasks([{ ...done, status: 'working' }], 's1', archived)[0]!.archived).toBe(false);
  });

  it('never shows a finished report with "QUESTIONS: None." as blocked', () => {
    const misread: TaskNode = { ...done, status: 'blocked', blockedQuestion: 'None.' };
    expect(presentTasks([misread], 's1', new Set())[0]!.status).toBe('done');

    // An agent that says it is blocked still is, even when its question was lost.
    const blocked: TaskNode = { ...misread, reportBack: { ...done.reportBack!, status: 'blocked' } };
    expect(presentTasks([blocked], 's1', new Set())[0]!.status).toBe('blocked');
  });
});

describe('watcher responses', () => {
  const respond = (status: number, body: string) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads a 5xx without an ApiError body as offline: that is the dev proxy talking', async () => {
    respond(500, '');
    await expect(fetchSnapshot()).rejects.toMatchObject({ code: 'UNREACHABLE', isUnreachable: true });
    respond(502, '<html>Bad gateway</html>');
    await expect(fetchSnapshot()).rejects.toMatchObject({ isUnreachable: true });
  });

  it('keeps the code of an ApiError, and flags unreadable data as an error', async () => {
    respond(500, JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'x', retryable: true } }));
    await expect(fetchSnapshot()).rejects.toMatchObject({ code: 'INTERNAL_ERROR', isUnreachable: false });
    respond(200, '{"nope":');
    await expect(fetchSnapshot()).rejects.toMatchObject({ code: 'INVALID_PAYLOAD', isUnreachable: false });
  });

  it('fills in what an older watcher leaves out of a session', async () => {
    respond(200, JSON.stringify({ sessions: [{ id: 'a', label: 'Old', taskCount: 1 }, null, {}] }));
    const { sessions, defaultSessionId } = await fetchSessions();
    expect(defaultSessionId).toBeNull();
    expect(sessions).toEqual([
      {
        id: 'a',
        label: 'Old',
        source: 'claude',
        phase: 'orient',
        updatedAt: '',
        taskCount: 1,
        blockedCount: 0,
        repoName: '',
        repoPathRedacted: '',
        branch: null,
        isWatchedRepo: false,
      },
    ]);
  });
});
