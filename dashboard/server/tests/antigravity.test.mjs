import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeArg, syncWithAgentLogs } from '../parsers/antigravity.mjs';
import { buildSnapshot } from '../parsers/builder.mjs';
import { ag, agDraft, at, feedAg, HOME, REPORT } from './fixtures.mjs';

const ID_A = 'aaaaaaaa-1111-2222-3333-444444444444';
const ID_B = 'bbbbbbbb-1111-2222-3333-444444444444';
const snapshotOf = (draft) => buildSnapshot({ draft, manifestAgents: [], watchedRepo: '/tmp/repo', homeDir: HOME });

const launchTwo = () => agDraft([
  ag.user(0, '/chief-of-staff Build the dashboard'),
  ag.plan(
    10,
    ['invoke_subagent', { TypeName: 'frontend-developer', Role: 'HUD Engineer', Prompt: 'GOAL: Build the HUD for chief-of-staff.\n\nCREATE:\n- `src/hud/Sidebar.tsx`\n- A short note for the ux-designer' }],
    ['invoke_subagent', { TypeName: 'watcher-engineer', Role: 'Backend Engineer', Prompt: 'GOAL: Build the watcher.' }],
  ),
  ag.created(12, ID_A),
  ag.created(13, ID_B),
  ag.plan(14),
]);

describe('Antigravity arguments', () => {
  it('decodes JSON text, including text the log cut short', () => {
    assert.equal(decodeArg('"GOAL: Build \\"it\\".\\nNow"'), 'GOAL: Build "it".\nNow');
    assert.equal(decodeArg('"GOAL: Build `src/a.ts` (th\n<truncated 4110 bytes>'), 'GOAL: Build `src/a.ts` (th…');
    assert.equal(decodeArg('"One\\nTwo\\\n<truncated 12 bytes>'), 'One\nTwo…');
    assert.deepEqual(decodeArg('[{"question":"Which?"}]'), [{ question: 'Which?' }]);
    assert.equal(decodeArg('plain text'), 'plain text');
    assert.equal(decodeArg('"quoted" start of plain text'), '"quoted" start of plain text');
    assert.equal(decodeArg('[x] a checked box'), '[x] a checked box');
  });
});

describe('Antigravity tasks', () => {
  it('names the agent that does the work and starts titles after GOAL:', () => {
    const [first, second] = launchTwo().tasks;
    assert.equal(first.agentName, 'frontend-developer');
    assert.equal(second.agentName, 'watcher-engineer');
    assert.equal(first.title, 'Build the HUD for chief-of-staff.');
    assert.equal(first.brief.goal, 'Build the HUD for chief-of-staff.');
    assert.deepEqual(first.deliverables, ['src/hud/Sidebar.tsx']);
  });

  it('never guesses an agent from names mentioned in the brief', () => {
    const draft = agDraft([ag.plan(0, ['invoke_subagent', { Prompt: 'Help chief-of-staff and ux-designer.' }])]);
    assert.equal(draft.tasks[0].agentName, 'subagent');
  });

  it('uses the role as title when the brief has no goal', () => {
    const draft = agDraft([ag.plan(0, ['invoke_subagent', { TypeName: 'image-generator', Role: 'Batch A', Prompt: 'Draw five buildings.' }])]);
    assert.equal(draft.tasks[0].title, 'Batch A');
  });

  it('gives each parallel launch its own id and each report to its sender', () => {
    const draft = launchTwo();
    assert.deepEqual(draft.tasks.map((t) => t.agentId), [ID_A, ID_B]);

    feedAg(draft, [ag.message(100, ID_A, REPORT('done'))]); // No "REPORT BACK" heading: agents often leave it out.
    assert.deepEqual(draft.tasks.map((t) => t.status), ['done', 'working']);
    assert.equal(draft.tasks[0].elapsedMs, 90_000);
    assert.equal(draft.phase, 'delegate');

    feedAg(draft, [ag.message(110, ID_B, `REPORT BACK:\n- STATUS: partial\n- HOW TO VERIFY: npm test`)]);
    assert.equal(draft.tasks[1].status, 'partial');
    assert.equal(draft.phase, 'verify');
    feedAg(draft, [ag.plan(120)]);
    assert.equal(draft.phase, 'close-out');
  });

  it('is not blocked by "QUESTIONS: None."', () => {
    for (const none of ['None.', '- None.', '\n- none', 'N/A', '']) {
      const draft = launchTwo();
      feedAg(draft, [ag.message(100, ID_A, `STATUS: done\n\nQUESTIONS:${none}`), ag.message(101, ID_B, `QUESTIONS: ${none}`)]);
      assert.deepEqual(draft.tasks.map((t) => t.status), ['done', 'done'], JSON.stringify(none));
      assert.equal(snapshotOf(draft).counts.blocked, 0);
    }
  });

  it('blocks on a real question', () => {
    const draft = launchTwo();
    feedAg(draft, [ag.message(100, ID_A, 'QUESTIONS:\n- Which port?\n- None')]);
    assert.equal(draft.tasks[0].status, 'blocked');
    assert.equal(draft.tasks[0].blockedQuestion, 'Which port?');
    assert.equal(draft.phase, 'questions');
  });

  it('ignores messages from background commands and strangers', () => {
    const draft = launchTwo();
    feedAg(draft, [ag.message(100, `${ID_B}/task-47`, 'STATUS: done'), ag.message(101, 'cccccccc-0000', 'STATUS: done')]);
    assert.deepEqual(draft.tasks.map((t) => t.status), ['working', 'working']);
  });

  it('reopens the agent a follow-up was sent to and raises its round', () => {
    const draft = launchTwo();
    feedAg(draft, [
      ag.message(100, ID_A, REPORT('done')),
      ag.message(100, ID_B, REPORT('done')),
      ag.plan(500, ['send_message', { Recipient: ID_A, Message: 'FOLLOW-UP: add a legend.' }]),
    ]);
    assert.deepEqual(draft.tasks.map((t) => [t.status, t.round]), [['working', 1], ['done', 0]]);
    feedAg(draft, [ag.plan(510, ['send_message', { Recipient: ID_A, Message: 'And a title.' }]), ag.message(530, ID_A, REPORT('done'))]);
    assert.deepEqual([draft.tasks[0].status, draft.tasks[0].round, draft.tasks[0].elapsedMs], ['done', 1, 120_000]);
  });

  it('waits for the agent\'s own log before calling a free-text message its last', () => {
    const draft = launchTwo();
    feedAg(draft, [ag.message(100, ID_A, 'I drew all five.')]);
    const [task] = draft.tasks;
    assert.equal(task.status, 'returning');

    const agent = { turnOpen: true, updatedAt: at(130) };
    syncWithAgentLogs(draft, (id) => (id === ID_A ? agent : null), { homeDir: HOME });
    assert.equal(task.status, 'returning');
    assert.equal(snapshotOf(draft).tasks[0].elapsedMs, 120_000);

    agent.turnOpen = false;
    syncWithAgentLogs(draft, (id) => (id === ID_A ? agent : null), { homeDir: HOME });
    assert.equal(task.status, 'done');
    assert.equal(task.reportBack, null);
  });

  it('does not show an agent that could not start as working', () => {
    const draft = agDraft([
      ag.plan(0, ['invoke_subagent', { TypeName: 'a', Prompt: 'GOAL: x' }], ['invoke_subagent', { TypeName: 'b', Prompt: 'GOAL: y' }]),
      ag.created(1, ID_A),
      ag.result(2, 'Encountered error in step execution', 'ERROR'),
      ag.plan(3),
    ]);
    assert.deepEqual(draft.tasks.map((t) => t.status), ['working', 'blocked']);
  });

  it('takes no progress from the session\'s own checklist or test commands', () => {
    const draft = launchTwo();
    feedAg(draft, [
      ag.plan(20, ['update_steps', { steps: [{ status: 'completed', title: 'Plan' }, { status: 'pending', title: 'Verify' }] }], ['run_command', { CommandLine: 'npm test' }]),
    ]);
    assert.deepEqual(draft.tasks.map((t) => [t.status, t.progress]), [['working', 50], ['working', 50]]);
  });

  it('does not show a session without agents as verify', () => {
    const draft = agDraft([ag.user(0, 'Hi'), ag.plan(1, ['update_steps', { steps: [{ status: 'pending', title: 'Verify and test' }] }], ['run_command', { CommandLine: 'npm test' }])]);
    assert.equal(draft.phase, 'plan');
    assert.equal(snapshotOf(draft).session.jobSize, 'question');
  });

  it('pairs questions with answers and labels the session with the request', () => {
    const draft = agDraft([
      ag.user(0, '/chief-of-staff "Build the dashboard"'),
      ag.plan(1, ['ask_question', { questions: [{ question: 'Which port?' }, { question: 'None.' }, { question: 'Dark mode?' }] }]),
    ]);
    assert.equal(draft.phase, 'clarify');
    assert.equal(draft.label, 'Build the dashboard');
    feedAg(draft, [ag.result(5, 'Created At: x\nDuration: 4s\nA1: 4174\nA3: Yes')]);
    assert.deepEqual(draft.clarifyingQuestions, ['Which port?', 'Dark mode?']);
    assert.deepEqual(draft.clarifyingAnswers, ['4174', 'Yes']);
    assert.equal(draft.phase, 'plan');
  });

  it('drops the half words on both sides of a cut in a long report', () => {
    const draft = agDraft([ag.plan(0, ['invoke_subagent', { TypeName: 'a', Prompt: 'Do it.' }]), ag.created(1, ID_A)]);
    feedAg(draft, [ag.message(9, ID_A, 'STATUS: done\nCREATED:\n- src/One.tsx, src/StatusB\n<truncated 30 bytes>\nanner.tsx\n- src/Two.tsx')]);
    assert.deepEqual(draft.tasks[0].deliverables, ['src/One.tsx', 'src/Two.tsx']);
  });
});
