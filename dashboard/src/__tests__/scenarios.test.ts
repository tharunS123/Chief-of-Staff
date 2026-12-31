import { describe, expect, it } from 'vitest';
import {
  DEMO_SCENARIOS,
  ESCALATION_RULE_EXAMPLE,
  getDemoScenario,
} from '../demo/scenarios';
import { computeTaskCounts, getAgentAccentHex } from '../lib/palette';

describe('demo scenarios invariants', () => {
  it('provides both demo-onboarding and demo-full-build scenarios', () => {
    const ids = DEMO_SCENARIOS.map((s) => s.id);
    expect(ids).toEqual(['demo-onboarding', 'demo-full-build']);
  });

  it('maintains Section 3 snapshot invariants across every frame of every scenario', () => {
    for (const scenario of DEMO_SCENARIOS) {
      expect(scenario.frames.length).toBeGreaterThanOrEqual(8);

      for (const frame of scenario.frames) {
        const snap = frame.snapshot;
        expect(snap.schemaVersion).toBe('1.0');
        expect(snap.mode).toBe('demo');

        // Hub agent must always exist at sectorIndex 0.
        const hub = snap.agents.find((a) => a.isHub);
        expect(hub?.name).toBe('chief-of-staff');
        expect(hub?.sectorIndex).toBe(0);

        const agentNames = new Set(snap.agents.map((a) => a.name));
        const taskIds = new Set(snap.tasks.map((t) => t.id));

        for (const task of snap.tasks) {
          expect(agentNames.has(task.agentName)).toBe(true);
          expect(task.progress).toBeGreaterThanOrEqual(0);
          expect(task.progress).toBeLessThanOrEqual(100);
          for (const dep of task.dependsOn) {
            expect(taskIds.has(dep)).toBe(true);
          }
          if (task.round >= 2 && task.status === 'blocked') {
            expect(task.escalated).toBe(true);
          }
        }

        // Counts formula must match Section 3 verbatim.
        expect(snap.counts).toEqual(computeTaskCounts(snap.tasks));

        // The five counters account for every task, so nothing can go missing between them.
        const total = Object.values(snap.counts).reduce((sum, count) => sum + count, 0);
        expect(total).toBe(snap.tasks.length);

        // Events capped at 100 with strictly increasing seq.
        expect(snap.recentEvents.length).toBeLessThanOrEqual(100);
        for (let i = 1; i < snap.recentEvents.length; i += 1) {
          expect(snap.recentEvents[i]!.seq).toBeGreaterThan(snap.recentEvents[i - 1]!.seq);
        }
      }
    }
  });

  it('grounds demo-onboarding in the README sequential handoff (t1 -> t2)', () => {
    const onboarding = getDemoScenario('demo-onboarding');
    expect(onboarding.jobSize).toBe('medium');
    expect(onboarding.totalAgentRuns).toBe(2);
    expect(onboarding.activeAgentCount).toBe(1);

    const finalSnap = onboarding.frames[onboarding.frames.length - 1]!.snapshot;
    expect(finalSnap.session.phase).toBe('close-out');
    expect(finalSnap.counts.done).toBe(2);
    expect(finalSnap.tasks.map((t) => t.deliverables[0])).toEqual([
      'docs/ux/onboarding.md',
      'docs/design-system/specs/onboarding.md',
    ]);
    expect(finalSnap.tasks[1]!.dependsOn).toEqual(['t1']);
  });

  it('verifies demo-full-build fan-out cap 3, amber blocker, send_back round 1 & same agentId', () => {
    const full = getDemoScenario('demo-full-build');
    expect(full.activeAgentCount).toBe(3);
    expect(full.totalAgentRuns).toBe(5);

    const blockerFrame = full.frames.find((f) => f.snapshot.counts.blocked > 0);
    expect(blockerFrame).toBeDefined();
    const blockedTask = blockerFrame!.snapshot.tasks.find((t) => t.status === 'blocked');
    expect(blockedTask?.id).toBe('t2');
    expect(blockedTask?.blockedQuestion).toContain('Retain deleted transcripts');

    const failFrame = full.frames.find((f) =>
      f.snapshot.tasks.some((t) => t.id === 't4' && t.brief.doneWhen.some((c) => c.state === 'fail')),
    );
    expect(failFrame).toBeDefined();
    const t4Before = failFrame!.snapshot.tasks.find((t) => t.id === 't4')!;

    const sendBackFrame = full.frames.find((f) =>
      f.snapshot.tasks.some((t) => t.id === 't4' && t.round === 1),
    );
    expect(sendBackFrame).toBeDefined();
    const t4After = sendBackFrame!.snapshot.tasks.find((t) => t.id === 't4')!;
    expect(t4After.agentId).toBe(t4Before.agentId);
    expect(t4After.round).toBe(1);

    // Parallel cap check: never more than 3 tasks simultaneously working/briefing/returning.
    for (const frame of full.frames) {
      expect(frame.snapshot.counts.working).toBeLessThanOrEqual(3);
    }

    // Escalation policy example reflects round 2 rule.
    expect(ESCALATION_RULE_EXAMPLE.round).toBe(2);
    expect(ESCALATION_RULE_EXAMPLE.escalated).toBe(true);
    expect(ESCALATION_RULE_EXAMPLE.status).toBe('blocked');
  });

  it('gives privacy-engineer a distinct emerald accent from design-systems green', () => {
    const ds = getAgentAccentHex({ name: 'design-systems', color: 'green' });
    const priv = getAgentAccentHex({ name: 'privacy-engineer', color: 'green' });
    expect(ds).toBe('#22C55E');
    expect(priv).toBe('#10B981');
  });
});
