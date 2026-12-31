import type { AgentColor, AgentSpec, TaskNode, TaskStatus, WorkflowPhase } from '../types/mission';

export const AGENT_COLOR_HEX: Record<AgentColor, string> = {
  purple: '#A855F7',
  cyan: '#06B6D4',
  green: '#22C55E',
  orange: '#F97316',
  yellow: '#EAB308',
  blue: '#3B82F6',
  red: '#EF4444',
  pink: '#EC4899',
  slate: '#94A3B8',
};

/**
 * Resolves the accent hex for an agent, giving `privacy-engineer` emerald (#10B981)
 * to stay visually distinct from `design-systems` (#22C55E) per Section 6.2.
 */
export function getAgentAccentHex(agent: Pick<AgentSpec, 'name' | 'color'>): string {
  if (agent.name === 'privacy-engineer' && agent.color === 'green') {
    return '#10B981';
  }
  return AGENT_COLOR_HEX[agent.color] ?? '#94A3B8';
}

export interface StatusStyle {
  label: string;
  dotHex: string;
  rimHex: string;
  emissiveIntensity: number;
  pillClass: string;
  barClass: string;
}

export const STATUS_STYLES: Record<TaskStatus, StatusStyle> = {
  queued: {
    label: 'Queued',
    dotHex: '#64748B',
    rimHex: '#475569',
    emissiveIntensity: 0.25,
    pillClass: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    barClass: 'bg-slate-400',
  },
  briefing: {
    label: 'Briefing',
    dotHex: '#A78BFA',
    rimHex: '#A78BFA',
    emissiveIntensity: 0.9,
    pillClass: 'bg-violet-500/15 text-violet-200 border-violet-400/35',
    barClass: 'bg-violet-400',
  },
  working: {
    label: 'Working',
    dotHex: '#3B82F6',
    rimHex: '#3B82F6',
    emissiveIntensity: 1.3,
    pillClass: 'bg-blue-500/15 text-blue-200 border-blue-400/35',
    barClass: 'bg-emerald-400',
  },
  blocked: {
    label: 'Blocked',
    dotHex: '#F59E0B',
    rimHex: '#F59E0B',
    emissiveIntensity: 1.8,
    pillClass: 'bg-amber-500/20 text-amber-200 border-amber-400/45',
    barClass: 'bg-amber-400',
  },
  verifying: {
    label: 'Verifying',
    dotHex: '#38BDF8',
    rimHex: '#38BDF8',
    emissiveIntensity: 1.2,
    pillClass: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    barClass: 'bg-sky-400',
  },
  returning: {
    label: 'Returning',
    dotHex: '#C084FC',
    rimHex: '#C084FC',
    emissiveIntensity: 1.0,
    pillClass: 'bg-purple-500/20 text-purple-200 border-purple-400/40',
    barClass: 'bg-emerald-400',
  },
  done: {
    label: 'Done',
    dotHex: '#22C55E',
    rimHex: '#22C55E',
    emissiveIntensity: 0.7,
    pillClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
    barClass: 'bg-emerald-400',
  },
  partial: {
    label: 'Partial',
    dotHex: '#EAB308',
    rimHex: '#EAB308',
    emissiveIntensity: 0.8,
    pillClass: 'bg-yellow-500/15 text-yellow-200 border-yellow-400/35',
    barClass: 'bg-yellow-400',
  },
};

export const WORKFLOW_PHASES: ReadonlyArray<{ id: WorkflowPhase; label: string }> = [
  { id: 'orient', label: 'Orient' },
  { id: 'clarify', label: 'Clarify' },
  { id: 'plan', label: 'Plan' },
  { id: 'delegate', label: 'Delegate' },
  { id: 'questions', label: 'Questions' },
  { id: 'verify', label: 'Verify' },
  { id: 'close-out', label: 'Close out' },
];

export function formatElapsedMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

/** Full local date and time, for tooltips on relative times. */
export function formatExactTime(iso: string | null): string {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
}

export function computeTaskCounts(tasks: ReadonlyArray<TaskNode>): {
  working: number;
  blocked: number;
  verifying: number;
  done: number;
  queued: number;
} {
  let working = 0;
  let blocked = 0;
  let verifying = 0;
  let done = 0;
  let queued = 0;

  for (const task of tasks) {
    if (task.status === 'briefing' || task.status === 'working' || task.status === 'returning') {
      working += 1;
    } else if (task.status === 'blocked') {
      blocked += 1;
    } else if (task.status === 'verifying') {
      verifying += 1;
    } else if (task.status === 'done' || task.status === 'partial') {
      done += 1;
    } else {
      queued += 1;
    }
  }

  return { working, blocked, verifying, done, queued };
}

/** True for work that is over, whether complete or only partly. */
export function isFinished(task: Pick<TaskNode, 'status'>): boolean {
  return task.status === 'done' || task.status === 'partial';
}

/** Reports often fill an empty QUESTIONS section with "None." That is not a question. */
export function isRealQuestion(text: string | null | undefined): text is string {
  const bare = (text ?? '').trim().toLowerCase().replace(/\.$/, '');
  return bare !== '' && bare !== 'none' && bare !== 'n/a';
}

/** The one definition of "needs you", from section 1 of docs/ux/mission-control.md. */
export function needsYou(task: Pick<TaskNode, 'status' | 'escalated' | 'archived'>): boolean {
  return !task.archived && task.status !== 'done' && (task.status === 'blocked' || task.escalated);
}

/** Name parts whose capitals differ from "first letter up". */
const AGENT_NAME_PARTS: Record<string, string> = {
  ux: 'UX',
  ai: 'AI',
  ui: 'UI',
  api: 'API',
  qa: 'QA',
  ios: 'iOS',
  macos: 'macOS',
  of: 'of',
};

/** "swift-macos-engineer" -> "Swift macOS Engineer". Used by the HUD and the colony labels. */
export function shortAgentLabel(agentName: string): string {
  return agentName
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => AGENT_NAME_PARTS[part.toLowerCase()] ?? part[0]!.toUpperCase() + part.slice(1))
    .join(' ');
}

/** Local wall-clock time, "14:05:09". */
export function getShortClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export const COLONY_PALETTE = {
  terrainBase: '#B86B35',
  terrainShade: '#8C4B24',
  terrainHighlight: '#C97E44',
  basaltDeck: '#1E242E',
  basaltRim: '#2A3140',
  skyTop: '#0D1117',
  skyMid: '#1E293B',
  horizonHaze: '#D9A06C',
} as const;
