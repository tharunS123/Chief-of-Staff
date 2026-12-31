import { render } from '@testing-library/react';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BUNDLED_AGENTS, getDemoScenario } from '../demo/scenarios';
import { STATUS_STYLES } from '../lib/palette';
import { getSectorArt, HUB_ART } from '../scene/artMetrics';
import { ART_LABEL_LAYOUT, createLabelRegistry, placeLabels } from '../scene/ColonyLabels';
import {
  ART_ELEVATION,
  CAMERA_FOV_DEG,
  frameOverview,
  getFreeRect,
  getViewOffset,
} from '../scene/framing';
import { createBotPose, updateBotPose } from '../scene/botMotion';
import { getColonyPlacements, getColonyShape, HUB_POINT } from '../scene/placement';
import { stepSprings } from '../scene/spring';
import { useCameraCommand } from '../scene/useCameraCommand';
import { useColonyModel } from '../scene/colonyModel';
import type { MissionControlSnapshot, TaskStatus } from '../types/mission';

const snapshot = getDemoScenario('demo-full-build').frames[2]!.snapshot;

/** The camera wiring shared by the 3D scene and the Diorama. */
function Camera(props: {
  snapshot: MissionControlSnapshot;
  selectedTaskId: string | null;
  focusNonce: number;
  onCommand: (command: unknown) => void;
}) {
  const { selectedAgentName } = useColonyModel(props.snapshot, props.selectedTaskId, 'wide');
  useCameraCommand(props.focusNonce, selectedAgentName, props.onCommand);
  return null;
}

describe('who may move the camera', () => {
  it('stays put on mount, even with a task selected', () => {
    const onCommand = vi.fn();
    render(<Camera snapshot={snapshot} selectedTaskId="t2" focusNonce={3} onCommand={onCommand} />);
    expect(onCommand).not.toHaveBeenCalled();
  });

  it('stays put when the snapshot updates or the selection changes without a focus request', () => {
    const onCommand = vi.fn();
    const props = { focusNonce: 0, onCommand };
    const { rerender } = render(<Camera snapshot={snapshot} selectedTaskId="t2" {...props} />);
    rerender(<Camera snapshot={structuredClone(snapshot)} selectedTaskId="t2" {...props} />);
    rerender(<Camera snapshot={structuredClone(snapshot)} selectedTaskId="t1" {...props} />);
    rerender(<Camera snapshot={{ ...snapshot, tasks: [] }} selectedTaskId={null} {...props} />);
    expect(onCommand).not.toHaveBeenCalled();
  });

  it('moves once to the selected agent when focus is requested', () => {
    const onCommand = vi.fn();
    const props = { snapshot, onCommand };
    const { rerender } = render(<Camera {...props} selectedTaskId={null} focusNonce={0} />);
    rerender(<Camera {...props} selectedTaskId="t2" focusNonce={1} />);
    rerender(<Camera {...props} selectedTaskId="t2" focusNonce={1} />);
    expect(onCommand.mock.calls).toEqual([[{ kind: 'focus', agentName: 'data-architect' }]]);
  });

  it('goes back to the overview on reset', () => {
    const onCommand = vi.fn();
    const props = { snapshot, onCommand };
    const { rerender } = render(<Camera {...props} selectedTaskId="t2" focusNonce={1} />);
    rerender(<Camera {...props} selectedTaskId={null} focusNonce={2} />);
    expect(onCommand.mock.calls).toEqual([[{ kind: 'overview' }]]);
  });

  it('goes back to the overview when the source changes and brings its own snapshot', () => {
    const onCommand = vi.fn();
    const other = getDemoScenario('demo-onboarding').frames[0]!.snapshot;
    const { rerender } = render(
      <Camera snapshot={snapshot} selectedTaskId="t2" focusNonce={1} onCommand={onCommand} />,
    );
    rerender(<Camera snapshot={other} selectedTaskId={null} focusNonce={2} onCommand={onCommand} />);
    expect(onCommand.mock.calls).toEqual([[{ kind: 'overview' }]]);
  });

  it('keeps the same placements object across snapshots, so the frame is not recomputed', () => {
    const seen = new Set<unknown>();
    function Probe({ snapshot: current }: { snapshot: MissionControlSnapshot }) {
      seen.add(useColonyModel(current, null, 'wide').placements);
      return null;
    }
    const { rerender } = render(<Probe snapshot={snapshot} />);
    rerender(<Probe snapshot={structuredClone(snapshot)} />);
    rerender(<Probe snapshot={{ ...snapshot, agents: [...snapshot.agents].reverse() }} />);
    expect(seen.size).toBe(1);
  });
});

describe('camera springs', () => {
  it('settle exactly on the goal without overshooting, at any frame rate', () => {
    for (const fps of [24, 60, 120]) {
      const pose = { x: 10 };
      const velocity = { x: 0 };
      let frames = 0;
      let lowest = pose.x;
      while (!stepSprings(['x'], pose, { x: 0 }, velocity, { x: 0.001 }, 1 / fps)) {
        lowest = Math.min(lowest, pose.x);
        frames += 1;
        expect(frames).toBeLessThan(fps * 4);
      }
      expect(lowest).toBeGreaterThanOrEqual(0);
      expect(pose.x).toBe(0);
    }
  });
});

describe('labels in the opening view', () => {
  const statuses: TaskStatus[] = [
    'working', 'verifying', 'returning', 'blocked', 'briefing', 'partial', 'queued', 'done',
  ];
  const views = [
    ['1440x900', 1440, 900, { top: 68, right: 376, bottom: 0, left: 0 }],
    ['1280x800', 1280, 800, { top: 68, right: 376, bottom: 0, left: 0 }],
    ['1024x768', 1024, 768, { top: 68, right: 0, bottom: 0, left: 0 }],
    ['1024x768 with a banner', 1024, 768, { top: 140, right: 0, bottom: 0, left: 0 }],
    ['375x812', 375, 812, { top: 56, right: 0, bottom: 68, left: 0 }],
    ['375x812 with a banner', 375, 812, { top: 152, right: 0, bottom: 68, left: 0 }],
  ] as const;

  it.each(views)('are all visible and clear of the HUD at %s', (_, width, height, insets) => {
    const viewport = { width, height };
    const free = getFreeRect(viewport, insets);
    const shape = getColonyShape(free.width, free.height);
    const placements = getColonyPlacements(BUNDLED_AGENTS, shape);
    const stacked = width < 768;
    const layout = ART_LABEL_LAYOUT[shape];
    const registry = createLabelRegistry();
    const add = (
      id: string,
      place: { x: number; z: number },
      rise: number,
      priority: number,
      size: [number, number],
    ) => {
      const element = { style: {} } as HTMLElement;
      registry.set(id, { element, anchor: { place, rise, priority }, width: size[0], height: size[1] });
    };

    // Sizes measured in the browser: 6.2 px a letter at 11 px, 34 px of dot and padding.
    add('hub', HUB_POINT, layout.hub, 3, stacked ? [131, 37] : [188, 24]);
    [...placements].forEach(([name, place], i) => {
      const status = statuses[i]!;
      const word = STATUS_STYLES[status].label;
      const letters = stacked ? name.length : name.length + word.length;
      add(name, place, layout.sector, 2, [letters * 6.2 + 34, stacked ? 37 : 24]);
      if (status === 'blocked') add('beacon', place, layout.getBeacon(name), 5, [94, 24]);
    });

    const items = [
      { ...HUB_POINT, halfWidth: 2.1, up: HUB_ART.up, down: HUB_ART.down },
      ...[...placements].map(([name, place]) => {
        const { up, down } = getSectorArt(name)!;
        return { ...place, halfWidth: 1.98, up, down };
      }),
    ];
    const frame = frameOverview(items, viewport, insets);
    const camera = new PerspectiveCamera(CAMERA_FOV_DEG, width / height, 1, 600);
    camera.position.set(
      frame.targetX,
      Math.sin(ART_ELEVATION) * frame.distance,
      frame.targetZ + Math.cos(ART_ELEVATION) * frame.distance,
    );
    camera.lookAt(frame.targetX, 0, frame.targetZ);
    const offset = getViewOffset(viewport, insets);
    camera.setViewOffset(width, height, offset.x, offset.y, width, height);
    camera.updateMatrixWorld();
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

    placeLabels(registry, width, (place, rise, out) => {
      const point = new Vector3(place.x, 0, place.z).addScaledVector(up, rise).project(camera);
      out.x = (point.x * 0.5 + 0.5) * width;
      out.y = (0.5 - point.y * 0.5) * height;
      out.depth = point.z;
    });

    const hidden: string[] = [];
    registry.forEach(({ element, width: w, height: h }, id) => {
      if (element.style.visibility !== 'visible') hidden.push(id);
      const [x, y] = element.style.transform.match(/-?\d+/g)!.slice(1).map(Number) as [number, number];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(width - insets.right);
      expect(y).toBeGreaterThanOrEqual(insets.top);
      expect(y + h).toBeLessThanOrEqual(height - insets.bottom);
    });
    expect(hidden).toEqual([]);
  });
});

describe('worker bots', () => {
  const place = { x: 6.5, z: -2.2 };

  it('hold still when motion is reduced, in a different spot for each kind of work', () => {
    const spots = new Set<string>();
    for (const status of ['queued', 'briefing', 'working', 'blocked', 'partial', 'done'] as const) {
      const early = updateBotPose(createBotPose(), status, place, 0, true);
      const late = updateBotPose(createBotPose(), status, place, 7.3, true);
      expect(late).toEqual(early);
      expect(early.opacity).toBe(1);
      spots.add(`${early.x.toFixed(2)},${early.z.toFixed(2)}`);
    }
    expect(spots.size).toBe(6);
  });

  it('walk out when briefing and home when returning', () => {
    const fromHub = (status: TaskStatus, seconds: number) => {
      const { x, z } = updateBotPose(createBotPose(), status, place, seconds, false);
      return Math.hypot(x, z);
    };
    expect(fromHub('briefing', 4)).toBeGreaterThan(fromHub('briefing', 1));
    expect(fromHub('returning', 4)).toBeLessThan(fromHub('returning', 1));
  });
});
