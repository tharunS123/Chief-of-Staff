import { computeTaskCounts } from '../lib/palette';
import type {
  AgentSpec,
  MissionControlSnapshot,
  MissionEvent,
  RunSession,
  TaskNode,
} from '../types/mission';

export const BUNDLED_AGENTS: ReadonlyArray<AgentSpec> = [
  {
    name: 'chief-of-staff',
    description:
      'Orchestrates the job: asks upfront questions, plans tasks, briefs specialists, checks outputs, and summarizes results.',
    disallowedTools: ['Write', 'Edit', 'NotebookEdit'],
    color: 'purple',
    tier: 'bundled',
    isHub: true,
    sourcePath: 'agents/chief-of-staff.md',
    sectorIndex: 0,
  },
  {
    name: 'ux-designer',
    description:
      'Defines users, flows, empty/loading/error/success states, and interface copy in docs/ux/.',
    disallowedTools: ['Bash', 'NotebookEdit'],
    color: 'cyan',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/ux-designer.md',
    sectorIndex: 1,
  },
  {
    name: 'design-systems',
    description:
      'Maps designs to tokens, components, and patterns, writes proposals, and reviews UI specs/code in docs/design-system/.',
    disallowedTools: ['NotebookEdit'],
    color: 'green',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/design-systems.md',
    sectorIndex: 2,
  },
  {
    name: 'systems-architect',
    description:
      'Defines module/service boundaries, API/event contracts, resilience/security rules, and ADRs in docs/architecture/.',
    disallowedTools: ['NotebookEdit'],
    color: 'orange',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/systems-architect.md',
    sectorIndex: 3,
  },
  {
    name: 'data-architect',
    description:
      'Designs domain schemas, constraints, indexes, zero-downtime migrations/backfills, lineage, and PII/retention rules in docs/data/.',
    disallowedTools: ['NotebookEdit'],
    color: 'yellow',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/data-architect.md',
    sectorIndex: 4,
  },
  {
    name: 'frontend-developer',
    description:
      'Implements production UI components, views, client state, accessibility, and frontend tests from UX and design-system specs.',
    disallowedTools: ['NotebookEdit'],
    color: 'blue',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/frontend-developer.md',
    sectorIndex: 5,
  },
  {
    name: 'swift-macos-engineer',
    description:
      'Builds native macOS apps, menu bar/HUD interfaces, TCC permission flows, and Swift packages using Swift 6, SwiftUI, and AppKit.',
    disallowedTools: ['NotebookEdit'],
    color: 'red',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/swift-macos-engineer.md',
    sectorIndex: 6,
  },
  {
    name: 'voice-ai-engineer',
    description:
      'Implements audio capture, VAD/turn-taking, streaming/batch ASR, TTS, barge-in, and transcript post-processing across local and cloud models.',
    disallowedTools: ['NotebookEdit'],
    color: 'pink',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/voice-ai-engineer.md',
    sectorIndex: 7,
  },
  {
    name: 'privacy-engineer',
    description:
      'Implements and audits PII minimization, log/telemetry/AI-prompt redaction, consent and local-only gates, retention/erasure flows, and privacy canary tests.',
    disallowedTools: ['NotebookEdit'],
    color: 'green',
    tier: 'bundled',
    isHub: false,
    sourcePath: 'agents/privacy-engineer.md',
    sectorIndex: 8,
  },
];

export interface DemoFrameMeta {
  index: number;
  label: string;
  caption: string;
  snapshot: MissionControlSnapshot;
}

export interface DemoScenario {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  jobSize: RunSession['jobSize'];
  totalAgentRuns: number;
  activeAgentCount: number;
  defaultDurationPerFrameMs: number;
  escalationPolicyNote?: string;
  frames: ReadonlyArray<DemoFrameMeta>;
}

function makeSnapshot(
  revision: number,
  generatedAt: string,
  session: RunSession,
  tasks: TaskNode[],
  recentEvents: MissionEvent[],
  warnings: string[] = [],
): MissionControlSnapshot {
  const clonedTasks = tasks.map((task) => ({
    ...task,
    dependsOn: [...task.dependsOn],
    deliverables: [...task.deliverables],
    brief: {
      ...task.brief,
      context: [...task.brief.context],
      create: [...task.brief.create],
      constraints: [...task.brief.constraints],
      doneWhen: task.brief.doneWhen.map((c) => ({ ...c })),
    },
    reportBack: task.reportBack
      ? {
          ...task.reportBack,
          createdOrChanged: [...task.reportBack.createdOrChanged],
          assumptions: [...task.reportBack.assumptions],
          questions: [...task.reportBack.questions],
          proposedDeletions: [...task.reportBack.proposedDeletions],
        }
      : null,
  }));

  return {
    schemaVersion: '1.0',
    mode: 'demo',
    revision,
    generatedAt,
    session: {
      ...session,
      clarifyingQuestions: [...session.clarifyingQuestions],
      clarifyingAnswers: [...session.clarifyingAnswers],
      git: {
        ...session.git,
        statusShort: [...session.git.statusShort],
        recentCommits: [...session.git.recentCommits],
      },
    },
    agents: BUNDLED_AGENTS.map((a) => ({ ...a, disallowedTools: [...a.disallowedTools] })),
    tasks: clonedTasks,
    recentEvents: recentEvents.slice(-100).map((e) => ({ ...e })),
    warnings: [...warnings],
    counts: computeTaskCounts(clonedTasks),
  };
}

function buildOnboardingScenario(): DemoScenario {
  const sessionId = 'demo-onboarding';
  const start = '2026-12-31T02:40:00Z';
  const prompt =
    '/chief-of-staff Design and specify the onboarding flow for first-time teams, including empty/loading/error states and the design-system tokens it needs';

  const baseSession: RunSession = {
    id: sessionId,
    label: 'README Onboarding Flow',
    source: 'demo',
    repoName: 'Chief-of-Staff',
    repoPathRedacted: '~/Developer/Chief-of-Staff',
    prompt,
    jobSize: 'medium',
    phase: 'orient',
    startedAt: start,
    updatedAt: start,
    clarifyingQuestions: [],
    clarifyingAnswers: [],
    activeAgentCount: 1,
    totalAgentRuns: 2,
    git: {
      branch: 'main',
      statusShort: ['M docs/ux/onboarding.md', '?? docs/design-system/specs/onboarding.md'],
      recentCommits: [
        'a19f4c2 Add bundled specialist roster and validator',
        '8e04d7b Document README example onboarding transcript',
        '531c2e8 Add install.sh symlink and dry-run modes',
        '24bb901 Initial chief-of-staff skill instructions',
      ],
      available: true,
    },
  };

  const t1Base: TaskNode = {
    id: 't1',
    title: 'Specify first-time team onboarding UX',
    agentName: 'ux-designer',
    agentId: 'ag-onb-ux-01',
    status: 'queued',
    phase: 'plan',
    dependsOn: [],
    deliverables: ['docs/ux/onboarding.md'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: '2026-12-31T02:41:20Z',
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Specify the first-time onboarding flow for a small-team workspace.',
      context: [
        'The team owner creates a workspace.',
        'Invites are optional and the owner can skip to the dashboard.',
        'The sample has no existing UI. Read its README.md.',
      ],
      create: ['docs/ux/onboarding.md'],
      doneWhen: [
        {
          id: 'ux-1',
          label: 'Maps workspace creation, optional invites, and skip path to the dashboard.',
          state: 'pending',
        },
        {
          id: 'ux-2',
          label: 'Covers empty, loading, error, and success states across all three screens with copy deck.',
          state: 'pending',
        },
        {
          id: 'ux-3',
          label: 'Failed invite preserves address with retry/skip; unknown outcome offers status check.',
          state: 'pending',
        },
      ],
      constraints: [
        'UX documentation only. No production code, token definitions, deletions, commits, or pushes.',
      ],
      ifBlocked: 'Return QUESTIONS for decisions outside the brief.',
    },
    reportBack: null,
    archived: false,
  };

  const t2Base: TaskNode = {
    id: 't2',
    title: 'Define onboarding design-system tokens',
    agentName: 'design-systems',
    agentId: 'ag-onb-ds-02',
    status: 'queued',
    phase: 'plan',
    dependsOn: ['t1'],
    deliverables: ['docs/design-system/specs/onboarding.md'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: '2026-12-31T02:41:20Z',
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Translate the verified onboarding UX spec into semantic design tokens and state mappings.',
      context: [
        'Depends on docs/ux/onboarding.md passing Chief of Staff verification.',
        'Project uses a light theme with native form controls.',
      ],
      create: ['docs/design-system/specs/onboarding.md'],
      doneWhen: [
        {
          id: 'ds-1',
          label: 'Defines semantic color, spacing, and focus tokens with values or aliases.',
          state: 'pending',
        },
        {
          id: 'ds-2',
          label: '12 screen-state mappings cover all 3 screens including failure & unknown invite paths.',
          state: 'pending',
        },
        {
          id: 'ds-3',
          label: 'Text, border, error, and focus pairs meet contrast thresholds with keyboard checks.',
          state: 'pending',
        },
      ],
      constraints: [
        'Spec documentation only. No production CSS/TSX edits, deletions, commits, or pushes.',
      ],
      ifBlocked: 'Return QUESTIONS if UX handoff leaves ambiguous states.',
    },
    reportBack: null,
    archived: false,
  };

  const events: MissionEvent[] = [];
  const push = (
    seq: number,
    timestamp: string,
    kind: MissionEvent['kind'],
    phase: MissionEvent['phase'],
    summary: string,
    extra?: Pick<MissionEvent, 'taskId' | 'agentName'>,
  ): MissionEvent[] => {
    events.push({ seq, sessionId, timestamp, kind, phase, summary, ...extra });
    return events.map((e) => ({ ...e }));
  };

  const f0 = makeSnapshot(
    1,
    '2026-12-31T02:40:00Z',
    { ...baseSession, phase: 'orient', updatedAt: '2026-12-31T02:40:00Z', git: { ...baseSession.git, statusShort: [] } },
    [],
    push(1, '2026-12-31T02:40:00Z', 'phase_changed', 'orient', 'Loaded 9 bundled agents; git branch main ready.'),
  );

  const f1 = makeSnapshot(
    2,
    '2026-12-31T02:40:42Z',
    {
      ...baseSession,
      phase: 'clarify',
      updatedAt: '2026-12-31T02:40:42Z',
      clarifyingQuestions: [
        'Who starts onboarding: a team owner or an invited teammate?',
        'Are teammate invitations required or optional during setup?',
      ],
      clarifyingAnswers: [
        'A team owner creates the workspace.',
        'Invitations are optional. Owners can skip to the dashboard.',
      ],
    },
    [],
    push(2, '2026-12-31T02:40:42Z', 'question_answered', 'clarify', 'Operator answered 2 upfront clarifying questions.'),
  );

  const f2 = makeSnapshot(
    3,
    '2026-12-31T02:41:20Z',
    {
      ...baseSession,
      phase: 'plan',
      updatedAt: '2026-12-31T02:41:20Z',
      clarifyingQuestions: f1.session.clarifyingQuestions,
      clarifyingAnswers: f1.session.clarifyingAnswers,
    },
    [t1Base, t2Base],
    push(3, '2026-12-31T02:41:20Z', 'phase_changed', 'plan', 'Planned 2 sequential tasks: t1 (ux-designer) -> t2 (design-systems).'),
  );

  const f3 = makeSnapshot(
    4,
    '2026-12-31T02:42:05Z',
    {
      ...baseSession,
      phase: 'delegate',
      updatedAt: '2026-12-31T02:42:05Z',
      clarifyingQuestions: f1.session.clarifyingQuestions,
      clarifyingAnswers: f1.session.clarifyingAnswers,
    },
    [
      {
        ...t1Base,
        status: 'briefing',
        phase: 'delegate',
        progress: 12,
        startedAt: '2026-12-31T02:41:50Z',
        updatedAt: '2026-12-31T02:42:05Z',
        elapsedMs: 15_000,
      },
      t2Base,
    ],
    push(4, '2026-12-31T02:42:05Z', 'agent_dispatched', 'delegate', 'Briefed ux-designer for t1 (docs/ux/onboarding.md).', {
      taskId: 't1',
      agentName: 'ux-designer',
    }),
  );

  const f4 = makeSnapshot(
    5,
    '2026-12-31T02:43:30Z',
    {
      ...baseSession,
      phase: 'delegate',
      updatedAt: '2026-12-31T02:43:30Z',
      clarifyingQuestions: f1.session.clarifyingQuestions,
      clarifyingAnswers: f1.session.clarifyingAnswers,
    },
    [
      {
        ...t1Base,
        status: 'working',
        phase: 'delegate',
        progress: 64,
        startedAt: '2026-12-31T02:41:50Z',
        updatedAt: '2026-12-31T02:43:30Z',
        elapsedMs: 100_000,
      },
      t2Base,
    ],
    push(5, '2026-12-31T02:43:30Z', 'task_updated', 'delegate', 'ux-designer drafting 3 screens, state matrix, and 28 copy entries.', {
      taskId: 't1',
      agentName: 'ux-designer',
    }),
  );

  const t1Done: TaskNode = {
    ...t1Base,
    status: 'done',
    phase: 'verify',
    progress: 100,
    startedAt: '2026-12-31T02:41:50Z',
    updatedAt: '2026-12-31T02:44:40Z',
    completedAt: '2026-12-31T02:44:40Z',
    elapsedMs: 170_000,
    brief: {
      ...t1Base.brief,
      doneWhen: [
        {
          id: 'ux-1',
          label: 'Maps workspace creation, optional invites, and skip path to the dashboard.',
          state: 'pass',
          evidence: 'Confirmed send and skip both route cleanly to dashboard.',
        },
        {
          id: 'ux-2',
          label: 'Covers empty, loading, error, and success states across all three screens with copy deck.',
          state: 'pass',
          evidence: 'Three screens documented with 28 copy entries.',
        },
        {
          id: 'ux-3',
          label: 'Failed invite preserves address with retry/skip; unknown outcome offers status check.',
          state: 'pass',
          evidence: 'Both confirmed failure and unknown outcome branches specified.',
        },
      ],
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['docs/ux/onboarding.md'],
      howToVerify:
        'Read Flow for workspace creation, the optional invite, and the skip path to the dashboard. Read State matrix and Copy deck for all four states, 28 copy entries, and failed invite recovery.',
      assumptions: [
        'A workspace name is the only required input.',
        'The sample covers one invite during setup.',
      ],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T02:44:35Z',
    },
  };

  const f5 = makeSnapshot(
    6,
    '2026-12-31T02:44:40Z',
    {
      ...baseSession,
      phase: 'verify',
      updatedAt: '2026-12-31T02:44:40Z',
      clarifyingQuestions: f1.session.clarifyingQuestions,
      clarifyingAnswers: f1.session.clarifyingAnswers,
    },
    [t1Done, t2Base],
    push(6, '2026-12-31T02:44:40Z', 'report_received', 'verify', 'ux-designer reported done; all 3 DONE WHEN checks passed.', {
      taskId: 't1',
      agentName: 'ux-designer',
    }),
  );

  const f6 = makeSnapshot(
    7,
    '2026-12-31T02:46:10Z',
    {
      ...baseSession,
      phase: 'delegate',
      updatedAt: '2026-12-31T02:46:10Z',
      clarifyingQuestions: f1.session.clarifyingQuestions,
      clarifyingAnswers: f1.session.clarifyingAnswers,
    },
    [
      t1Done,
      {
        ...t2Base,
        status: 'working',
        phase: 'delegate',
        progress: 58,
        startedAt: '2026-12-31T02:44:55Z',
        updatedAt: '2026-12-31T02:46:10Z',
        elapsedMs: 75_000,
      },
    ],
    push(7, '2026-12-31T02:46:10Z', 'agent_dispatched', 'delegate', 'design-systems mapping 12 screen-state tokens from verified UX handoff.', {
      taskId: 't2',
      agentName: 'design-systems',
    }),
  );

  const t2Done: TaskNode = {
    ...t2Base,
    status: 'done',
    phase: 'verify',
    progress: 100,
    startedAt: '2026-12-31T02:44:55Z',
    updatedAt: '2026-12-31T02:47:20Z',
    completedAt: '2026-12-31T02:47:20Z',
    elapsedMs: 145_000,
    brief: {
      ...t2Base.brief,
      doneWhen: [
        {
          id: 'ds-1',
          label: 'Defines semantic color, spacing, and focus tokens with values or aliases.',
          state: 'pass',
          evidence: 'All semantic color, spacing, and focus aliases listed.',
        },
        {
          id: 'ds-2',
          label: '12 screen-state mappings cover all 3 screens including failure & unknown invite paths.',
          state: 'pass',
          evidence: 'Separate retry/skip and status-check mappings verified.',
        },
        {
          id: 'ds-3',
          label: 'Text, border, error, and focus pairs meet contrast thresholds with keyboard checks.',
          state: 'pass',
          evidence: 'AA/AAA contrast pairs and keyboard checklist included.',
        },
      ],
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['docs/design-system/specs/onboarding.md'],
      howToVerify:
        'Review semantic color, spacing, and focus tokens. Check the 12 screen-state mappings and follow the contrast and keyboard-focus checks.',
      assumptions: ["Covers the sample project's light theme and uses native form controls."],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T02:47:15Z',
    },
  };

  const f7 = makeSnapshot(
    8,
    '2026-12-31T02:47:45Z',
    {
      ...baseSession,
      phase: 'close-out',
      updatedAt: '2026-12-31T02:47:45Z',
      clarifyingQuestions: f1.session.clarifyingQuestions,
      clarifyingAnswers: f1.session.clarifyingAnswers,
    },
    [t1Done, t2Done],
    push(8, '2026-12-31T02:47:45Z', 'phase_changed', 'close-out', 'Both tasks verified done. Summary ready for operator.'),
  );

  return {
    id: sessionId,
    label: 'README Onboarding Flow',
    shortLabel: 'Onboarding (2 tasks)',
    description: 'Grounded in README.md example run: clarify upfront, sequential ux-designer -> design-systems handoff, full verification.',
    jobSize: 'medium',
    totalAgentRuns: 2,
    activeAgentCount: 1,
    defaultDurationPerFrameMs: 2800,
    frames: [
      { index: 0, label: 'Orient', caption: 'Roster discovered from agents/*.md (9 specialists).', snapshot: f0 },
      { index: 1, label: 'Clarify', caption: 'Two upfront questions answered in one batch.', snapshot: f1 },
      { index: 2, label: 'Plan', caption: 'Dependency-ordered ledger: t1 → t2.', snapshot: f2 },
      { index: 3, label: 'Delegate t1', caption: 'ux-designer walks lander → Sector 1 with structured brief.', snapshot: f3 },
      { index: 4, label: 'Working t1', caption: 'ux-designer drafts flow, state matrix, and 28 copy entries.', snapshot: f4 },
      { index: 5, label: 'Verify t1', caption: 'REPORT BACK received; all 3 DONE WHEN checks PASS.', snapshot: f5 },
      { index: 6, label: 'Delegate t2', caption: 'design-systems builds semantic tokens from verified UX spec.', snapshot: f6 },
      { index: 7, label: 'Close-out', caption: 'Both deliverables verified. Run summary complete.', snapshot: f7 },
    ],
  };
}

function buildFullBuildScenario(): DemoScenario {
  const sessionId = 'demo-full-build';
  const start = '2026-12-31T03:00:00Z';
  const prompt =
    '/chief-of-staff Architect, design schemas, redact logs, and build the Mission Control frontend dashboard with live watcher integration';

  const baseSession: RunSession = {
    id: sessionId,
    label: 'Full Multi-Agent Build',
    source: 'demo',
    repoName: 'Chief-of-Staff',
    repoPathRedacted: '~/Developer/Chief-of-Staff',
    prompt,
    jobSize: 'large',
    phase: 'orient',
    startedAt: start,
    updatedAt: start,
    clarifyingQuestions: [
      'Should the watcher bind strictly to localhost?',
      'Which fallback should load if no transcripts exist?',
    ],
    clarifyingAnswers: [
      'Yes — 127.0.0.1:4174 only, reject non-local Host headers.',
      'Fall back cleanly to deterministic Demo Replay.',
    ],
    activeAgentCount: 3,
    totalAgentRuns: 5,
    git: {
      branch: 'feat/mission-control',
      statusShort: [
        'A docs/architecture/api.md',
        'A docs/data/schema.md',
        'A docs/ux/dashboard.md',
        'M src/App.tsx',
        'A docs/privacy/audit.md',
      ],
      recentCommits: [
        'f91c3a0 Draft mission-control contract v1.0',
        'b22e84d Add watcher read-only boundary guidelines',
        'a19f4c2 Add bundled specialist roster and validator',
        '8e04d7b Document README example onboarding transcript',
      ],
      available: true,
    },
  };

  const t1: TaskNode = {
    id: 't1',
    title: 'Define REST & SSE API contract',
    agentName: 'systems-architect',
    agentId: 'ag-full-arch-01',
    status: 'queued',
    phase: 'plan',
    dependsOn: [],
    deliverables: ['docs/architecture/api.md'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: start,
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Specify REST/SSE contracts, backoff policy, and read-only host guards.',
      context: ['Local Node ESM watcher on 127.0.0.1:4174.', 'Frontend proxies /api via Vite.'],
      create: ['docs/architecture/api.md'],
      doneWhen: [
        { id: 'sa-1', label: 'Documents /health, /sessions, /snapshot, and /events contracts.', state: 'pending' },
        { id: 'sa-2', label: 'Defines SSE keepalive, client cap, and exponential reconnect backoff.', state: 'pending' },
      ],
      constraints: ['Architecture doc only. No server implementation.'],
      ifBlocked: 'Return QUESTIONS for ambiguous auth or CORS rules.',
    },
    reportBack: null,
    archived: false,
  };

  const t2: TaskNode = {
    id: 't2',
    title: 'Design transcript snapshot schema',
    agentName: 'data-architect',
    agentId: 'ag-full-data-02',
    status: 'queued',
    phase: 'plan',
    dependsOn: [],
    deliverables: ['docs/data/schema.md'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: start,
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Define snapshot normalization, event ring buffer bounds, and retention policy.',
      context: ['Ingests Antigravity and optional Claude Code JSONL transcripts.'],
      create: ['docs/data/schema.md'],
      doneWhen: [
        { id: 'da-1', label: 'Defines MissionControlSnapshot invariants and counter formulas.', state: 'pending' },
        { id: 'da-2', label: 'Specifies transcript deletion retention vs immediate purge.', state: 'pending' },
      ],
      constraints: ['Read-only ingestion; never mutate upstream log files.'],
      ifBlocked: 'Raise QUESTIONS for retention duration decisions.',
    },
    reportBack: null,
    archived: false,
  };

  const t3: TaskNode = {
    id: 't3',
    title: 'Design colony HUD & state matrix',
    agentName: 'ux-designer',
    agentId: 'ag-full-ux-03',
    status: 'queued',
    phase: 'plan',
    dependsOn: [],
    deliverables: ['docs/ux/dashboard.md'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: start,
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Specify popover, right sidebar, empty/offline/error states, and keyboard shortcuts.',
      context: ['Bot Crossing 3D hex colony aesthetic with dark translucent HUD.'],
      create: ['docs/ux/dashboard.md'],
      doneWhen: [
        { id: 'uxd-1', label: 'Covers loading, empty, offline/stale, error, and reduced-motion states.', state: 'pending' },
        { id: 'uxd-2', label: 'Documents Esc, Space, and focus-ring accessibility.', state: 'pending' },
      ],
      constraints: ['UX spec only; no TSX implementation.'],
      ifBlocked: 'Return QUESTIONS on missing state copy.',
    },
    reportBack: null,
    archived: false,
  };

  const t4: TaskNode = {
    id: 't4',
    title: 'Build 3D Colony frontend dashboard',
    agentName: 'frontend-developer',
    agentId: 'ag-full-fe-04',
    status: 'queued',
    phase: 'plan',
    dependsOn: ['t1', 't3'],
    deliverables: ['src/App.tsx'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: start,
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Implement interactive 3D hex colony, worker bots, sidebar ledger, and replay engine.',
      context: ['Depends on t1 API contract and t3 UX dashboard spec.'],
      create: ['src/App.tsx'],
      doneWhen: [
        { id: 'fe-1', label: 'Renders 3D hex colony, lander, bots, and floating popover.', state: 'pending' },
        { id: 'fe-2', label: 'Handles offline fallback, WebGL ErrorBoundary, and keyboard controls.', state: 'pending' },
        { id: 'fe-3', label: 'Respects prefers-reduced-motion fallback.', state: 'pending' },
      ],
      constraints: ['Strict TypeScript, no any, dispose Three.js geometries/materials.'],
      ifBlocked: 'Return QUESTIONS for contract gaps.',
    },
    reportBack: null,
    archived: false,
  };

  const t5: TaskNode = {
    id: 't5',
    title: 'Audit log redaction & canary suite',
    agentName: 'privacy-engineer',
    agentId: 'ag-full-priv-05',
    status: 'queued',
    phase: 'plan',
    dependsOn: ['t1', 't2'],
    deliverables: ['docs/privacy/audit.md'],
    progress: 0,
    round: 0,
    escalated: false,
    startedAt: null,
    updatedAt: start,
    completedAt: null,
    elapsedMs: 0,
    brief: {
      goal: 'Audit secret scrubbing, ~/ path shortening, and immediate purge behavior.',
      context: ['Depends on t1 API boundary and t2 retention decision.'],
      create: ['docs/privacy/audit.md'],
      doneWhen: [
        { id: 'pr-1', label: 'Verifies API keys, Bearer tokens, and private keys are scrubbed.', state: 'pending' },
        { id: 'pr-2', label: 'Confirms deleted transcripts are purged immediately from memory.', state: 'pending' },
      ],
      constraints: ['Never print raw secret values in audit output.'],
      ifBlocked: 'Escalate if any endpoint leaks unredacted home paths.',
    },
    reportBack: null,
    archived: false,
  };

  const ev: MissionEvent[] = [];
  const push = (
    seq: number,
    timestamp: string,
    kind: MissionEvent['kind'],
    phase: MissionEvent['phase'],
    summary: string,
    extra?: Pick<MissionEvent, 'taskId' | 'agentName'>,
  ): MissionEvent[] => {
    ev.push({ seq, sessionId, timestamp, kind, phase, summary, ...extra });
    return ev.map((e) => ({ ...e }));
  };

  const t1Done: TaskNode = {
    ...t1,
    status: 'done',
    phase: 'verify',
    progress: 100,
    startedAt: '2026-12-31T03:01:00Z',
    updatedAt: '2026-12-31T03:03:20Z',
    completedAt: '2026-12-31T03:03:20Z',
    elapsedMs: 140_000,
    brief: {
      ...t1.brief,
      doneWhen: t1.brief.doneWhen.map((c) => ({ ...c, state: 'pass', evidence: 'Verified against Section 4.' })),
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['docs/architecture/api.md'],
      howToVerify: 'Inspect endpoint table, 403 Host guard, and SSE backoff formula.',
      assumptions: ['Loopback-only local deployment.'],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:03:15Z',
    },
  };

  const t3Done: TaskNode = {
    ...t3,
    status: 'done',
    phase: 'verify',
    progress: 100,
    startedAt: '2026-12-31T03:01:00Z',
    updatedAt: '2026-12-31T03:03:40Z',
    completedAt: '2026-12-31T03:03:40Z',
    elapsedMs: 160_000,
    brief: {
      ...t3.brief,
      doneWhen: t3.brief.doneWhen.map((c) => ({ ...c, state: 'pass', evidence: 'All 6 resilience states specified.' })),
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['docs/ux/dashboard.md'],
      howToVerify: 'Check State Matrix and keyboard shortcut bindings.',
      assumptions: ['Desktop 1280px+ primary viewport with mobile collapse.'],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:03:35Z',
    },
  };

  const t2Blocked: TaskNode = {
    ...t2,
    status: 'blocked',
    phase: 'questions',
    progress: 52,
    startedAt: '2026-12-31T03:01:00Z',
    updatedAt: '2026-12-31T03:02:45Z',
    elapsedMs: 105_000,
    blockedQuestion: 'Retain deleted transcripts for 7d or purge immediately?',
    reportBack: {
      status: 'blocked',
      createdOrChanged: ['docs/data/schema.md'],
      howToVerify: 'Draft schema ready pending retention decision.',
      assumptions: ['In-memory ring buffer capped at 100 events.'],
      questions: ['Retain deleted transcripts for 7d or purge immediately?'],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:02:44Z',
    },
  };

  const t2Done: TaskNode = {
    ...t2,
    status: 'done',
    phase: 'verify',
    progress: 100,
    startedAt: '2026-12-31T03:01:00Z',
    updatedAt: '2026-12-31T03:04:30Z',
    completedAt: '2026-12-31T03:04:30Z',
    elapsedMs: 210_000,
    brief: {
      ...t2.brief,
      doneWhen: t2.brief.doneWhen.map((c) => ({ ...c, state: 'pass', evidence: 'Immediate purge rule codified.' })),
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['docs/data/schema.md'],
      howToVerify: 'Confirm immediate eviction path when source file is removed.',
      assumptions: ['Zero disk persistence in watcher.'],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:04:25Z',
    },
  };

  const t4VerifyingFail: TaskNode = {
    ...t4,
    status: 'verifying',
    phase: 'verify',
    progress: 86,
    round: 0,
    escalated: false,
    startedAt: '2026-12-31T03:04:00Z',
    updatedAt: '2026-12-31T03:06:10Z',
    elapsedMs: 130_000,
    brief: {
      ...t4.brief,
      doneWhen: [
        { id: 'fe-1', label: 'Renders 3D hex colony, lander, bots, and floating popover.', state: 'pass', evidence: 'Verified all 9 sectors + lander.' },
        { id: 'fe-2', label: 'Handles offline fallback, WebGL ErrorBoundary, and keyboard controls.', state: 'pass', evidence: 'Tests green for fallback + Esc/Space.' },
        { id: 'fe-3', label: 'Respects prefers-reduced-motion fallback.', state: 'fail', evidence: 'Missing reduced-motion fallback on bot orbit & beacon blink.' },
      ],
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['src/App.tsx'],
      howToVerify: 'Run npm run build and npm run test.',
      assumptions: ['Initial animation loop always active.'],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:06:05Z',
    },
  };

  const t4SendBack: TaskNode = {
    ...t4VerifyingFail,
    status: 'working',
    phase: 'delegate',
    progress: 72,
    round: 1,
    escalated: false,
    updatedAt: '2026-12-31T03:07:05Z',
    elapsedMs: 185_000,
  };

  const t4Done: TaskNode = {
    ...t4,
    status: 'done',
    phase: 'verify',
    progress: 100,
    round: 1,
    escalated: false,
    startedAt: '2026-12-31T03:04:00Z',
    updatedAt: '2026-12-31T03:08:25Z',
    completedAt: '2026-12-31T03:08:25Z',
    elapsedMs: 265_000,
    brief: {
      ...t4.brief,
      doneWhen: [
        { id: 'fe-1', label: 'Renders 3D hex colony, lander, bots, and floating popover.', state: 'pass', evidence: 'Verified all 9 sectors + lander.' },
        { id: 'fe-2', label: 'Handles offline fallback, WebGL ErrorBoundary, and keyboard controls.', state: 'pass', evidence: 'Tests green for fallback + Esc/Space.' },
        { id: 'fe-3', label: 'Respects prefers-reduced-motion fallback.', state: 'pass', evidence: 'Static rims, snapped bots, no lerp/blink under reduce.' },
      ],
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['src/App.tsx', 'src/lib/useReducedMotion.ts'],
      howToVerify: 'Enable Reduce Motion in OS settings and confirm bots snap without blinking.',
      assumptions: ['None'],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:08:20Z',
    },
  };

  const t5Done: TaskNode = {
    ...t5,
    status: 'done',
    phase: 'verify',
    progress: 100,
    startedAt: '2026-12-31T03:05:00Z',
    updatedAt: '2026-12-31T03:09:10Z',
    completedAt: '2026-12-31T03:09:10Z',
    elapsedMs: 250_000,
    brief: {
      ...t5.brief,
      doneWhen: t5.brief.doneWhen.map((c) => ({ ...c, state: 'pass', evidence: 'Canary suite green with zero secret leaks.' })),
    },
    reportBack: {
      status: 'done',
      createdOrChanged: ['docs/privacy/audit.md'],
      howToVerify: 'Check canary cases for sk-, Bearer, PEM, and home-path scrubbing.',
      assumptions: ['No logs leave localhost.'],
      questions: [],
      proposedDeletions: [],
      reportedAt: '2026-12-31T03:09:05Z',
    },
  };

  const f0 = makeSnapshot(
    1,
    '2026-12-31T03:00:15Z',
    { ...baseSession, phase: 'plan', updatedAt: '2026-12-31T03:00:15Z' },
    [t1, t2, t3, t4, t5],
    push(1, '2026-12-31T03:00:15Z', 'phase_changed', 'plan', 'Planned 5 tasks with parallel fan-out cap of 3 agents.'),
  );

  const f1 = makeSnapshot(
    2,
    '2026-12-31T03:01:40Z',
    { ...baseSession, phase: 'delegate', updatedAt: '2026-12-31T03:01:40Z' },
    [
      { ...t1, status: 'working', phase: 'delegate', progress: 44, startedAt: '2026-12-31T03:01:00Z', elapsedMs: 40_000 },
      { ...t2, status: 'working', phase: 'delegate', progress: 38, startedAt: '2026-12-31T03:01:00Z', elapsedMs: 40_000 },
      { ...t3, status: 'working', phase: 'delegate', progress: 50, startedAt: '2026-12-31T03:01:00Z', elapsedMs: 40_000 },
      t4,
      t5,
    ],
    push(2, '2026-12-31T03:01:40Z', 'agent_dispatched', 'delegate', 'Parallel wave 1 active (3/3 max): t1, t2, t3.'),
  );

  const f2 = makeSnapshot(
    3,
    '2026-12-31T03:02:45Z',
    { ...baseSession, phase: 'questions', updatedAt: '2026-12-31T03:02:45Z' },
    [
      { ...t1, status: 'working', phase: 'delegate', progress: 78, startedAt: '2026-12-31T03:01:00Z', elapsedMs: 105_000 },
      t2Blocked,
      { ...t3, status: 'returning', phase: 'verify', progress: 92, startedAt: '2026-12-31T03:01:00Z', elapsedMs: 105_000 },
      t4,
      t5,
    ],
    push(3, '2026-12-31T03:02:45Z', 'question_raised', 'questions', 'data-architect blocked: Retain deleted transcripts for 7d or purge immediately?', {
      taskId: 't2',
      agentName: 'data-architect',
    }),
  );

  const f3 = makeSnapshot(
    4,
    '2026-12-31T03:04:05Z',
    { ...baseSession, phase: 'delegate', updatedAt: '2026-12-31T03:04:05Z' },
    [
      t1Done,
      { ...t2, status: 'returning', phase: 'verify', progress: 94, startedAt: '2026-12-31T03:01:00Z', elapsedMs: 185_000 },
      t3Done,
      { ...t4, status: 'briefing', phase: 'delegate', progress: 15, startedAt: '2026-12-31T03:04:00Z', elapsedMs: 5_000 },
      t5,
    ],
    push(4, '2026-12-31T03:04:05Z', 'question_answered', 'delegate', 'Operator chose immediate purge; t2 resumed, t4 dispatched.', {
      taskId: 't2',
      agentName: 'data-architect',
    }),
  );

  const f4 = makeSnapshot(
    5,
    '2026-12-31T03:06:10Z',
    { ...baseSession, phase: 'verify', updatedAt: '2026-12-31T03:06:10Z' },
    [
      t1Done,
      t2Done,
      t3Done,
      t4VerifyingFail,
      { ...t5, status: 'working', phase: 'delegate', progress: 55, startedAt: '2026-12-31T03:05:00Z', elapsedMs: 70_000 },
    ],
    push(5, '2026-12-31T03:06:10Z', 'task_updated', 'verify', 't4 check FAILED: Missing reduced-motion fallback.', {
      taskId: 't4',
      agentName: 'frontend-developer',
    }),
  );

  const f5 = makeSnapshot(
    6,
    '2026-12-31T03:07:05Z',
    { ...baseSession, phase: 'delegate', updatedAt: '2026-12-31T03:07:05Z' },
    [
      t1Done,
      t2Done,
      t3Done,
      t4SendBack,
      { ...t5, status: 'verifying', phase: 'verify', progress: 91, startedAt: '2026-12-31T03:05:00Z', elapsedMs: 125_000 },
    ],
    push(6, '2026-12-31T03:07:05Z', 'send_back', 'delegate', 'Sent back t4 to same agentId (ag-full-fe-04), round 1/2.', {
      taskId: 't4',
      agentName: 'frontend-developer',
    }),
  );

  const f6 = makeSnapshot(
    7,
    '2026-12-31T03:08:25Z',
    { ...baseSession, phase: 'verify', updatedAt: '2026-12-31T03:08:25Z' },
    [
      t1Done,
      t2Done,
      t3Done,
      t4Done,
      { ...t5, status: 'returning', phase: 'verify', progress: 96, startedAt: '2026-12-31T03:05:00Z', elapsedMs: 205_000 },
    ],
    push(7, '2026-12-31T03:08:25Z', 'report_received', 'verify', 't4 round 1 passed all 3 DONE WHEN checks; t5 returning.', {
      taskId: 't4',
      agentName: 'frontend-developer',
    }),
  );

  const f7 = makeSnapshot(
    8,
    '2026-12-31T03:09:30Z',
    { ...baseSession, phase: 'close-out', updatedAt: '2026-12-31T03:09:30Z' },
    [t1Done, t2Done, t3Done, t4Done, t5Done],
    push(8, '2026-12-31T03:09:30Z', 'phase_changed', 'close-out', 'All 5 deliverables verified. Mission closed out.'),
  );

  return {
    id: sessionId,
    label: 'Full Multi-Agent Build',
    shortLabel: 'Full Build (5 tasks)',
    description: 'Parallel wave of 3 bots, amber QUESTIONS blocker at Sector 4, send-back round 1 on t4, and privacy audit close-out.',
    jobSize: 'large',
    totalAgentRuns: 5,
    activeAgentCount: 3,
    defaultDurationPerFrameMs: 3200,
    escalationPolicyNote:
      'Escalation rule: round starts at 0 and increments on each send_back. If a DONE WHEN check still fails at round >= 2, escalated flips true and status becomes blocked for operator escalation.',
    frames: [
      { index: 0, label: 'Plan', caption: '5 tasks queued; max 3 concurrent specialists enforced.', snapshot: f0 },
      { index: 1, label: 'Parallel Wave 1', caption: 't1, t2, t3 run concurrently across Sectors 3, 4, and 1.', snapshot: f1 },
      { index: 2, label: 'QUESTIONS Block', caption: 'Sector 4 lights amber beacon: retention policy decision needed.', snapshot: f2 },
      { index: 3, label: 'Resume + Wave 2', caption: 'Operator chose immediate purge; t2 resumes and t4 launches.', snapshot: f3 },
      { index: 4, label: 'Check Failed', caption: 't4 reports done, but reduced-motion DONE WHEN check fails.', snapshot: f4 },
      { index: 5, label: 'Send-Back (r1)', caption: 'Returned to same agentId ag-full-fe-04 with round 1/2.', snapshot: f5 },
      { index: 6, label: 'Verified r1', caption: 't4 passes all checks after round 1 fix; t5 returns.', snapshot: f6 },
      { index: 7, label: 'Close-out', caption: 'All 5 deliverables verified including privacy canary audit.', snapshot: f7 },
    ],
  };
}

export const DEMO_SCENARIOS: ReadonlyArray<DemoScenario> = [
  buildOnboardingScenario(),
  buildFullBuildScenario(),
];

export function getDemoScenario(id: string): DemoScenario {
  return DEMO_SCENARIOS.find((s) => s.id === id) ?? DEMO_SCENARIOS[0]!;
}

/**
 * Synthesizes an illustrative round-2 escalated example for the inspector policy tooltip/preview
 * without mutating the primary scenario ledger.
 */
export const ESCALATION_RULE_EXAMPLE = {
  round: 2,
  escalated: true,
  status: 'blocked' as const,
  reason: 'If reduced-motion still failed after send-back round 2, Chief of Staff stops retrying and escalates to the operator.',
};
