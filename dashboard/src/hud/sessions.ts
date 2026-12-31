import type { RunSession, SessionSummary } from '../types/mission';

export interface SessionGroup {
  label: 'This project' | 'Other projects';
  sessions: SessionSummary[];
}

/** The watcher cleans titles; this only catches what still cannot be shown. */
export function getSessionTitle(label: string): string {
  const title = label.trim();
  return title === '' || title.startsWith('<') ? 'Untitled session' : title;
}

export function getSourceLabel(source: Exclude<RunSession['source'], 'demo'>): string {
  return source === 'antigravity' ? 'Antigravity' : 'Claude Code';
}

/** "2 blocked", else "6 tasks", else nothing: a zero says nothing worth reading. */
export function getSessionBadge(
  session: Pick<SessionSummary, 'taskCount' | 'blockedCount'>,
): string | null {
  if (session.blockedCount > 0) return `${session.blockedCount} blocked`;
  if (session.taskCount > 0) return `${session.taskCount} ${session.taskCount === 1 ? 'task' : 'tasks'}`;
  return null;
}

function bySessionsWithTasksThenNewest(a: SessionSummary, b: SessionSummary): number {
  const hasTasks = Number(b.taskCount > 0) - Number(a.taskCount > 0);
  return hasTasks || (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
}

/** This project first, then the others. Groups with nothing in them are left out. */
export function groupSessions(sessions: ReadonlyArray<SessionSummary>): SessionGroup[] {
  const groups: SessionGroup[] = [
    { label: 'This project', sessions: sessions.filter((s) => s.isWatchedRepo) },
    { label: 'Other projects', sessions: sessions.filter((s) => !s.isWatchedRepo) },
  ];
  return groups
    .filter((group) => group.sessions.length > 0)
    .map((group) => ({ ...group, sessions: group.sessions.sort(bySessionsWithTasksThenNewest) }));
}
