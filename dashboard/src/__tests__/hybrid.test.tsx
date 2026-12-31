import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  CUTOUT_ASPECT_RATIOS,
  getAllCutoutUrls,
  getCutoutAspectRatio,
} from '../scene/DioramaBillboard';

vi.mock('../scene/ColonyScene', () => ({
  ColonyScene: ({ renderStyle }: { renderStyle?: 'hybrid' | 'mesh' }) => (
    <div data-testid="colony-scene-mock" data-render-style={renderStyle ?? 'hybrid'}>
      ColonyScene ({renderStyle ?? 'hybrid'})
    </div>
  ),
}));

import { App } from '../App';

describe('Hybrid HD-2D mode & cutout helpers', () => {
  it('provides aspect ratios and URLs for all 10 verified transparent cutouts', () => {
    const urls = getAllCutoutUrls();
    expect(urls).toHaveLength(10);

    for (const url of urls) {
      expect(CUTOUT_ASPECT_RATIOS[url]).toBeDefined();
      const aspect = getCutoutAspectRatio(url);
      expect(aspect).toBeGreaterThan(0.5);
      expect(aspect).toBeLessThan(1.6);
    }

    // Fallback for unknown URL stays sensible
    expect(getCutoutAspectRatio('/renders/cutouts/unknown.png')).toBe(1.15);
  });

  it('defaults App to Hybrid mode and switches cleanly across Hybrid, Diorama, and 3D', () => {
    render(<App />);

    const hybridBtn = screen.getByRole('button', { name: 'Hybrid' });
    const dioramaBtn = screen.getByRole('button', { name: 'Diorama' });
    const threeBtn = screen.getByRole('button', { name: '3D' });

    expect(hybridBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('colony-scene-mock')).toHaveAttribute(
      'data-render-style',
      'hybrid',
    );

    // Switch to Diorama
    fireEvent.click(dioramaBtn);
    expect(dioramaBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('colony-scene-mock')).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Interactive Chief of Staff Mars colony diorama' }),
    ).toBeInTheDocument();

    // Switch to 3D mesh mode
    fireEvent.click(threeBtn);
    expect(threeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('colony-scene-mock')).toHaveAttribute(
      'data-render-style',
      'mesh',
    );

    // Back to Hybrid
    fireEvent.click(hybridBtn);
    expect(hybridBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('colony-scene-mock')).toHaveAttribute(
      'data-render-style',
      'hybrid',
    );
  });
});
