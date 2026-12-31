import { Profiler } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import { DioramaColonyView } from '../scene/DioramaColonyView';
import type { MissionControlSnapshot } from '../types/mission';

// Third frame: five tasks under way, with t2 (Data Architect) waiting on a question.
const blockedSnapshot = getDemoScenario('demo-full-build').frames[2]!.snapshot;

function renderDiorama(props: Partial<React.ComponentProps<typeof DioramaColonyView>> = {}) {
  const handlers = { onSelectSector: vi.fn(), onResetSelection: vi.fn() };
  const view = (extra: typeof props = {}) => (
    <DioramaColonyView
      snapshot={blockedSnapshot}
      selectedTaskId={null}
      focusNonce={0}
      reducedMotion
      {...handlers}
      {...props}
      {...extra}
    />
  );
  const result = render(view());
  const stage = result.container.querySelector<HTMLElement>('[style*="transform-origin"]')!;
  return { ...handlers, ...result, stage, update: (extra: typeof props) => result.rerender(view(extra)) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DioramaColonyView', () => {
  it('draws the hub, all 8 specialists and a bot for each task', () => {
    const { container } = renderDiorama();
    const sources = Array.from(container.querySelectorAll('img'), (img) => img.getAttribute('src'));
    for (const name of [
      'chief-of-staff-lander',
      'ux-designer',
      'design-systems',
      'systems-architect',
      'data-architect',
      'frontend-developer',
      'swift-macos-engineer',
      'voice-ai-engineer',
      'privacy-engineer',
    ]) {
      expect(sources).toContain(`/renders/cutouts/${name}.webp`);
    }
    expect(sources.filter((src) => src === '/renders/cutouts/agent-bot.webp')).toHaveLength(5);
  });

  it('names each building and its status, and marks the one that needs an answer', () => {
    const { onSelectSector, onResetSelection } = renderDiorama();
    expect(screen.getByText('? QUESTIONS')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Data Architect sector, Blocked' }));
    expect(onSelectSector).toHaveBeenCalledWith('data-architect', 't2');

    fireEvent.click(screen.getByRole('button', { name: 'Voice AI Engineer sector' }));
    expect(onSelectSector).toHaveBeenLastCalledWith('voice-ai-engineer', null);

    fireEvent.click(screen.getByRole('button', { name: /^Chief of Staff hub/ }));
    expect(onResetSelection).toHaveBeenCalledTimes(1);
  });

  it('gives a custom agent a building of its own', () => {
    const snapshot: MissionControlSnapshot = {
      ...blockedSnapshot,
      agents: [
        ...blockedSnapshot.agents,
        {
          name: 'qa-specialist',
          description: 'Custom test specialist',
          disallowedTools: [],
          color: 'slate',
          tier: 'project',
          isHub: false,
          sourcePath: '.claude/agents/qa-specialist.md',
          sectorIndex: 9,
        },
      ],
    };
    const { container } = renderDiorama({ snapshot });
    expect(container.querySelector('[data-agent="qa-specialist"] svg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'QA Specialist sector' })).toBeInTheDocument();
  });

  it('zooms with the buttons and resets', () => {
    renderDiorama();
    expect(screen.getByText('100%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in diorama' }));
    expect(screen.getByText('118%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset diorama zoom' }));
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('keeps the zoom control inside the free area', () => {
    const { update } = renderDiorama({ viewInsets: { top: 68, right: 376, bottom: 0, left: 0 } });
    const control = screen.getByRole('group', { name: 'Diorama zoom controls' });
    expect(control.style.right).toBe('392px');
    update({ viewInsets: { top: 68, right: 0, bottom: 0, left: 0 } });
    expect(control.style.right).toBe('16px');
  });

  it('moves the view on focus and reset, but not when the snapshot updates', () => {
    const { stage, update } = renderDiorama({ selectedTaskId: 't2' });
    const overview = stage.style.transform;
    expect(overview).toContain('scale(');

    update({ snapshot: structuredClone(blockedSnapshot) });
    expect(stage.style.transform).toBe(overview);

    update({ focusNonce: 1 });
    const focused = stage.style.transform;
    expect(focused).not.toBe(overview);
    update({ focusNonce: 1, snapshot: structuredClone(blockedSnapshot) });
    expect(stage.style.transform).toBe(focused);

    update({ focusNonce: 2, selectedTaskId: null });
    expect(stage.style.transform).toBe(overview);
  });

  it('leaves a view the user has moved alone when the HUD opens a panel', () => {
    const wide = { top: 68, right: 0, bottom: 0, left: 0 };
    const { stage, update } = renderDiorama({ viewInsets: wide });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in diorama' }));
    const moved = stage.style.transform;
    update({ viewInsets: { ...wide, right: 376 } });
    expect(stage.style.transform).toBe(moved);
  });

  it('animates without rendering React again', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const onRender = vi.fn();
    const { container } = render(
      <Profiler id="diorama" onRender={onRender}>
        <DioramaColonyView
          snapshot={blockedSnapshot}
          selectedTaskId={null}
          focusNonce={0}
          reducedMotion={false}
          onSelectSector={vi.fn()}
          onResetSelection={vi.fn()}
        />
      </Profiler>,
    );
    const renders = onRender.mock.calls.length;
    const bot = container.querySelector<HTMLElement>('[data-agent="ux-designer"][style*="translate3d"]')!;
    const before = bot.style.transform;

    const start = performance.now();
    act(() => {
      for (let i = 1; i <= 30; i += 1) frames.pop()!(start + i * 16);
    });
    expect(bot.style.transform).not.toBe(before);
    expect(onRender).toHaveBeenCalledTimes(renders);
  });
});
