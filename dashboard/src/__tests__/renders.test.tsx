import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RenderGalleryModal } from '../hud/RenderGalleryModal';
import { TopBar } from '../hud/TopBar';
import {
  ALL_RENDERS,
  BOT_RENDER,
  CHIEF_OF_STAFF_RENDER,
  getAgentRender,
} from '../lib/renders';

const EXPECTED_FILES = [
  '/renders/chief-of-staff-lander.jpg',
  '/renders/agent-bot.jpg',
  '/renders/ux-designer.jpg',
  '/renders/design-systems.jpg',
  '/renders/systems-architect.jpg',
  '/renders/data-architect.jpg',
  '/renders/frontend-developer.jpg',
  '/renders/swift-macos-engineer.jpg',
  '/renders/voice-ai-engineer.jpg',
  '/renders/privacy-engineer.jpg',
];

const EXPECTED_CUTOUTS = [
  '/renders/cutouts/chief-of-staff-lander.png',
  '/renders/cutouts/agent-bot.png',
  '/renders/cutouts/ux-designer.png',
  '/renders/cutouts/design-systems.png',
  '/renders/cutouts/systems-architect.png',
  '/renders/cutouts/data-architect.png',
  '/renders/cutouts/frontend-developer.png',
  '/renders/cutouts/swift-macos-engineer.png',
  '/renders/cutouts/voice-ai-engineer.png',
  '/renders/cutouts/privacy-engineer.png',
];

describe('renders manifest', () => {
  it('exposes all 10 verified render asset URLs and transparent cutout URLs with metadata', () => {
    expect(ALL_RENDERS).toHaveLength(10);
    expect(ALL_RENDERS.map((r) => r.src)).toEqual(EXPECTED_FILES);
    expect(ALL_RENDERS.map((r) => r.imageUrl)).toEqual(EXPECTED_FILES);
    expect(ALL_RENDERS.map((r) => r.cutoutUrl)).toEqual(EXPECTED_CUTOUTS);

    for (const asset of ALL_RENDERS) {
      expect(asset.src).toMatch(/^\/renders\/[a-z0-9-]+\.jpg$/);
      expect(asset.cutoutUrl).toMatch(/^\/renders\/cutouts\/[a-z0-9-]+\.png$/);
      expect(asset.title.length).toBeGreaterThan(3);
      expect(asset.alt.length).toBeGreaterThan(10);
    }

    expect(BOT_RENDER.category).toBe('Character');
    expect(BOT_RENDER.isBuilding).toBe(false);
    expect(CHIEF_OF_STAFF_RENDER.category).toBe('Hub');
    expect(CHIEF_OF_STAFF_RENDER.isBuilding).toBe(true);
  });

  it('falls back to chief-of-staff-lander.jpg for unknown or custom agents', () => {
    expect(getAgentRender('privacy-engineer').src).toBe('/renders/privacy-engineer.jpg');
    expect(getAgentRender('custom-unknown-agent').src).toBe(CHIEF_OF_STAFF_RENDER.src);
  });
});

describe('RenderGalleryModal & TopBar trigger', () => {
  it('opens from the TopBar Renders button', () => {
    const onOpenGallery = vi.fn();
    render(
      <TopBar
        connectionState="demo"
        repoName="Chief-of-Staff"
        branch="main"
        onResetView={vi.fn()}
        onOpenGallery={onOpenGallery}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open 3D render gallery' }));
    expect(onOpenGallery).toHaveBeenCalledTimes(1);
  });

  it('displays all 10 cards, opens lightbox, cycles with ArrowRight, and closes with Esc', () => {
    const onClose = vi.fn();
    const onFocusAgent = vi.fn();

    render(
      <RenderGalleryModal
        open={true}
        onClose={onClose}
        onFocusAgent={onFocusAgent}
      />,
    );

    const gallery = screen.getByRole('dialog', { name: 'Colony 3D Render Gallery' });
    expect(within(gallery).getAllByRole('article')).toHaveLength(10);

    // Open lightbox on the first card (Chief of Staff Lander)
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge Chief of Staff Lander' }));
    expect(
      screen.getByRole('dialog', { name: 'Lightbox: Chief of Staff Lander' }),
    ).toBeInTheDocument();

    // Cycle right -> Colony Worker Bot
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(
      screen.getByRole('dialog', { name: 'Lightbox: Colony Worker Bot' }),
    ).toBeInTheDocument();

    // Cycle right -> UX Design Observatory (has Focus in 3D button)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    const uxLightbox = screen.getByRole('dialog', { name: 'Lightbox: UX Design Observatory' });
    expect(uxLightbox).toBeInTheDocument();

    // First Esc closes lightbox (not the whole modal)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Lightbox:/ })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Second Esc closes the gallery modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('triggers onFocusAgent and closes modal when clicking Focus in Colony on a building card', () => {
    const onClose = vi.fn();
    const onFocusAgent = vi.fn();

    render(
      <RenderGalleryModal
        open={true}
        onClose={onClose}
        onFocusAgent={onFocusAgent}
      />,
    );

    const privacyCard = screen.getByText('Privacy Security Vault').closest('article')!;
    fireEvent.click(within(privacyCard).getByRole('button', { name: 'Focus in Colony' }));
    expect(onFocusAgent).toHaveBeenCalledWith('privacy-engineer');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
