import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewInsets } from '../scene/viewInsets';
import type { MissionControlSnapshot, SessionSummary } from '../types/mission';

interface SceneProps {
  snapshot: MissionControlSnapshot;
  selectedTaskId: string | null;
  focusNonce: number;
  renderStyle?: string;
  viewInsets?: ViewInsets;
  onSelectSector: (agentName: string, taskId: string | null) => void;
}
const scene = vi.hoisted(() => ({ props: null as unknown }));
const getScene = () => scene.props as SceneProps;

vi.mock('../scene/ColonyScene', () => ({
  ColonyScene: (props: unknown) => {
    scene.props = props;
    return <canvas data-testid="colony" />;
  },
}));
vi.mock('../scene/DioramaColonyView', () => ({
  DioramaColonyView: (props: unknown) => {
    scene.props = props;
    return <div data-testid="diorama" />;
  },
}));

import { App } from '../App';
import { getDemoScenario } from '../demo/scenarios';

const QUESTION = 'Retain deleted transcripts for 7d or purge immediately?';

function setViewport(width: number, height: number) {
  Object.assign(window, { innerWidth: width, innerHeight: height });
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (key: string, target: Element | null = document.activeElement) =>
  fireEvent.keyDown(target ?? document.body, { key, code: key === ' ' ? 'Space' : key });
const row = (title: RegExp) =>
  within(screen.getByRole('region', { name: /^Tasks/ })).getByRole('button', { name: title });


/** The colony moves only on a new `focusNonce`, and to the overview when nothing is selected. */
const expectOverviewAfter = (change: () => void) => {
  const before = getScene().focusNonce;
  change();
  expect(getScene().selectedTaskId).toBeNull();
  expect(getScene().focusNonce).toBeGreaterThan(before);
};

beforeEach(() => setViewport(1440, 900));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setViewport(1024, 768);
});

describe('on load', () => {
  it('opens the demo in 3D at step 3 with nothing selected', () => {
    render(<App />);
    expect(screen.getByText('3/8')).toBeInTheDocument();
    expect(button('3D')).toHaveAttribute('aria-pressed', 'true');
    expect(getScene().renderStyle).toBe('hybrid');
    expect(getScene().selectedTaskId).toBeNull();
    expect(screen.queryByRole('region', { name: /Selected task/ })).not.toBeInTheDocument();
  });

  it.each([
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [768, 1024],
    [375, 812],
  ])('shows the whole question without a click at %i x %i', (width, height) => {
    setViewport(width, height);
    render(<App />);
    expect(screen.getByText(new RegExp(QUESTION.replace('?', '\\?')))).toBeInTheDocument();
  });

  it('says none of the retired words, and nothing about a project or branch', () => {
    const { container } = render(<App />);
    expect(container.textContent).not.toMatch(
      /max 3 active|\bESC\b|Q&A|Threads|Ledger \/|verified 3D assets|feat\/mission-control|No Git branch/,
    );
  });
});

describe('insets', () => {
  it('follow the panels as they open and close, and never touch the left', () => {
    render(<App />);
    expect(getScene().viewInsets).toEqual({ top: 68, right: 376, bottom: 0, left: 0 });

    fireEvent.click(row(/Define REST/));
    expect(getScene().viewInsets).toEqual({ top: 68, right: 376, bottom: 148, left: 0 });

    fireEvent.click(button('Hide sidebar'));
    expect(getScene().viewInsets).toEqual({ top: 140, right: 0, bottom: 148, left: 0 });
  });

  it('stay put when the phone sheet opens', () => {
    setViewport(375, 812);
    render(<App />);
    const before = getScene().viewInsets;
    expect(before).toEqual({ top: 152, right: 0, bottom: 68, left: 0 });
    fireEvent.click(button(/1 needs you/));
    expect(screen.getByRole('dialog', { name: 'Colony status' })).toBeInTheDocument();
    expect(getScene().viewInsets).toBe(before);
  });
});

describe('counters', () => {
  it('add up to the number of tasks at every step', () => {
    render(<App />);
    const slider = screen.getByRole('slider');
    for (const frame of getDemoScenario('demo-full-build').frames) {
      fireEvent.change(slider, { target: { value: String(frame.index) } });
      const values = ['Blocked', 'Working', 'Verifying', 'Queued', 'Done'].map((label) =>
        Number(screen.getByText(label, { selector: 'dt' }).nextElementSibling!.textContent),
      );
      expect(values.reduce((a, b) => a + b, 0)).toBe(frame.snapshot.tasks.length);
    }
  });
});

describe('Esc', () => {
  it('closes the enlarged image, gallery, details, then the card, one press each', () => {
    render(<App />);
    fireEvent.click(row(/Define REST/));
    fireEvent.click(row(/Define REST/));
    expect(screen.getByRole('region', { name: 'Define REST & SSE API contract' })).toBeInTheDocument();

    fireEvent.click(button('Gallery'));
    fireEvent.click(button('Enlarge UX Design Observatory'));
    expect(screen.getByRole('dialog', { name: 'UX Design Observatory' })).toBeInTheDocument();

    press('Escape');
    expect(screen.queryByRole('dialog', { name: 'UX Design Observatory' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Colony gallery' })).toBeInTheDocument();

    press('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('Back to tasks')).toBeInTheDocument();

    press('Escape');
    expect(screen.queryByRole('button', { name: 'Back to tasks' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Selected task/ })).toBeInTheDocument();

    press('Escape');
    expect(screen.queryByRole('region', { name: /Selected task/ })).not.toBeInTheDocument();
    expect(getScene().selectedTaskId).toBeNull();
  });

  it('closes details before the phone sheet', () => {
    setViewport(375, 812);
    render(<App />);
    fireEvent.click(button(/1 needs you/));
    fireEvent.click(button(/^Open details/));
    expect(button('Back to tasks')).toBeInTheDocument();
    press('Escape');
    expect(screen.getByRole('dialog', { name: 'Colony status' })).toBeInTheDocument();
    press('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Space', () => {
  const isPlaying = () => screen.queryByRole('button', { name: 'Pause' }) !== null;

  it('plays from the page and the slider, but not from a button', () => {
    render(<App />);
    press(' ', document.body);
    expect(isPlaying()).toBe(true);
    press(' ', screen.getByRole('slider'));
    expect(isPlaying()).toBe(false);
    press(' ', button('Mesh'));
    expect(isPlaying()).toBe(false);
  });

  it('does nothing behind the gallery', () => {
    render(<App />);
    fireEvent.click(button('Gallery'));
    press(' ', document.body);
    expect(isPlaying()).toBe(false);
  });
});

describe('focus', () => {
  it('goes to the details heading, and back to the control that opened them', () => {
    render(<App />);
    fireEvent.click(button('Open details: Design transcript snapshot schema'));
    expect(screen.getByRole('heading', { name: 'Design transcript snapshot schema' })).toHaveFocus();
    fireEvent.click(button('Back to tasks'));
    expect(button('Open details: Design transcript snapshot schema')).toHaveFocus();
  });

  it('stays on a selected row, and a second press opens its details', () => {
    render(<App />);
    const first = row(/Define REST/);
    first.focus();
    fireEvent.click(first);
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(first).toHaveAccessibleDescription('Press again to open details');
    fireEvent.click(first);
    expect(button('Back to tasks')).toBeInTheDocument();
  });

  it('opens the sidebar for details when it was closed, and closes it again', () => {
    setViewport(1024, 768);
    render(<App />);
    fireEvent.click(button('Open details'));
    expect(screen.getByRole('complementary', { name: 'Colony status' })).toBeInTheDocument();
    fireEvent.click(button('Back to tasks'));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    // Selecting the task hid the banner's reason to exist, not the banner itself.
    expect(within(screen.getByRole('region', { name: 'Status' })).getByRole('button', { name: 'Open details' })).toHaveFocus();
  });

  it('keeps Tab inside the phone sheet and makes the rest inert', () => {
    setViewport(375, 812);
    render(<App />);
    fireEvent.click(button(/1 needs you/));
    const close = button('Close tasks');
    expect(close).toHaveFocus();
    expect(screen.getByRole('banner', { hidden: true }).closest('[inert]')).not.toBeNull();
    expect(screen.getByTestId('colony').closest('[inert]')).not.toBeNull();

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(button('4x')).toHaveFocus();
    fireEvent.keyDown(button('4x'), { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.click(close);
    expect(button(/1 needs you/)).toHaveFocus();
  });

  it('returns from the gallery, or moves on to the card it opened', async () => {
    render(<App />);
    fireEvent.click(button('Gallery'));
    expect(button('Close gallery')).toHaveFocus();
    fireEvent.click(button('Enlarge Chief of Staff Lander'));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('status')).toHaveTextContent('Colony Worker Bot, 2 of 10');
    press('Escape');
    await waitFor(() => expect(button('Enlarge Colony Worker Bot')).toHaveFocus());
    press('Escape');
    expect(button('Gallery')).toHaveFocus();

    fireEvent.click(button('Gallery'));
    const card = screen.getByText('Frontend Control Bay').closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Show in colony' }));
    expect(getScene().selectedTaskId).toBe('t4');
    const taskCard = screen.getByRole('region', { name: /Selected task/ });
    expect(within(taskCard).getByRole('button', { name: 'Open details' })).toHaveFocus();
  });
});

describe('selecting', () => {
  it('answers a click on an agent that has no task', () => {
    render(<App />);
    act(() => getScene().onSelectSector('voice-ai-engineer', null));
    const card = screen.getByRole('region', { name: 'Selected agent: Voice AI Engineer' });
    expect(card).toHaveTextContent('No task in this session');
    press('Escape', document.body);
    expect(card).not.toBeInTheDocument();
  });

  it('shows the card and closes the sheet on phones', () => {
    setViewport(375, 812);
    render(<App />);
    fireEvent.click(button(/1 needs you/));
    fireEvent.click(row(/Define REST/));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const card = screen.getByRole('region', { name: /Selected task/ });
    expect(within(card).getByRole('button', { name: 'Open details' })).toHaveFocus();
  });

  it('clears a selection whose task is gone', () => {
    render(<App />);
    fireEvent.click(row(/Audit log/));
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'demo-onboarding' } });
    expect(getScene().selectedTaskId).toBeNull();
    expect(screen.getByText('No tasks yet.')).toBeInTheDocument();
  });
});

describe('camera', () => {
  const dataSource = (name: string) =>
    within(screen.getByRole('group', { name: 'Data source' })).getByRole('button', { name });
  const goToStep = (index: number) =>
    fireEvent.change(screen.getByRole('slider'), { target: { value: String(index) } });

  it.each(['3D', 'Diorama'])('goes back to the overview when the data source changes, in %s', (view) => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    render(<App />);
    fireEvent.click(button(view));
    fireEvent.click(button(/^Open details/));
    expect(getScene().selectedTaskId).toBe('t2');
    expectOverviewAfter(() => fireEvent.click(dataSource('Live Watcher')));
    expect(screen.queryByRole('button', { name: 'Back to tasks' })).not.toBeInTheDocument();
  });

  it('goes back to the overview when the scenario changes', () => {
    render(<App />);
    fireEvent.click(row(/Define REST/));
    expectOverviewAfter(() =>
      fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'demo-onboarding' } }),
    );
  });

  it('goes back to the overview when a step no longer has the task', () => {
    const { frames } = getDemoScenario('demo-onboarding');
    const last = frames.length - 1;
    const task = frames[last]!.snapshot.tasks[0]!;
    expect(frames[0]!.snapshot.tasks).toEqual([]);

    render(<App />);
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'demo-onboarding' } });
    goToStep(last);
    act(() => getScene().onSelectSector(task.agentName, task.id));
    expect(getScene().selectedTaskId).toBe(task.id);
    expectOverviewAfter(() => goToStep(0));
  });

  it('stays where it is while the replay steps through a task that still exists', () => {
    render(<App />);
    fireEvent.click(row(/Define REST/));
    const before = getScene().focusNonce;
    for (const index of [3, 4, 7, 2]) goToStep(index);
    expect(getScene().selectedTaskId).toBe('t1');
    expect(getScene().focusNonce).toBe(before);
  });

  it('goes back to the overview when the task card closes', () => {
    render(<App />);
    fireEvent.click(row(/Define REST/));
    expectOverviewAfter(() => fireEvent.click(button('Close task card')));
  });
});

describe('demo playback', () => {
  it('announces each step, stops at the last, and offers to start over', () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '6' } });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.click(button('Play'));
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.getByRole('status')).toHaveTextContent('Step 8 of 8: Close-out');
    fireEvent.click(button('Replay from start'));
    expect(screen.getByText('1/8')).toBeInTheDocument();
    expect(button('Pause')).toBeInTheDocument();
  });
});

// ---- Live ------------------------------------------------------------------------------------

class FakeEventSource extends EventTarget {
  static last: FakeEventSource;
  onerror: (() => void) | null = null;
  constructor(public readonly url: string) {
    super();
    FakeEventSource.last = this;
  }
  close() {}
  emit(type: string, data: unknown) {
    act(() => {
      this.dispatchEvent(
        new MessageEvent(type, { data: typeof data === 'string' ? data : JSON.stringify(data) }),
      );
    });
  }
}

const demoSnapshot = getDemoScenario('demo-full-build').frames[1]!.snapshot;

function makeSession(over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: 'sample-a',
    label: 'Sample session A',
    source: 'claude',
    phase: 'delegate',
    updatedAt: new Date().toISOString(),
    taskCount: 5,
    blockedCount: 0,
    repoName: 'sample-project',
    repoPathRedacted: '~/code/sample-project',
    branch: 'sample-branch',
    isWatchedRepo: true,
    ...over,
  };
}

function makeSnapshot(over: Partial<MissionControlSnapshot> = {}): MissionControlSnapshot {
  return {
    ...demoSnapshot,
    mode: 'live',
    generatedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
    session: {
      ...demoSnapshot.session,
      id: 'sample-a',
      source: 'claude',
      repoName: 'sample-project',
      repoPathRedacted: '~/code/sample-project',
      git: { branch: 'sample-branch', statusShort: [], recentCommits: [], available: true },
    },
    ...over,
  };
}

describe('Live', () => {
  let sessions: SessionSummary[];
  let snapshot: MissionControlSnapshot;
  let failure: { status: number; body: string } | null;

  beforeEach(() => {
    sessions = [
      makeSession(),
      makeSession({
        id: 'sample-b',
        label: '<command-name>/x',
        source: 'antigravity',
        repoName: 'elsewhere',
        branch: null,
        isWatchedRepo: false,
        taskCount: 0,
      }),
    ];
    snapshot = makeSnapshot();
    failure = null;
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (failure) return new Response(failure.body, { status: failure.status });
        if (url.startsWith('/api/health')) {
          return Response.json({ ok: true, sources: { claude: 'ok', antigravity: 'ok' } });
        }
        if (url.startsWith('/api/sessions')) {
          return Response.json({ sessions, defaultSessionId: sessions[0]?.id ?? null });
        }
        return Response.json(snapshot);
      }),
    );
  });

  const goLive = async () => {
    const view = render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Data source' })).getByRole('button', { name: 'Live Watcher' }));
    await waitFor(() => expect(screen.queryByText('Connecting')).not.toBeInTheDocument());
    return view;
  };

  it('asks for nothing until Live is chosen', () => {
    render(<App />);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows project and branch exactly once, and nothing announced on arrival', async () => {
    await goLive();
    expect(screen.getAllByText('sample-project')).toHaveLength(1);
    expect(screen.getAllByText('sample-branch')).toHaveLength(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('never shows demo tasks when the watcher is down', async () => {
    failure = { status: 500, body: '' };
    await goLive();
    expect(screen.getByText(/Can't reach Live Watcher/, { selector: 'p:not([role])' })).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(getScene().snapshot.tasks).toEqual([]);
    expect(getScene().snapshot.agents).toHaveLength(9);
    expect(screen.queryByText('Define REST & SSE API contract')).not.toBeInTheDocument();
    expect(screen.getByText("Tasks can't be shown yet. See the message at the top of the screen.")).toBeInTheDocument();
    for (const label of ['Blocked', 'Done']) {
      expect(screen.getByText(label, { selector: 'dt' }).nextElementSibling).toHaveTextContent('–');
    }
  });

  it('says why it takes long after 5 seconds of loading', async () => {
    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Data source' })).getByRole('button', { name: 'Live Watcher' }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)));
    expect(screen.getByText('Connecting')).toBeInTheDocument();
    expect(screen.queryByText(/Still loading/)).not.toBeInTheDocument();
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_100)));
    expect(screen.getByText('Still loading. Long sessions can take a while to read.')).toBeInTheDocument();
  });

  it('keeps the last data, dated, when the watcher stops mid-session', async () => {
    await goLive();
    vi.useFakeTimers();
    failure = { status: 500, body: '' };
    act(() => FakeEventSource.last.onerror?.());
    expect(screen.queryByText(/disconnected/)).not.toBeInTheDocument();
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
    expect(screen.getByText(/Live Watcher disconnected/, { selector: 'p:not([role])' })).toHaveTextContent(
      'Showing data from 4m ago. Reconnecting…',
    );
    expect(row(/Define REST/)).toBeInTheDocument();

    expect(screen.getByRole('status')).toHaveTextContent('Live Watcher disconnected.');
    failure = null;
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(screen.queryByText(/disconnected/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Live Watcher connected');
  });

  it('explains what to do when there are no sessions, then finds the first one by itself', async () => {
    const found = sessions;
    sessions = [];
    snapshot = makeSnapshot({ tasks: [] });
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Data source' })).getByRole('button', { name: 'Live Watcher' }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(screen.getByText('Nothing to watch yet.')).toBeInTheDocument();
    expect(button('Session: No sessions yet')).toBeDisabled();

    sessions = found;
    snapshot = makeSnapshot();
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));
    expect(button('Session: Sample session A, sample-project')).toBeEnabled();
    expect(row(/Define REST/)).toBeInTheDocument();
  });

  it('skips an unreadable update without going offline, and clears on the next good one', async () => {
    await goLive();
    FakeEventSource.last.emit('delta', '{broken');
    expect(screen.getAllByText(/Skipped an update/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();
    FakeEventSource.last.emit('snapshot', makeSnapshot({ revision: 9 }));
    expect(screen.queryByText(/Skipped an update/, { selector: 'p:not([role])' })).not.toBeInTheDocument();
  });

  it('announces a new "needs you" and the end of the run, but not every change', async () => {
    await goLive();
    const live = screen.getByRole('status');
    const update = (tasks: MissionControlSnapshot['tasks']) =>
      FakeEventSource.last.emit('snapshot', makeSnapshot({ tasks }));

    update(snapshot.tasks.map((t, i) => (i === 3 ? { ...t, status: 'working' as const } : t)));
    expect(live).toBeEmptyDOMElement();

    update(snapshot.tasks.map((t) => (t.id === 't2' ? { ...t, status: 'blocked' as const, blockedQuestion: 'Keep it?' } : t)));
    expect(live).toHaveTextContent('Data Architect needs you: Keep it?');
    expect(screen.getByText('Answer or continue in your Claude Code session.')).toBeInTheDocument();

    update(snapshot.tasks.map((t) => ({ ...t, status: 'done' as const })));
    expect(live).toHaveTextContent('All 5 tasks done');
  });

  it('lets the session list open, move, choose and close from the keyboard', async () => {
    await goLive();
    const picker = button('Session: Sample session A, sample-project');
    picker.focus();
    vi.mocked(fetch).mockClear();
    press('ArrowDown', picker);
    const list = screen.getByRole('listbox');
    expect(list).toHaveFocus();
    expect(fetch).toHaveBeenCalledWith('/api/sessions', expect.anything());

    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(list).toHaveAttribute('aria-activedescendant', options[0]!.id);
    expect(options[1]).toHaveTextContent('Untitled session');
    expect(options[1]).toHaveTextContent('elsewhere · No Git branch · Antigravity');
    expect(screen.getByRole('listbox')).not.toHaveTextContent('0 tasks');

    press('ArrowDown', list);
    expect(list).toHaveAttribute('aria-activedescendant', options[1]!.id);
    press('Escape', list);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(picker).toHaveFocus();

    fireEvent.click(picker);
    press('End', screen.getByRole('listbox'));
    press('Enter', screen.getByRole('listbox'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/snapshot?sessionId=sample-b', expect.anything()),
    );
    expect(button(/^Session: Untitled session/)).toHaveFocus();
  });

  it('returns the camera to the overview for another session, but not for the same one', async () => {
    await goLive();
    const choose = (index: number) => {
      fireEvent.click(button(/^Session: /));
      fireEvent.click(screen.getAllByRole('option')[index]!);
    };
    fireEvent.click(row(/Define REST/));
    const before = getScene().focusNonce;
    choose(0);
    expect(getScene().selectedTaskId).toBe('t1');
    expect(getScene().focusNonce).toBe(before);

    expectOverviewAfter(() => choose(1));
    await waitFor(() => expect(screen.queryByText('Connecting')).not.toBeInTheDocument());
  });

  it('returns the camera to the overview only when an update drops the selected task', async () => {
    await goLive();
    fireEvent.click(row(/Define REST/));
    const before = getScene().focusNonce;
    FakeEventSource.last.emit('snapshot', makeSnapshot({ revision: 8 }));
    expect(getScene().focusNonce).toBe(before);

    const tasks = snapshot.tasks.filter((task) => task.id !== 't1');
    expectOverviewAfter(() => FakeEventSource.last.emit('snapshot', makeSnapshot({ revision: 9, tasks })));
  });

  it('points to another session when this one is gone', async () => {
    failure = {
      status: 404,
      body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'raw server text', retryable: false } }),
    };
    const { container } = await goLive();
    expect(screen.getByText('Error')).toBeInTheDocument();
    expect(button('Choose session')).toBeInTheDocument();
    expect(container).not.toHaveTextContent('raw server text');
  });

  it('gives Space nothing extra to do', async () => {
    await goLive();
    press(' ', document.body);
    fireEvent.click(within(screen.getByRole('group', { name: 'Data source' })).getByRole('button', { name: 'Demo Replay' }));
    expect(button('Play')).toBeInTheDocument();
  });
});
