import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import { TopBar } from '../hud/TopBar';
import { DioramaColonyView } from '../scene/DioramaColonyView';

describe('DioramaColonyView', () => {
  const fullScenario = getDemoScenario('demo-full-build');
  const blockedSnapshot = fullScenario.frames[2]!.snapshot; // Parallel wave + t2 blocked beacon

  it('renders transparent cutout PNGs for hub, all 8 specialists, and active worker bots', () => {
    const onSelectSector = vi.fn();
    const onResetSelection = vi.fn();

    const { container } = render(
      <DioramaColonyView
        snapshot={blockedSnapshot}
        selectedTaskId="t2"
        focusNonce={0}
        reducedMotion={true}
        onSelectSector={onSelectSector}
        onResetSelection={onResetSelection}
      />,
    );

    const imgSrcs = Array.from(container.querySelectorAll('img')).map((img) =>
      img.getAttribute('src'),
    );

    expect(imgSrcs).toContain('/renders/cutouts/chief-of-staff-lander.png');
    expect(imgSrcs).toContain('/renders/cutouts/ux-designer.png');
    expect(imgSrcs).toContain('/renders/cutouts/design-systems.png');
    expect(imgSrcs).toContain('/renders/cutouts/systems-architect.png');
    expect(imgSrcs).toContain('/renders/cutouts/data-architect.png');
    expect(imgSrcs).toContain('/renders/cutouts/frontend-developer.png');
    expect(imgSrcs).toContain('/renders/cutouts/swift-macos-engineer.png');
    expect(imgSrcs).toContain('/renders/cutouts/voice-ai-engineer.png');
    expect(imgSrcs).toContain('/renders/cutouts/privacy-engineer.png');
    expect(imgSrcs).toContain('/renders/cutouts/agent-bot.png');

    // Multiple active bots rendered concurrently (5 tasks in demo-full-build)
    const botCount = imgSrcs.filter((s) => s === '/renders/cutouts/agent-bot.png').length;
    expect(botCount).toBe(5);

    // Blocked amber QUESTIONS beacon visible
    expect(screen.getByText('? QUESTIONS')).toBeInTheDocument();

    // Selecting a sector calls back cleanly with agentName & taskId
    fireEvent.click(screen.getByRole('button', { name: /Data Architect sector/i }));
    expect(onSelectSector).toHaveBeenCalledWith('data-architect', 't2');
  });

  it('supports zoom controls and custom agent glass-hex fallback cards', () => {
    const customSnapshot = {
      ...blockedSnapshot,
      agents: [
        ...blockedSnapshot.agents,
        {
          name: 'qa-specialist',
          description: 'Custom test specialist',
          disallowedTools: [],
          color: 'slate' as const,
          tier: 'project' as const,
          isHub: false,
          sourcePath: '.claude/agents/qa-specialist.md',
          sectorIndex: 9,
        },
      ],
    };

    render(
      <DioramaColonyView
        snapshot={customSnapshot}
        selectedTaskId={null}
        focusNonce={0}
        reducedMotion={true}
        onSelectSector={vi.fn()}
        onResetSelection={vi.fn()}
      />,
    );

    expect(screen.getByText('Custom Sector')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in diorama' }));
    expect(screen.getByText('118%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset diorama zoom' }));
    expect(screen.getByText('100%')).toBeInTheDocument();
  });
});

describe('TopBar Hybrid | Diorama | 3D toggle', () => {
  it('switches cleanly between Hybrid, Diorama, and 3D modes', () => {
    const onChangeViewMode = vi.fn();
    render(
      <TopBar
        connectionState="demo"
        repoName="Chief-of-Staff"
        branch="main"
        viewMode="hybrid"
        onChangeViewMode={onChangeViewMode}
        onResetView={vi.fn()}
        onOpenGallery={vi.fn()}
      />,
    );

    const hybridBtn = screen.getByRole('button', { name: 'Hybrid' });
    const dioramaBtn = screen.getByRole('button', { name: 'Diorama' });
    const threeBtn = screen.getByRole('button', { name: '3D' });

    expect(hybridBtn).toHaveAttribute('aria-pressed', 'true');
    expect(dioramaBtn).toHaveAttribute('aria-pressed', 'false');
    expect(threeBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(dioramaBtn);
    expect(onChangeViewMode).toHaveBeenCalledWith('diorama');

    fireEvent.click(threeBtn);
    expect(onChangeViewMode).toHaveBeenCalledWith('3d');
  });
});
