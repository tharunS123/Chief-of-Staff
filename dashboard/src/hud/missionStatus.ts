import {
  computeTaskCounts,
  formatRelativeTime,
  isFinished,
  isRealQuestion,
  needsYou,
  shortAgentLabel,
} from '../lib/palette';
import type { ConnectionState, LiveIssue } from '../lib/useMissionStore';
import type { RunSession, TaskNode } from '../types/mission';

/**
 * What the task is waiting for: usually a question, but also the reason when an agent failed, was
 * stopped or was declined. Copy around it has to read well with both.
 */
export function getQuestionText(task: TaskNode): string {
  if (isRealQuestion(task.blockedQuestion)) return task.blockedQuestion;
  return task.escalated
    ? 'Sent back twice and still failing its checks. Chief of Staff needs your decision.'
    : "Blocked, but the reason wasn't captured.";
}

/** The dashboard is read-only, so every "needs you" also says where to act on it. */
export function getWhereToAnswer(source: RunSession['source']): string {
  switch (source) {
    case 'claude':
      return 'Answer or continue in your Claude Code session.';
    case 'antigravity':
      return 'Answer or continue in your Antigravity session.';
    default:
      return "This is a demo, so there's nothing to answer. Press Play to continue.";
  }
}

export type StatusTone = 'needs-you' | 'working' | 'verifying' | 'queued' | 'done' | 'idle';

/** The one message on the closed sidebar's button: the first that applies wins. */
export function getStatusMessage({
  hasData,
  connectionState,
  tasks,
}: {
  hasData: boolean;
  connectionState: ConnectionState;
  tasks: ReadonlyArray<TaskNode>;
}): { text: string; tone: StatusTone } {
  if (!hasData) {
    return { text: connectionState === 'loading' ? 'Loading…' : 'No data', tone: 'idle' };
  }
  const waiting = tasks.filter(needsYou).length;
  if (waiting > 0) {
    return { text: `${waiting} ${waiting === 1 ? 'needs' : 'need'} you`, tone: 'needs-you' };
  }
  const counts = computeTaskCounts(tasks);
  if (counts.working > 0) return { text: `${counts.working} working`, tone: 'working' };
  if (counts.verifying > 0) return { text: `${counts.verifying} verifying`, tone: 'verifying' };
  if (counts.queued > 0) return { text: `${counts.queued} queued`, tone: 'queued' };
  return tasks.length > 0
    ? { text: 'All done', tone: 'done' }
    : { text: 'No tasks yet', tone: 'idle' };
}

export type HudBanner =
  | { kind: 'never-connected' }
  | { kind: 'connection-lost'; since: string }
  | { kind: 'watcher-error'; code: string; canDismiss: boolean }
  | { kind: 'session-gone' }
  | { kind: 'unreadable-update' }
  | { kind: 'needs-you'; task: TaskNode }
  | { kind: 'needs-you-many'; count: number };

export function getConnectionBanner({
  issue,
  hasData,
  generatedAt,
}: {
  issue: LiveIssue | null;
  hasData: boolean;
  generatedAt: string;
}): HudBanner | null {
  switch (issue?.kind) {
    case 'unreachable':
      return hasData ? { kind: 'connection-lost', since: generatedAt } : { kind: 'never-connected' };
    case 'watcher-error':
      return { kind: 'watcher-error', code: issue.code, canDismiss: hasData };
    case 'session-gone':
      return { kind: 'session-gone' };
    case 'unreadable-update':
      return { kind: 'unreadable-update' };
    default:
      return null;
  }
}

/** Repeats "needs you" only while its block is off screen, and never for the task already open. */
export function getNeedsYouBanner({
  tasks,
  isBlockVisible,
  openTaskId,
}: {
  tasks: ReadonlyArray<TaskNode>;
  isBlockVisible: boolean;
  openTaskId: string | null;
}): HudBanner | null {
  if (isBlockVisible) return null;
  const waiting = tasks.filter(needsYou);
  const unseen = waiting.filter((task) => task.id !== openTaskId);
  if (unseen.length === 0) return null;
  return unseen.length === 1
    ? { kind: 'needs-you', task: unseen[0]! }
    : { kind: 'needs-you-many', count: waiting.length };
}

/** The banner as plain text, for the live region. The visible banner adds code styling and times. */
export function getBannerText(banner: HudBanner): string {
  switch (banner.kind) {
    case 'never-connected':
      return "Can't reach Live Watcher. Run npm run start:server in the dashboard folder, then try again.";
    case 'connection-lost':
      return `Live Watcher disconnected. Showing data from ${formatRelativeTime(banner.since)}. Reconnecting…`;
    case 'watcher-error':
      return `Couldn't load this session. Try again, or choose another one. Reference: ${banner.code}`;
    case 'session-gone':
      return 'This session is no longer available. Choose another one.';
    case 'unreadable-update':
      return "Skipped an update that couldn't be read. New updates will still appear.";
    case 'needs-you':
      return `${shortAgentLabel(banner.task.agentName)} needs you: ${getQuestionText(banner.task)}`;
    case 'needs-you-many':
      return `${banner.count} tasks need you.`;
  }
}

export function areAllFinished(tasks: ReadonlyArray<TaskNode>): boolean {
  return tasks.length > 0 && tasks.every(isFinished);
}
