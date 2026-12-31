import os from 'node:os';

export const LIMITS = Object.freeze({
  summary: 180,
  prompt: 400,
  briefGoal: 300,
  blockedQuestion: 220,
  howToVerify: 400,
  arrayEntry: 240,
});

// `[A-Z ]*` also covers PKCS#8 ("BEGIN PRIVATE KEY"); `|$` covers a key the log cut short.
const PRIVATE_KEY_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const KNOWN_TOKEN_RE = /(sk-[a-zA-Z0-9_-]{16,}|[rsp]k_(?:live|test)_[a-zA-Z0-9]{16,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|glpat-[a-zA-Z0-9_-]{16,}|npm_[a-zA-Z0-9]{30,}|xox[baprs]-[a-zA-Z0-9-]{16,}|AIza[0-9A-Za-z_-]{30,}|(?:AKIA|ASIA)[0-9A-Z]{16}|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}(?:\.[a-zA-Z0-9_-]+)?)/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi;
// The optional suffix covers names like SECRET_ACCESS_KEY; the optional quote covers JSON ("password": "...").
const KV_SECRET_RE = /(api[_-]?key|token|secret|password|passwd|passphrase|authorization)(?:[_-][a-z0-9_-]{0,24})?["']?\s*[:=]\s*["']?(?!\[REDACTED\])[^\s"',}&]{8,}["']?/gi;
const URL_QUERY_SECRET_RE = /([?&](?:token|key|api_key|secret|sig)=)[^&\s]+/gi;
const URL_USERINFO_RE = /(:\/\/)[^\s/:@]+:[^\s/@]+@/g;

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getNormalizedHome(homeDir) {
  const raw = typeof homeDir === 'string' && homeDir.length > 0 ? homeDir : os.homedir();
  if (!raw || raw === '/') return '';
  return raw.replace(/[\\/]+$/, '');
}

const homeMatchers = new Map(); // home -> compiled patterns

function getHomeMatchers(home) {
  let matchers = homeMatchers.get(home);
  if (!matchers) {
    // No constraint on what comes before: "file:///Users/alice" and "/private/Users/alice" leak the name too.
    const end = '(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])';
    matchers = [new RegExp(`${escapeRegExp(home)}${end}`, 'gi')];
    const urlEncoded = encodeURIComponent(home);
    if (urlEncoded !== home) matchers.push(new RegExp(`${escapeRegExp(urlEncoded)}(?![A-Za-z0-9_-])`, 'gi'));
    // Claude Code names its folders by the path with every separator turned into "-".
    const dashed = home.replace(/[^A-Za-z0-9]/g, '-');
    if (dashed.length >= 6) matchers.push(new RegExp(`${escapeRegExp(dashed)}(?![A-Za-z0-9])`, 'gi'));
    if (homeMatchers.size > 16) homeMatchers.clear();
    homeMatchers.set(home, matchers);
  }
  return matchers;
}

/**
 * Replaces occurrences of the user's home directory (plain, URL-encoded or
 * dash-encoded) with `~`.
 */
export function shortenHomePath(value, homeDir) {
  if (typeof value !== 'string') return '';
  const home = getNormalizedHome(homeDir);
  if (!home) return value;
  let out = value;
  for (const matcher of getHomeMatchers(home)) out = out.replace(matcher, '~');
  return out;
}

/**
 * Truncates text to at most `maxLen` characters, appending an ellipsis if shortened.
 */
export function truncateText(value, maxLen) {
  if (typeof value !== 'string') return '';
  if (!Number.isFinite(maxLen) || maxLen <= 0 || value.length <= maxLen) {
    return value;
  }
  if (maxLen === 1) return '…';
  return `${value.slice(0, maxLen - 1)}…`;
}

/**
 * Redacts secrets and home directory paths from a string, then enforces an optional truncation cap.
 */
export function redactText(value, maxLen, options = {}) {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'string' ? value : String(value);

  text = text.replace(PRIVATE_KEY_RE, '[REDACTED]');
  text = text.replace(URL_USERINFO_RE, '$1[REDACTED]@');
  text = text.replace(URL_QUERY_SECRET_RE, '$1[REDACTED]');
  text = text.replace(BEARER_RE, '[REDACTED]');
  text = text.replace(KV_SECRET_RE, '[REDACTED]');
  text = text.replace(KNOWN_TOKEN_RE, '[REDACTED]');
  text = shortenHomePath(text, options.homeDir);

  if (typeof maxLen === 'number') {
    text = truncateText(text, maxLen);
  }
  return text;
}

/**
 * Redacts a filesystem path (replaces home directory with `~` and scrubs secrets).
 */
export function redactPath(value, maxLen = LIMITS.arrayEntry, options = {}) {
  return redactText(value, maxLen, options);
}

/**
 * Redacts an array of strings, capping each entry length and optionally the array length.
 */
export function redactArray(values, maxEntryLen = LIMITS.arrayEntry, options = {}) {
  if (!Array.isArray(values)) return [];
  const maxItems = typeof options.maxItems === 'number' ? options.maxItems : values.length;
  return values
    .slice(0, maxItems)
    .map((item) => redactText(item, maxEntryLen, options))
    .filter((item) => item.length > 0);
}

export function redactGitSummary(git, options = {}) {
  if (!git || typeof git !== 'object') {
    return { branch: null, statusShort: [], recentCommits: [], available: false };
  }
  return {
    branch: git.branch ? redactText(git.branch, LIMITS.arrayEntry, options) : null,
    statusShort: redactArray(git.statusShort, LIMITS.arrayEntry, { ...options, maxItems: 50 }),
    recentCommits: redactArray(git.recentCommits, LIMITS.arrayEntry, { ...options, maxItems: 5 }),
    available: Boolean(git.available),
  };
}

export function redactReportBack(report, options = {}) {
  if (!report || typeof report !== 'object') return null;
  const status = report.status === 'done' || report.status === 'partial' || report.status === 'blocked'
    ? report.status
    : 'partial';
  return {
    status,
    createdOrChanged: redactArray(report.createdOrChanged, LIMITS.arrayEntry, options),
    howToVerify: redactText(report.howToVerify ?? '', LIMITS.howToVerify, options),
    assumptions: redactArray(report.assumptions, LIMITS.arrayEntry, options),
    questions: redactArray(report.questions, LIMITS.arrayEntry, options),
    proposedDeletions: redactArray(report.proposedDeletions, LIMITS.arrayEntry, options),
    reportedAt: typeof report.reportedAt === 'string' ? report.reportedAt : new Date(0).toISOString(),
  };
}

export function redactTaskNode(task, options = {}) {
  const brief = task?.brief ?? {};
  const doneWhen = Array.isArray(brief.doneWhen)
    ? brief.doneWhen.map((check) => ({
        id: redactText(check?.id ?? '', 80, options),
        label: redactText(check?.label ?? '', LIMITS.arrayEntry, options),
        state: check?.state === 'pass' || check?.state === 'fail' ? check.state : 'pending',
        ...(check?.evidence !== undefined
          ? { evidence: redactText(check.evidence, LIMITS.arrayEntry, options) }
          : {}),
      }))
    : [];

  const out = {
    id: redactText(task?.id ?? '', 80, options),
    title: redactText(task?.title ?? '', LIMITS.arrayEntry, options),
    agentName: redactText(task?.agentName ?? '', 80, options),
    agentId: redactText(task?.agentId ?? '', 120, options),
    status: task?.status ?? 'queued',
    phase: task?.phase ?? 'orient',
    dependsOn: redactArray(task?.dependsOn, 80, options),
    deliverables: redactArray(task?.deliverables, LIMITS.arrayEntry, options),
    progress: Math.max(0, Math.min(100, Math.round(Number(task?.progress) || 0))),
    round: Math.max(0, Math.round(Number(task?.round) || 0)),
    escalated: Boolean(task?.escalated),
    startedAt: task?.startedAt ?? null,
    updatedAt: typeof task?.updatedAt === 'string' ? task.updatedAt : new Date(0).toISOString(),
    completedAt: task?.completedAt ?? null,
    elapsedMs: Math.max(0, Math.round(Number(task?.elapsedMs) || 0)),
    brief: {
      goal: redactText(brief.goal ?? '', LIMITS.briefGoal, options),
      context: redactArray(brief.context, LIMITS.arrayEntry, options),
      create: redactArray(brief.create, LIMITS.arrayEntry, options),
      doneWhen,
      constraints: redactArray(brief.constraints, LIMITS.arrayEntry, options),
      ifBlocked: redactText(brief.ifBlocked ?? '', LIMITS.arrayEntry, options),
    },
    reportBack: redactReportBack(task?.reportBack, options),
    archived: Boolean(task?.archived),
  };

  if (task?.blockedQuestion !== undefined && task.blockedQuestion !== null && String(task.blockedQuestion).length > 0) {
    out.blockedQuestion = redactText(task.blockedQuestion, LIMITS.blockedQuestion, options);
  }

  return out;
}

export function redactAgentSpec(agent, options = {}) {
  return {
    name: redactText(agent?.name ?? '', 80, options),
    description: redactText(agent?.description ?? '', LIMITS.arrayEntry, options),
    disallowedTools: redactArray(agent?.disallowedTools, 80, options),
    color: agent?.color ?? 'slate',
    tier: agent?.tier ?? 'other',
    isHub: Boolean(agent?.isHub),
    sourcePath: redactPath(agent?.sourcePath ?? '', LIMITS.arrayEntry, options),
    sectorIndex: Math.max(0, Math.round(Number(agent?.sectorIndex) || 0)),
  };
}

export function redactEvent(event, options = {}) {
  const out = {
    seq: Math.max(0, Math.round(Number(event?.seq) || 0)),
    sessionId: redactText(event?.sessionId ?? '', 80, options),
    timestamp: typeof event?.timestamp === 'string' ? event.timestamp : new Date(0).toISOString(),
    kind: event?.kind ?? 'warning',
    phase: event?.phase ?? 'orient',
    summary: redactText(event?.summary ?? '', LIMITS.summary, options),
  };

  if (event?.taskId !== undefined) out.taskId = redactText(event.taskId, 80, options);
  if (event?.agentName !== undefined) out.agentName = redactText(event.agentName, 80, options);
  if (event?.payload && typeof event.payload === 'object') {
    const payload = {};
    if (event.payload.git) payload.git = redactGitSummary(event.payload.git, options);
    if (typeof event.payload.skippedLines === 'number') {
      payload.skippedLines = Math.max(0, Math.round(event.payload.skippedLines));
    }
    if (typeof event.payload.id === 'string') payload.id = redactText(event.payload.id, 80, options);
    if (typeof event.payload.title === 'string') payload.title = redactText(event.payload.title, LIMITS.arrayEntry, options);
    if (typeof event.payload.agentName === 'string') payload.agentName = redactText(event.payload.agentName, 80, options);
    if (typeof event.payload.agentId === 'string') payload.agentId = redactText(event.payload.agentId, 120, options);
    if (typeof event.payload.status === 'string') payload.status = event.payload.status;
    if (typeof event.payload.phase === 'string') payload.phase = event.payload.phase;
    if (typeof event.payload.progress === 'number') {
      payload.progress = Math.max(0, Math.min(100, Math.round(event.payload.progress)));
    }
    if (typeof event.payload.round === 'number') {
      payload.round = Math.max(0, Math.round(event.payload.round));
    }
    if (typeof event.payload.elapsedMs === 'number') {
      payload.elapsedMs = Math.max(0, Math.round(event.payload.elapsedMs));
    }
    for (const key of ['startedAt', 'completedAt']) {
      const value = event.payload[key];
      if (value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)))) payload[key] = value;
    }
    if (Array.isArray(event.payload.deliverables)) {
      payload.deliverables = redactArray(event.payload.deliverables, LIMITS.arrayEntry, options);
    }
    if (typeof event.payload.escalated === 'boolean') payload.escalated = event.payload.escalated;
    if (typeof event.payload.blockedQuestion === 'string') {
      payload.blockedQuestion = redactText(event.payload.blockedQuestion, LIMITS.blockedQuestion, options);
    }
    if (event.payload.reportBack) payload.reportBack = redactReportBack(event.payload.reportBack, options);
    if (Object.keys(payload).length > 0) out.payload = payload;
  }

  return out;
}

export function redactSession(session, options = {}) {
  return {
    id: redactText(session?.id ?? '', 80, options),
    label: redactText(session?.label ?? '', LIMITS.summary, options),
    source: session?.source ?? 'antigravity',
    repoName: redactText(session?.repoName ?? '', 120, options),
    repoPathRedacted: redactPath(session?.repoPathRedacted ?? '', LIMITS.arrayEntry, options),
    prompt: redactText(session?.prompt ?? '', LIMITS.prompt, options),
    jobSize: session?.jobSize ?? 'small',
    phase: session?.phase ?? 'orient',
    startedAt: typeof session?.startedAt === 'string' ? session.startedAt : new Date(0).toISOString(),
    updatedAt: typeof session?.updatedAt === 'string' ? session.updatedAt : new Date(0).toISOString(),
    clarifyingQuestions: redactArray(session?.clarifyingQuestions, LIMITS.arrayEntry, options),
    clarifyingAnswers: redactArray(session?.clarifyingAnswers, LIMITS.arrayEntry, options),
    activeAgentCount: Math.max(0, Math.round(Number(session?.activeAgentCount) || 0)),
    totalAgentRuns: Math.max(0, Math.round(Number(session?.totalAgentRuns) || 0)),
    git: redactGitSummary(session?.git, options),
  };
}

export function redactSnapshot(snapshot, options = {}) {
  return {
    schemaVersion: '1.0',
    mode: snapshot?.mode === 'demo' ? 'demo' : 'live',
    revision: Math.max(0, Math.round(Number(snapshot?.revision) || 0)),
    generatedAt: typeof snapshot?.generatedAt === 'string' ? snapshot.generatedAt : new Date().toISOString(),
    session: redactSession(snapshot?.session, options),
    agents: Array.isArray(snapshot?.agents)
      ? snapshot.agents.map((agent) => redactAgentSpec(agent, options))
      : [],
    tasks: Array.isArray(snapshot?.tasks)
      ? snapshot.tasks.map((task) => redactTaskNode(task, options))
      : [],
    recentEvents: Array.isArray(snapshot?.recentEvents)
      ? snapshot.recentEvents.slice(-100).map((event) => redactEvent(event, options))
      : [],
    warnings: redactArray(snapshot?.warnings, LIMITS.summary, { ...options, maxItems: 50 }),
    counts: {
      working: Math.max(0, Math.round(Number(snapshot?.counts?.working) || 0)),
      blocked: Math.max(0, Math.round(Number(snapshot?.counts?.blocked) || 0)),
      verifying: Math.max(0, Math.round(Number(snapshot?.counts?.verifying) || 0)),
      done: Math.max(0, Math.round(Number(snapshot?.counts?.done) || 0)),
      queued: Math.max(0, Math.round(Number(snapshot?.counts?.queued) || 0)),
    },
  };
}

export function redactSessionSummary(summary, options = {}) {
  return {
    id: redactText(summary?.id ?? '', 80, options),
    label: redactText(summary?.label ?? '', LIMITS.summary, options),
    source: summary?.source === 'claude' ? 'claude' : 'antigravity',
    phase: summary?.phase ?? 'orient',
    updatedAt: typeof summary?.updatedAt === 'string' ? summary.updatedAt : new Date(0).toISOString(),
    taskCount: Math.max(0, Math.round(Number(summary?.taskCount) || 0)),
    blockedCount: Math.max(0, Math.round(Number(summary?.blockedCount) || 0)),
    repoName: redactText(summary?.repoName ?? '', 120, options),
    repoPathRedacted: redactPath(summary?.repoPathRedacted ?? '', LIMITS.arrayEntry, options),
    branch: summary?.branch ? redactText(summary.branch, LIMITS.arrayEntry, options) : null,
    isWatchedRepo: Boolean(summary?.isWatchedRepo),
  };
}

export function redactHealth(health, options = {}) {
  return {
    ok: true,
    schemaVersion: '1.0',
    pid: health.pid,
    uptimeMs: Math.max(0, Math.round(Number(health.uptimeMs) || 0)),
    watchedRepoRedacted: redactPath(health.watchedRepoRedacted ?? '', LIMITS.arrayEntry, options),
    sources: {
      manifests: health.sources?.manifests ?? 'missing',
      antigravity: health.sources?.antigravity ?? 'missing',
      claude: health.sources?.claude ?? 'missing',
      git: health.sources?.git ?? 'unavailable',
    },
    sessionCount: Math.max(0, Math.round(Number(health.sessionCount) || 0)),
  };
}
