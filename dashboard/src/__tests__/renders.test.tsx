import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RenderGalleryModal } from '../hud/RenderGalleryModal';
import { ALL_RENDERS, BOT_RENDER, CHIEF_OF_STAFF_RENDER, getAgentRender } from '../lib/renders';
import { BOT_ART, getAllArt, getSectorArt, HUB_ART } from '../scene/artMetrics';

const NAMES = [
  'chief-of-staff-lander',
  'agent-bot',
  'ux-designer',
  'design-systems',
  'systems-architect',
  'data-architect',
  'frontend-developer',
  'swift-macos-engineer',
  'voice-ai-engineer',
  'privacy-engineer',
];

/** Every WebP under public/renders, listed without loading any of them. */
const FILES = import.meta.glob('../../public/renders/**/*.webp', { query: '?url', import: 'default' });

describe('renders manifest', () => {
  it('points all 10 pictures and cutouts at WebP files that exist', () => {
    expect(ALL_RENDERS.map((r) => r.src)).toEqual(NAMES.map((name) => `/renders/${name}.webp`));
    expect(ALL_RENDERS.map((r) => r.imageUrl)).toEqual(ALL_RENDERS.map((r) => r.src));
    expect(ALL_RENDERS.map((r) => r.cutoutUrl)).toEqual(
      NAMES.map((name) => `/renders/cutouts/${name}.webp`),
    );
    const onDisk = Object.keys(FILES).map((path) => path.replace('../../public', ''));
    for (const asset of ALL_RENDERS) {
      expect(onDisk).toContain(asset.src);
      expect(onDisk).toContain(asset.cutoutUrl);
      expect(asset.title.length).toBeGreaterThan(3);
      expect(asset.alt.length).toBeGreaterThan(10);
    }
    expect(BOT_RENDER.isBuilding).toBe(false);
    expect(CHIEF_OF_STAFF_RENDER.category).toBe('Hub');
  });

  it('falls back to the lander for unknown or custom agents', () => {
    expect(getAgentRender('privacy-engineer').src).toBe('/renders/privacy-engineer.webp');
    expect(getAgentRender('custom-unknown-agent').src).toBe(CHIEF_OF_STAFF_RENDER.src);
  });
});

describe('art in the scene', () => {
  it('sizes every cutout and stands it on its ground point', () => {
    expect(getAllArt()).toHaveLength(10);
    for (const art of getAllArt()) {
      expect(art.up).toBeGreaterThan(0);
      expect(art.down).toBeGreaterThan(0);
      expect(art.height).toBeGreaterThanOrEqual(art.up + art.down);
      expect(Math.abs(art.offsetX)).toBeLessThan(art.width * 0.05);
    }
    expect(HUB_ART.width).toBeGreaterThan(getSectorArt('ux-designer')!.width);
    expect(BOT_ART.height).toBeLessThan(getSectorArt('ux-designer')!.height);
  });

  it('has no art for custom agents, whatever they are called', () => {
    expect(getSectorArt('general-purpose')).toBeNull();
    expect(getSectorArt('constructor')).toBeNull();
  });
});

describe('RenderGalleryModal', () => {
  it('shows all 10 pictures and steps through them enlarged', () => {
    render(<RenderGalleryModal open onClose={vi.fn()} onFocusAgent={vi.fn()} />);
    expect(screen.getAllByRole('article')).toHaveLength(10);

    fireEvent.click(screen.getByRole('button', { name: `Enlarge ${ALL_RENDERS[0]!.title}` }));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    const enlarged = screen.getByRole('dialog', { name: ALL_RENDERS[1]!.title });
    expect(within(enlarged).getByRole('img')).toHaveAttribute('src', ALL_RENDERS[1]!.src);
  });
});
