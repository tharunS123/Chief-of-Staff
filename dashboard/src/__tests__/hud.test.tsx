import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import { PhasePipeline } from '../hud/PhasePipeline';
import { ReplayControls } from '../hud/ReplayControls';
import { StatusBanner } from '../hud/StatusBanner';
import { TaskInspector } from '../hud/TaskInspector';
import { TaskPopover } from '../hud/TaskPopover';

describe('HUD components', () => {
  const fullScenario = getDemoScenario('demo-full-build');
  const blockedSnapshot = fullScenario.frames[2]!.snapshot;
  const blockedTask = blockedSnapshot.tasks.find((t) => t.id === 't2')!;
  const blockedAgent = blockedSnapshot.agents.find((a) => a.name === 'data-architect')!;

  const sendBackSnapshot = fullScenario.frames[5]!.snapshot;
  const sendBackTask = sendBackSnapshot.tasks.find((t) => t.id === 't4')!;
  const feAgent = sendBackSnapshot.agents.find((a) => a.name === 'frontend-developer')!;

  it('renders blocked TaskPopover with QUESTIONS preview and invokes callbacks', () => {
    const onOpen = vi.fn();
    const onFocus = vi.fn();
    const onArchive = vi.fn();
    const onClose = vi.fn();

    render(
      <TaskPopover
        task={blockedTask}
        agent={blockedAgent}
        onOpen={onOpen}
        onFocus={onFocus}
        onArchive={onArchive}
        onClose={onClose}
      />,
    );

    expect(screen.getByText('Design transcript snapshot schema')).toBeInTheDocument();
    expect(screen.getByText(/Retain deleted transcripts for 7d/)).toBeInTheDocument();
    expect(screen.getByText('Blocked')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Focus' }));
    expect(onFocus).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('renders TaskInspector with Brief, DONE WHEN pass/fail evidence, REPORT BACK, and send-back round', () => {
    const onClose = vi.fn();

    render(
      <TaskInspector
        task={sendBackTask}
        agent={feAgent}
        session={sendBackSnapshot.session}
        recentEvents={sendBackSnapshot.recentEvents}
        onClose={onClose}
      />,
    );

    expect(screen.getByText('GOAL')).toBeInTheDocument();
    expect(screen.getByText('DONE WHEN')).toBeInTheDocument();
    expect(screen.getAllByText(/Missing reduced-motion fallback/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Send-Back Round 1 \/ 2/)).toBeInTheDocument();
    expect(screen.getByText('HOW TO VERIFY')).toBeInTheDocument();
    expect(screen.getByText(/Run npm run build and npm run test/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close inspector drawer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('highlights the active phase in PhasePipeline', () => {
    render(<PhasePipeline currentPhase="questions" />);
    const active = screen.getByText('Q&A').closest('li');
    expect(active).toHaveAttribute('aria-current', 'step');
  });

  it('renders ReplayControls and handles play, speed, restart, and scrubbing', () => {
    const onTogglePlay = vi.fn();
    const onSetSpeed = vi.fn();
    const onRestart = vi.fn();
    const onScrub = vi.fn();

    render(
      <ReplayControls
        isPlaying={false}
        speed={1}
        frameIndex={2}
        frameCount={8}
        frameLabel="QUESTIONS Block"
        frameCaption="Sector 4 lights amber beacon."
        onTogglePlay={onTogglePlay}
        onSetSpeed={onSetSpeed}
        onRestart={onRestart}
        onScrub={onScrub}
      />,
    );

    expect(screen.getByText('3/8')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }));
    expect(onTogglePlay).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '4x' }));
    expect(onSetSpeed).toHaveBeenCalledWith(4);

    fireEvent.click(screen.getByRole('button', { name: 'Restart replay' }));
    expect(onRestart).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Replay step scrubber'), { target: { value: '5' } });
    expect(onScrub).toHaveBeenCalledWith(5);
  });

  it('renders Offline / Stale, Error, and Empty (no logs) banners appropriately', () => {
    const onRetry = vi.fn();
    const onDemo = vi.fn();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <StatusBanner
        mode="live"
        connectionState="offline"
        errorMessage="Watcher unreachable."
        offlineSince={new Date().toISOString()}
        watcherHealth={null}
        taskCount={2}
        onRetryLive={onRetry}
        onSwitchToDemo={onDemo}
        onDismissError={onDismiss}
      />,
    );

    expect(screen.getByText('Offline / Stale')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Demo Replay' }));
    expect(onDemo).toHaveBeenCalledTimes(1);

    rerender(
      <StatusBanner
        mode="live"
        connectionState="error"
        errorMessage="HTTP 500 internal error"
        offlineSince={null}
        watcherHealth={null}
        taskCount={0}
        onRetryLive={onRetry}
        onSwitchToDemo={onDemo}
        onDismissError={onDismiss}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('HTTP 500 internal error');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error banner' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    rerender(
      <StatusBanner
        mode="live"
        connectionState="live"
        errorMessage={null}
        offlineSince={null}
        watcherHealth={{
          ok: true,
          schemaVersion: '1.0',
          pid: 123,
          uptimeMs: 5000,
          watchedRepoRedacted: '~/Developer/Chief-of-Staff',
          sources: {
            manifests: 'ok',
            antigravity: 'missing',
            claude: 'missing',
            git: 'ok',
          },
          sessionCount: 0,
        }}
        taskCount={0}
        onRetryLive={onRetry}
        onSwitchToDemo={onDemo}
        onDismissError={onDismiss}
      />,
    );

    expect(screen.getByText(/No local Antigravity or Claude Code logs found/)).toBeInTheDocument();
  });
});
