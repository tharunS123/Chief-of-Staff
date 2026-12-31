export type ModeSource = 'demo' | 'live';
export type WorkflowPhase = 'orient' | 'clarify' | 'plan' | 'delegate' | 'questions' | 'verify' | 'close-out';
export type DiscoveryTier = 'project' | 'user' | 'bundled' | 'other';
export type JobSize = 'question' | 'small' | 'medium' | 'large';
export type AgentColor = 'purple' | 'cyan' | 'green' | 'orange' | 'yellow' | 'blue' | 'red' | 'pink' | 'slate';
export type TaskStatus = 'queued' | 'briefing' | 'working' | 'blocked' | 'verifying' | 'returning' | 'done' | 'partial';
export type ReportStatus = 'done' | 'partial' | 'blocked';

export interface AgentSpec {
  name: string;
  description: string;
  disallowedTools: string[];
  color: AgentColor;
  tier: DiscoveryTier;
  isHub: boolean; // true only for 'chief-of-staff'
  sourcePath: string; // repo-relative or '~/...' redacted path
  sectorIndex: number; // 0 = hub, 1..n = roster order; does not decide where a building stands
}

export interface DoneWhenCheck {
  id: string;
  label: string;
  state: 'pending' | 'pass' | 'fail';
  evidence?: string;
}

export interface BriefSpec {
  goal: string;
  context: string[];
  create: string[];
  doneWhen: DoneWhenCheck[];
  constraints: string[];
  ifBlocked: string;
}

export interface ReportBack {
  status: ReportStatus;
  createdOrChanged: string[];
  howToVerify: string;
  assumptions: string[];
  questions: string[];
  proposedDeletions: string[];
  reportedAt: string; // ISO-8601
}

export interface TaskNode {
  id: string;
  title: string;
  agentName: string;
  agentId: string; // session-scoped invocation id (needed for send-back)
  status: TaskStatus;
  phase: WorkflowPhase;
  dependsOn: string[];
  deliverables: string[];
  progress: number; // 0..100 integer
  round: number; // send-back round count: 0 = initial, max 2 before user escalation
  escalated: boolean; // true when round >= 2 and issue persists
  startedAt: string | null; // ISO-8601
  updatedAt: string; // ISO-8601
  completedAt: string | null;
  elapsedMs: number;
  brief: BriefSpec;
  reportBack: ReportBack | null;
  blockedQuestion?: string; // concise summary when status === 'blocked'
  archived: boolean; // UI-only archive toggle or close-out flag
}

export interface GitSummary {
  branch: string | null;
  statusShort: string[]; // capped at 50 lines, redacted
  recentCommits: string[]; // up to 5 from `git log --oneline -5`
  available: boolean;
}

export interface RunSession {
  id: string; // safe slug matching /^[a-zA-Z0-9_-]{1,80}$/
  label: string;
  source: 'demo' | 'antigravity' | 'claude';
  repoName: string; // the session's own project
  repoPathRedacted: string; // '~/Developer/Chief-of-Staff' etc.; '' when the log does not say
  prompt: string;
  jobSize: JobSize;
  phase: WorkflowPhase;
  startedAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
  clarifyingQuestions: string[];
  clarifyingAnswers: string[];
  activeAgentCount: number; // max concurrent specialists (CoS caps at 3)
  totalAgentRuns: number; // CoS asks user before > 6
  git: GitSummary; // other projects: branch from the log only, no status/commits, available: false
}

export interface MissionEvent {
  seq: number; // monotonically increasing per session
  sessionId: string;
  timestamp: string; // ISO-8601
  kind: 'snapshot' | 'phase_changed' | 'task_updated' | 'agent_dispatched' | 'question_raised' | 'question_answered' | 'send_back' | 'report_received' | 'session_updated' | 'warning';
  phase: WorkflowPhase;
  taskId?: string;
  agentName?: string;
  summary: string; // redacted, <= 180 chars
  payload?: Partial<TaskNode> & { git?: GitSummary; skippedLines?: number };
}

export interface MissionControlSnapshot {
  schemaVersion: '1.0';
  mode: ModeSource;
  revision: number; // bumps on any snapshot mutation
  generatedAt: string; // ISO-8601
  session: RunSession;
  agents: AgentSpec[]; // always includes chief-of-staff at sectorIndex 0
  tasks: TaskNode[]; // authoritative ledger (task -> agent -> deliverables -> status)
  recentEvents: MissionEvent[]; // newest last, capped at 100
  warnings: string[]; // non-fatal parse/missing-source notices
  counts: {
    working: number; // briefing + working + returning
    blocked: number;
    verifying: number;
    done: number; // done + partial
    queued: number;
  };
}

export interface HealthResponse {
  ok: true;
  schemaVersion: '1.0';
  pid: number;
  uptimeMs: number;
  watchedRepoRedacted: string;
  sources: { manifests: 'ok' | 'empty' | 'missing'; antigravity: 'ok' | 'empty' | 'missing'; claude: 'ok' | 'empty' | 'missing'; git: 'ok' | 'unavailable' };
  sessionCount: number;
}

export interface SessionSummary {
  id: string;
  label: string;
  source: 'antigravity' | 'claude';
  phase: WorkflowPhase;
  updatedAt: string;
  taskCount: number;
  blockedCount: number;
  repoName: string; // the session's OWN project, not necessarily the watched repo
  repoPathRedacted: string; // '~/Developer/Other' etc.; '' when the log does not say
  branch: string | null; // last branch in the session's log; null when unknown or detached
  isWatchedRepo: boolean; // true when the session ran inside the watched repo
}

export interface SessionsResponse {
  sessions: SessionSummary[];
  defaultSessionId: string | null;
}

export interface ApiError {
  error: {
    code: 'BAD_REQUEST' | 'INVALID_SESSION_ID' | 'NOT_FOUND' | 'METHOD_NOT_ALLOWED' | 'FORBIDDEN_HOST' | 'SOURCE_UNAVAILABLE' | 'INTERNAL_ERROR';
    message: string;
    details?: string;
    retryable: boolean;
  };
}
