import { render, screen } from '@testing-library/react';
import { ImageLoader } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDemoScenario } from '../demo/scenarios';
import { getAllArt } from '../scene/artMetrics';
import { ColonyScene } from '../scene/ColonyScene';
import { EagerResizeObserver } from '../scene/eagerResizeObserver';

// A canvas that never starts, as in a hidden page: nothing inside it mounts.
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  Canvas: () => <canvas />,
}));

/** Records what the page observes, and reports only when told to. */
class SilentResizeObserver {
  static observed: Element[] = [];
  static disconnects = 0;
  observe(target: Element) {
    SilentResizeObserver.observed.push(target);
  }
  unobserve() {}
  disconnect() {
    SilentResizeObserver.disconnects += 1;
  }
}

beforeEach(() => {
  SilentResizeObserver.observed = [];
  SilentResizeObserver.disconnects = 0;
  vi.stubGlobal('ResizeObserver', SilentResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const props = {
  snapshot: getDemoScenario('demo-full-build').frames[2]!.snapshot,
  selectedTaskId: null,
  focusNonce: 0,
  reducedMotion: false,
  isLoading: false,
  onSelectSector: () => {},
  onResetSelection: () => {},
};

describe('starting while the page is hidden', () => {
  it('asks for every picture on mount, without waiting for the canvas', () => {
    const load = vi.spyOn(ImageLoader.prototype, 'load').mockImplementation(() => new Image());
    render(<ColonyScene {...props} />);
    expect(load.mock.calls.map(([url]) => url).sort()).toEqual(getAllArt().map((art) => art.url).sort());
    expect(screen.getByRole('status')).toHaveTextContent('Loading colony…');
  });

  it('loads no pictures for the plain mesh view', () => {
    const load = vi.spyOn(ImageLoader.prototype, 'load').mockImplementation(() => new Image());
    render(<ColonyScene {...props} renderStyle="mesh" />);
    expect(load).not.toHaveBeenCalled();
  });

  it('measures the canvas at once, and still leaves later changes to the browser', () => {
    const report = vi.fn();
    const target = document.createElement('div');
    const observer = new EagerResizeObserver(report);
    observer.observe(target);
    expect(report).toHaveBeenCalledTimes(1);
    expect(SilentResizeObserver.observed).toEqual([target]);
    observer.disconnect();
    expect(SilentResizeObserver.disconnects).toBe(1);
  });
});
