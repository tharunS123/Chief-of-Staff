import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEMO_SCENARIOS, getDemoScenario } from '../demo/scenarios';
import { PhasePipeline } from '../hud/PhasePipeline';
import { RenderGalleryModal } from '../hud/RenderGalleryModal';
import { ReplayControls } from '../hud/ReplayControls';
import { StatusBanner, type BannerActions } from '../hud/StatusBanner';
import { TaskInspector } from '../hud/TaskInspector';
import { TaskPopover } from '../hud/TaskPopover';
import { TopBar } from '../hud/TopBar';
import { WORKFLOW_PHASES } from '../lib/palette';
import type { TaskNode } from '../types/mission';

const full = getDemoScenario('demo-full-build');
const blockedSnapshot = full.frames[2]!.snapshot;
const blockedTask = blockedSnapshot.tasks.find((t) => t.id === 't2')!;
const sendBackSnapshot = full.frames[5]!.snapshot;
const sendBackTask = sendBackSnapshot.tasks.find((t) => t.id === 't4')!;

describe('TopBar', () => {
  it('offers 3D, Diorama and Mesh in that order, and drops the project and shortcut hints', () => {
    const onChangeViewMode = vi.fn();
    const { container } = render(
      <TopBar
        connectionState="demo"
        viewMode="3d"
        onChangeViewMode={onChangeViewMode}
        onResetView={vi.fn()}
        onOpenGallery={vi.fn()}
      />,
    );
    const views = within(screen.getByRole('group', { name: 'Colony view' })).getAllByRole('button');
    expect(views.map((button) => button.textContent)).toEqual(['3D', 'Diorama', 'Mesh']);
    expect(views.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    fireEvent.click(views[2]!);
    expect(onChangeViewMode).toHaveBeenCalledWith('mesh');
    expect(container.querySelector('kbd')).toBeNull();
  });

  it('keeps every name when phones show icons only', () => {
    render(
      <TopBar
        breakpoint="phone"
        connectionState="live"
        viewMode="diorama"
        onChangeViewMode={vi.fn()}
        onResetView={vi.fn()}
        onOpenGallery={vi.fn()}
      />,
    );
    for (const name of ['3D', 'Diorama', 'Mesh', 'Reset view', 'Gallery']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('Live Watcher')).toBeInTheDocument();
  });
});

describe('TaskPopover', () => {
  const renderCard = (task: TaskNode, mode: 'demo' | 'live' = 'demo') => {
    const actions = {
      onOpenDetails: vi.fn(),
      onShowInColony: vi.fn(),
      onToggleArchive: vi.fn(),
      onClose: vi.fn(),
    };
    render(<TaskPopover task={task} mode={mode} {...actions} />);
    return actions;
  };

  it('shows the question of a blocked task, and no way to archive it out of sight', () => {
    const actions = renderCard(blockedTask);
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    expect(screen.getByText(/Retain deleted transcripts for 7d/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /archive/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show in colony' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close task card' }));
    expect(actions.onOpenDetails).toHaveBeenCalledTimes(1);
    expect(actions.onShowInColony).toHaveBeenCalledTimes(1);
    expect(actions.onClose).toHaveBeenCalledTimes(1);
  });

  it('archives finished tasks', () => {
    const done = full.frames[7]!.snapshot.tasks[0]!;
    const actions = renderCard(done);
    fireEvent.click(screen.getByRole('button', { name: 'Archive task' }));
    expect(actions.onToggleArchive).toHaveBeenCalledTimes(1);
  });

  it('shows progress in the demo, but only the last update in Live, and hides a zero time', () => {
    const queued: TaskNode = { ...sendBackTask, elapsedMs: 0, progress: 40 };
    renderCard(queued);
    expect(screen.getByText('Progress 40%')).toBeInTheDocument();
    expect(screen.queryByText('00:00')).not.toBeInTheDocument();
  });

  it('never shows an estimated percentage in Live', () => {
    renderCard({ ...sendBackTask, updatedAt: new Date(Date.now() - 120_000).toISOString() }, 'live');
    expect(screen.getByText('2m ago').parentElement).toHaveTextContent('Last update 2m ago');
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });
});

describe('TaskInspector', () => {
  it('shows why a task was sent back, its brief and its report, with the agent ID last', () => {
    const onClose = vi.fn();
    const { container } = render(
      <TaskInspector
        task={sendBackTask}
        session={sendBackSnapshot.session}
        recentEvents={sendBackSnapshot.recentEvents}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('region', { name: sendBackTask.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sent back: round 1 of 2' })).toBeInTheDocument();
    expect(screen.getAllByText(/Missing reduced-motion fallback/).length).toBeGreaterThanOrEqual(1);
    for (const name of ['Brief', 'Report', 'Questions answered up front', 'Recent activity']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('Run npm run build and npm run test.')).toBeInTheDocument();
    expect(container.firstElementChild!.lastElementChild).toHaveTextContent('Agent ID ag-full-fe-04');

    fireEvent.click(screen.getByRole('button', { name: 'Back to tasks' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says where to answer, and leaves out empty sections and round 0', () => {
    render(
      <TaskInspector
        task={{ ...blockedTask, reportBack: null, brief: { ...blockedTask.brief, doneWhen: [], constraints: [] } }}
        session={{ ...blockedSnapshot.session, source: 'antigravity', clarifyingQuestions: [] }}
        recentEvents={[]}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Why Data Architect needs you' })).toBeInTheDocument();
    expect(screen.getByText('Answer or continue in your Antigravity session.')).toBeInTheDocument();
    expect(screen.getByText('No report yet. It appears when Data Architect finishes.')).toBeInTheDocument();
    expect(screen.getByText('This brief has no checklist.')).toBeInTheDocument();
    expect(screen.queryByText(/round/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Constraints')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent activity')).not.toBeInTheDocument();
  });
});

describe('TaskInspector in Live', () => {
  const reported = 'Reported by the agent, not checked by the watcher.';
  const liveSession = { ...blockedSnapshot.session, source: 'claude' as const };
  const renderDetails = (task: TaskNode) =>
    render(<TaskInspector task={task} session={liveSession} recentEvents={[]} onClose={vi.fn()} />);

  it("presents checks as the agent's word, and says so once", () => {
    const doneWhen = ['a', 'b'].map((id) => ({
      id,
      label: `Check ${id}`,
      state: 'pass' as const,
      evidence: reported,
    }));
    renderDetails({ ...sendBackTask, round: 0, status: 'done', brief: { ...sendBackTask.brief, doneWhen } });
    expect(screen.getByRole('heading', { name: 'Done when (2 of 2 reported done)' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Reported done' })).toHaveLength(2);
    expect(screen.queryByRole('img', { name: 'Passed' })).not.toBeInTheDocument();
    expect(screen.getAllByText(reported)).toHaveLength(1);
  });

  it('gives the real round when follow-ups go past two', () => {
    renderDetails({ ...sendBackTask, round: 4 });
    expect(screen.getByRole('heading', { name: 'Sent back: round 4' })).toBeInTheDocument();
  });

  it('reads well when the task stopped for a reason that is not a question', () => {
    renderDetails({ ...blockedTask, blockedQuestion: 'Stopped before it reported back.', progress: 50 });
    expect(screen.getByRole('heading', { name: 'Why Data Architect needs you' })).toBeInTheDocument();
    expect(screen.getByText('Stopped before it reported back.')).toBeInTheDocument();
    expect(screen.queryByText(/Question from|50%/)).not.toBeInTheDocument();
  });
});

describe('PhasePipeline', () => {
  it('names each phase once', () => {
    for (const [index, phase] of WORKFLOW_PHASES.entries()) {
      const { container, unmount } = render(<PhasePipeline currentPhase={phase.id} />);
      expect(container).toHaveTextContent(new RegExp(`^${phase.label}Step ${index + 1} of 7$`));
      unmount();
    }
  });

  it('shows a dash when there is no data', () => {
    const { container } = render(<PhasePipeline currentPhase={null} />);
    expect(container).toHaveTextContent(/^–$/);
  });
});

describe('ReplayControls', () => {
  const renderControls = (over: Partial<React.ComponentProps<typeof ReplayControls>> = {}) => {
    const props = {
      isPlaying: false,
      speed: 1 as const,
      frameIndex: 2,
      frameCount: 8,
      frameLabel: 'Sample step',
      frameCaption: 'What happens here.',
      onTogglePlay: vi.fn(),
      onSetSpeed: vi.fn(),
      onRestart: vi.fn(),
      onScrub: vi.fn(),
      ...over,
    };
    render(<ReplayControls {...props} />);
    return props;
  };

  it('plays, changes speed, restarts and scrubs', () => {
    const props = renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: '4x' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replay from start' }));
    expect(props.onTogglePlay).toHaveBeenCalledTimes(1);
    expect(props.onSetSpeed).toHaveBeenCalledWith(4);
    expect(props.onRestart).toHaveBeenCalledTimes(1);

    const slider = screen.getByRole('slider', { name: 'Replay step' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Step 3 of 8, Sample step');
    fireEvent.change(slider, { target: { value: '5' } });
    expect(props.onScrub).toHaveBeenCalledWith(5);
  });

  it('turns Play into "Replay from start" on the last step', () => {
    const props = renderControls({ frameIndex: 7 });
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Replay from start' }));
    expect(props.onRestart).toHaveBeenCalledTimes(1);
  });

  it('never cuts a caption short', () => {
    for (const frame of DEMO_SCENARIOS.flatMap((scenario) => scenario.frames)) {
      const { unmount } = render(
        <ReplayControls
          isPlaying={false}
          speed={1}
          frameIndex={0}
          frameCount={8}
          frameLabel={frame.label}
          frameCaption={frame.caption}
          onTogglePlay={vi.fn()}
          onSetSpeed={vi.fn()}
          onRestart={vi.fn()}
          onScrub={vi.fn()}
        />,
      );
      expect(screen.getByText(frame.caption).className).not.toMatch(/truncate|line-clamp|overflow/);
      unmount();
    }
  });
});

describe('StatusBanner', () => {
  const actions = (): BannerActions => ({
    onRetry: vi.fn(),
    onOpenDemo: vi.fn(),
    onDismiss: vi.fn(),
    onChooseSession: vi.fn(),
    onOpenDetails: vi.fn(),
    onShowTasks: vi.fn(),
  });

  it('says how to start the watcher when it was never there', () => {
    const on = actions();
    const { container } = render(<StatusBanner banner={{ kind: 'never-connected' }} {...on} />);
    expect(container).toHaveTextContent(
      "Can't reach Live Watcher. Run npm run start:server in the dashboard folder, then try again.",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Demo Replay' }));
    expect(on.onRetry).toHaveBeenCalledTimes(1);
    expect(on.onOpenDemo).toHaveBeenCalledTimes(1);
  });

  it('shows a reference code, never the raw server message, and Dismiss only when it can', () => {
    const on = actions();
    const { container, rerender } = render(
      <StatusBanner banner={{ kind: 'watcher-error', code: 'INTERNAL_ERROR', canDismiss: false }} {...on} />,
    );
    expect(container).toHaveTextContent('Reference: INTERNAL_ERROR');
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();

    rerender(
      <StatusBanner banner={{ kind: 'watcher-error', code: 'INTERNAL_ERROR', canDismiss: true }} {...on} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(on.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('quotes the question and opens its details', () => {
    const on = actions();
    const { container } = render(<StatusBanner banner={{ kind: 'needs-you', task: blockedTask }} {...on} />);
    expect(container).toHaveTextContent(
      'Data Architect needs you: Retain deleted transcripts for 7d or purge immediately?',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open details' }));
    expect(on.onOpenDetails).toHaveBeenCalledWith('t2');
  });
});

describe('RenderGalleryModal', () => {
  it('offers "Show in colony" only where it does something', () => {
    const onFocusAgent = vi.fn();
    render(
      <RenderGalleryModal
        open
        agentsWithTasks={new Set(['ux-designer'])}
        onClose={vi.fn()}
        onFocusAgent={onFocusAgent}
      />,
    );
    const gallery = screen.getByRole('dialog', { name: 'Colony gallery' });
    expect(within(gallery).getByText(/and the 8 agent buildings/)).toBeInTheDocument();

    const card = (title: string) => within(gallery).getByText(title).closest('article')!;
    expect(within(card('Chief of Staff Lander')).getByRole('button', { name: 'Show in colony' })).toBeInTheDocument();
    fireEvent.click(within(card('UX Design Observatory')).getByRole('button', { name: 'Show in colony' }));
    expect(onFocusAgent).toHaveBeenCalledWith('ux-designer');
    expect(within(card('Privacy Security Vault')).getByText('No task in this session')).toBeInTheDocument();
    expect(within(card('Privacy Security Vault')).queryByRole('button', { name: 'Show in colony' })).toBeNull();
  });

  it('keeps the title when an image fails', () => {
    render(<RenderGalleryModal open onClose={vi.fn()} onFocusAgent={vi.fn()} />);
    const card = screen.getByText('Data Architecture Silos').closest('article')!;
    fireEvent.error(within(card).getByRole('img'));
    expect(within(card).getByText("Couldn't load this image.")).toBeInTheDocument();
    expect(within(card).getByText('Data Architecture Silos')).toBeInTheDocument();
  });
});
