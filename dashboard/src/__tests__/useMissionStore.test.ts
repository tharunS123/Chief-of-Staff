import { describe, expect, it, vi, afterEach } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import { buildEventsUrl, getReconnectDelayMs } from '../lib/api';
import { applyMissionEvent } from '../lib/useMissionStore';
import type { MissionEvent } from '../types/mission';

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
