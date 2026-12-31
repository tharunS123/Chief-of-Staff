import { describe, expect, it } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import {
  getEscTarget,
  shouldTogglePlay,
} from '../hud/keyboard';
import { getBreakpoint, getViewInsets, isShortSidebar, isWideCard } from '../hud/layout';
import {
  getBannerText,
  getConnectionBanner,
  getNeedsYouBanner,
  getQuestionText,
  getStatusMessage,
  getWhereToAnswer,
} from '../hud/missionStatus';
import { getSessionBadge, getSessionTitle, groupSessions } from '../hud/sessions';
import { isRealQuestion, needsYou, shortAgentLabel } from '../lib/palette';
import type { SessionSummary, TaskNode } from '../types/mission';

const base = getDemoScenario('demo-full-build').frames[0]!.snapshot.tasks[0]!;
const task = (over: Partial<TaskNode>): TaskNode => ({ ...base, ...over });

describe('"needs you"', () => {
  it('means blocked or escalated, and neither done nor archived', () => {
    expect(needsYou(task({ status: 'blocked' }))).toBe(true);
    expect(needsYou(task({ status: 'working', escalated: true }))).toBe(true);
    expect(needsYou(task({ status: 'partial', escalated: true }))).toBe(true);
    expect(needsYou(task({ status: 'working' }))).toBe(false);
    expect(needsYou(task({ status: 'done', escalated: true }))).toBe(false);
    expect(needsYou(task({ status: 'blocked', archived: true }))).toBe(false);
  });

  it('does not take "None" for a question', () => {
    for (const text of ['', '  ', 'None', 'none.', 'None.', 'N/A', 'n/a.', undefined, null]) {
      expect(isRealQuestion(text)).toBe(false);
    }
    expect(isRealQuestion('None of the tokens fit. Add a new one?')).toBe(true);
  });

  it('says what to answer, or why there is no question to quote', () => {
    expect(getQuestionText(task({ status: 'blocked', blockedQuestion: 'Keep it?' }))).toBe('Keep it?');
    expect(getQuestionText(task({ status: 'blocked', escalated: true }))).toBe(
      'Sent back twice and still failing its checks. Chief of Staff needs your decision.',
    );
    expect(getQuestionText(task({ status: 'blocked', blockedQuestion: 'None.' }))).toBe(
      "Blocked, but the reason wasn't captured.",
    );
  });

  it('names the right app to answer in', () => {
    expect(getWhereToAnswer('claude')).toBe('Answer or continue in your Claude Code session.');
    expect(getWhereToAnswer('antigravity')).toBe('Answer or continue in your Antigravity session.');
    expect(getWhereToAnswer('demo')).toContain('nothing to answer');
  });
});

describe('status button', () => {
  const message = (tasks: TaskNode[], hasData = true, connectionState: 'live' | 'loading' | 'offline' = 'live') =>
    getStatusMessage({ hasData, connectionState, tasks }).text;

  it('shows the first message that applies', () => {
    const blocked = task({ status: 'blocked' });
    const working = task({ status: 'working' });
    const verifying = task({ status: 'verifying' });
    const queued = task({ status: 'queued' });
    const done = task({ status: 'done' });

    expect(message([], false, 'loading')).toBe('Loading…');
    expect(message([], false, 'offline')).toBe('No data');
    expect(message([done, queued, verifying, working, blocked])).toBe('1 needs you');
    expect(message([blocked, blocked, working])).toBe('2 need you');
    expect(message([done, queued, verifying, working])).toBe('1 working');
    expect(message([done, queued, verifying])).toBe('1 verifying');
    expect(message([done, queued])).toBe('1 queued');
    expect(message([done, task({ status: 'partial' })])).toBe('All done');
    expect(message([])).toBe('No tasks yet');
  });

  it('keeps showing the last data while reconnecting', () => {
    expect(message([task({ status: 'working' })], true, 'loading')).toBe('1 working');
  });
});

describe('banner', () => {
  const generatedAt = new Date(Date.now() - 4 * 60_000).toISOString();

  it('tells "never connected" from "connection lost" by whether there is data', () => {
    const issue = { kind: 'unreachable' } as const;
    expect(getConnectionBanner({ issue, hasData: false, generatedAt })?.kind).toBe('never-connected');
    const lost = getConnectionBanner({ issue, hasData: true, generatedAt })!;
    expect(getBannerText(lost)).toBe(
      'Live Watcher disconnected. Showing data from 4m ago. Reconnecting…',
    );
  });

  it('offers Dismiss on a watcher error only while older data still shows', () => {
    const issue = { kind: 'watcher-error', code: 'INTERNAL_ERROR' } as const;
    expect(getConnectionBanner({ issue, hasData: false, generatedAt })).toMatchObject({ canDismiss: false });
    expect(getConnectionBanner({ issue, hasData: true, generatedAt })).toMatchObject({ canDismiss: true });
  });

  it('repeats "needs you" only while the block is off screen', () => {
    const one = task({ id: 'a', status: 'blocked' });
    const two = task({ id: 'b', status: 'blocked' });
    const banner = (tasks: TaskNode[], isBlockVisible: boolean, openTaskId: string | null = null) =>
      getNeedsYouBanner({ tasks, isBlockVisible, openTaskId });

    expect(banner([one], true)).toBeNull();
    expect(banner([one], false)).toMatchObject({ kind: 'needs-you' });
    expect(banner([one], false, 'a')).toBeNull();
    expect(banner([one, two], false)).toEqual({ kind: 'needs-you-many', count: 2 });
    expect(banner([one, two], false, 'a')).toMatchObject({ kind: 'needs-you', task: { id: 'b' } });
  });
});

describe('keyboard rules', () => {
  it('closes one thing per Esc, topmost first', () => {
    const open = { sessionList: true, details: true, sheet: true, card: true };
    expect(getEscTarget(open)).toBe('session-list');
    expect(getEscTarget({ ...open, sessionList: false })).toBe('details');
    expect(getEscTarget({ ...open, sessionList: false, details: false })).toBe('sheet');
    expect(getEscTarget({ sessionList: false, details: false, sheet: false, card: true })).toBe('card');
    expect(getEscTarget({ sessionList: false, details: false, sheet: false, card: false })).toBe('view');
  });

  it('lets Space play only from the page, the colony or the replay slider, and only in the demo', () => {
    document.body.innerHTML = `
      <div data-colony><canvas></canvas><button id="building"></button></div>
      <input id="slider" type="range" data-replay-slider />
      <button id="other"></button><select id="select"></select>
      <h3 id="heading" tabindex="-1"></h3>`;
    const at = (selector: string) => document.querySelector(selector);
    const can = (target: Element | null, over = {}) =>
      shouldTogglePlay({ mode: 'demo', isOverlayOpen: false, target, ...over });

    expect(can(document.body)).toBe(true);
    expect(can(at('canvas'))).toBe(true);
    expect(can(at('#slider'))).toBe(true);
    expect(can(at('#building'))).toBe(false);
    expect(can(at('#other'))).toBe(false);
    expect(can(at('#select'))).toBe(false);
    expect(can(at('#heading'))).toBe(false);
    expect(can(document.body, { isOverlayOpen: true })).toBe(false);
    expect(can(document.body, { mode: 'live' })).toBe(false);
    document.body.innerHTML = '';
  });
});

describe('layout', () => {
  it('maps widths to the three layouts', () => {
    expect([360, 767, 768, 1279, 1280].map(getBreakpoint)).toEqual([
      'phone',
      'phone',
      'medium',
      'medium',
      'wide',
    ]);
  });

  it('gives the scene the insets from section 2, with nothing ever on the left', () => {
    const at = (width: number, over: Partial<Parameters<typeof getViewInsets>[0]> = {}) =>
      getViewInsets({ width, isSidebarVisible: false, hasBanner: false, hasCard: false, ...over });

    expect(at(1440)).toEqual({ top: 68, right: 0, bottom: 0, left: 0 });
    expect(at(1440, { isSidebarVisible: true, hasCard: true })).toEqual({
      top: 68,
      right: 376,
      bottom: 148,
      left: 0,
    });
    expect(at(1024, { hasBanner: true })).toEqual({ top: 140, right: 0, bottom: 0, left: 0 });
    expect(at(1024, { isSidebarVisible: true, hasCard: true }).bottom).toBe(192);
    expect(at(375)).toEqual({ top: 56, right: 0, bottom: 68, left: 0 });
    expect(at(375, { hasBanner: true, hasCard: true, isSidebarVisible: true })).toEqual({
      top: 152,
      right: 0,
      bottom: 188,
      left: 0,
    });
  });

  it('picks the card shape from the free width, and folds a short sidebar into one scroll', () => {
    expect(isWideCard(768, false)).toBe(true);
    expect(isWideCard(1024, true)).toBe(false);
    expect(isWideCard(1280, true)).toBe(true);
    expect(isWideCard(375, false)).toBe(false);
    expect(isShortSidebar({ width: 1440, height: 660 })).toBe(true);
    expect(isShortSidebar({ width: 1440, height: 900 })).toBe(false);
    expect(isShortSidebar({ width: 1024, height: 768 })).toBe(false);
  });
});

describe('sessions', () => {
  const session = (over: Partial<SessionSummary>): SessionSummary => ({
    id: 'a',
    label: 'Sample',
    source: 'claude',
    phase: 'plan',
    updatedAt: '2026-01-01T00:00:00Z',
    taskCount: 0,
    blockedCount: 0,
    repoName: 'sample',
    repoPathRedacted: '~/sample',
    branch: 'main',
    isWatchedRepo: false,
    ...over,
  });

  it('puts this project first, then sessions with tasks, then newest', () => {
    const groups = groupSessions([
      session({ id: 'other-new', updatedAt: '2026-01-09T00:00:00Z' }),
      session({ id: 'mine-new', isWatchedRepo: true, updatedAt: '2026-01-08T00:00:00Z' }),
      session({ id: 'mine-old', isWatchedRepo: true, updatedAt: '2026-01-01T00:00:00Z' }),
      session({ id: 'mine-tasks', isWatchedRepo: true, taskCount: 2, updatedAt: '2026-01-02T00:00:00Z' }),
      session({ id: 'other-tasks', taskCount: 1, updatedAt: '2026-01-01T00:00:00Z' }),
    ]);
    expect(groups.map((g) => [g.label, g.sessions.map((s) => s.id)])).toEqual([
      ['This project', ['mine-tasks', 'mine-new', 'mine-old']],
      ['Other projects', ['other-tasks', 'other-new']],
    ]);
  });

  it('leaves out a group with nothing in it', () => {
    expect(groupSessions([session({ isWatchedRepo: true })]).map((g) => g.label)).toEqual(['This project']);
    expect(groupSessions([])).toEqual([]);
  });

  it('never says "0 tasks", and names sessions it cannot title', () => {
    expect(getSessionBadge({ taskCount: 0, blockedCount: 0 })).toBeNull();
    expect(getSessionBadge({ taskCount: 1, blockedCount: 0 })).toBe('1 task');
    expect(getSessionBadge({ taskCount: 6, blockedCount: 2 })).toBe('2 blocked');
    expect(getSessionTitle('')).toBe('Untitled session');
    expect(getSessionTitle('  <command-name>x')).toBe('Untitled session');
    expect(getSessionTitle('Build the thing')).toBe('Build the thing');
  });
});

describe('agent names', () => {
  it('keeps the capitals people expect', () => {
    expect(
      ['ux-designer', 'voice-ai-engineer', 'swift-macos-engineer', 'chief-of-staff', 'qa-api-ui-ios'].map(
        shortAgentLabel,
      ),
    ).toEqual([
      'UX Designer',
      'Voice AI Engineer',
      'Swift macOS Engineer',
      'Chief of Staff',
      'QA API UI iOS',
    ]);
  });
});
