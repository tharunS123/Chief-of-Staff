import { useMemo, useRef } from 'react';
import { getColonyPlacements, type ColonyShape, type GroundPoint } from './placement';
import type { AgentSpec, MissionControlSnapshot, TaskNode, TaskStatus } from '../types/mission';

export interface ColonySector {
  agent: AgentSpec;
  place: GroundPoint;
  /** The task this building represents: the most urgent unarchived one. */
  task: TaskNode | null;
}

const URGENCY: Readonly<Record<TaskStatus, number>> = {
  blocked: 8,
  working: 7,
  verifying: 6,
  briefing: 5,
  returning: 4,
  partial: 3,
  queued: 2,
  done: 1,
};

function pickTasks(tasks: ReadonlyArray<TaskNode>): ReadonlyMap<string, TaskNode> {
  const byAgent = new Map<string, TaskNode>();
  for (const task of tasks) {
    if (task.archived) continue;
    const current = byAgent.get(task.agentName);
    if (!current || URGENCY[task.status] > URGENCY[current.status]) byAgent.set(task.agentName, task);
  }
  return byAgent;
}

/** Placements that keep their identity until the set of agents (or the shape) really changes. */
function useStablePlacements(
  agents: ReadonlyArray<AgentSpec>,
  shape: ColonyShape,
): ReadonlyMap<string, GroundPoint> {
  const cache = useRef<{ key: string; value: ReadonlyMap<string, GroundPoint> } | null>(null);
  const names = agents.filter((agent) => !agent.isHub).map((agent) => agent.name);
  const key = `${shape}:${names.sort().join(',')}`;
  if (cache.current?.key !== key) {
    cache.current = { key, value: getColonyPlacements(agents, shape) };
  }
  return cache.current.value;
}

export interface ColonyModel {
  sectors: ReadonlyArray<ColonySector>;
  placements: ReadonlyMap<string, GroundPoint>;
  /** Agent the current selection belongs to, or null when nothing (or the hub) is selected. */
  selectedAgentName: string | null;
}

export function useColonyModel(
  snapshot: MissionControlSnapshot,
  selectedTaskId: string | null,
  shape: ColonyShape,
): ColonyModel {
  const placements = useStablePlacements(snapshot.agents, shape);

  const sectors = useMemo(() => {
    const tasks = pickTasks(snapshot.tasks);
    return snapshot.agents.flatMap((agent): ColonySector[] => {
      const place = placements.get(agent.name);
      if (agent.isHub || !place) return [];
      return [{ agent, place, task: tasks.get(agent.name) ?? null }];
    });
  }, [snapshot.agents, snapshot.tasks, placements]);

  const selected = selectedTaskId
    ? snapshot.tasks.find((task) => task.id === selectedTaskId)
    : undefined;
  const selectedAgentName =
    selected && placements.has(selected.agentName) ? selected.agentName : null;

  return { sectors, placements, selectedAgentName };
}
