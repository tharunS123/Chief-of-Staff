// Canaries: made-up secrets and home paths planted in every kind of log content the watcher reads.
// None of them may appear in anything the server sends.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { shortenHomePath, redactText } from '../redact.mjs';
import { createMissionServer } from '../server.mjs';
import { ag, cc, HOME, jsonl, makeWorld } from './fixtures.mjs';

const cleanups = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()();
});

async function serve(options) {
  const mission = createMissionServer({ port: 0, pollIntervalMs: 0, ...options });
  cleanups.push(() => mission.close());
  const { port } = await mission.listen();
  return { mission, port };
}

function get(port, reqPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: reqPath }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

/** Sends bytes as they are, for requests an HTTP client would refuse to make. */
function sendRaw(port, text) {
  return new Promise((resolve, reject) => {
    let body = '';
    const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => { body += chunk; });
    socket.on('close', () => resolve(body));
    socket.on('error', reject);
  });
}

function assertApiError(body, code, retryable) {
  const { error } = JSON.parse(body);
  assert.equal(error.code, code);
  assert.equal(error.retryable, retryable);
  assert.ok(error.message.length > 0);
}

let canaryCount = 0;
/** A secret, a home path and the words around them; `CANARY` marks every part that must not get out. */
function plant(home) {
  canaryCount += 1;
  const n = String(canaryCount).padStart(3, '0');
  return `sk-CANARY${n}abcdefghijkl password=CANARY${n}pass ${home}/CANARYOK`;
}

async function plantedWorld() {
  const world = await makeWorld();
  cleanups.push(world.cleanup);
  const p = () => plant(world.home);
  const report = () => [
    `STATUS: done ${p()}`,
    `CREATED / CHANGED:\n- ${world.home}/src/a.ts ${p()}`,
    `HOW TO VERIFY: ${p()}`,
    `ASSUMPTIONS:\n- ${p()}`,
    `PROPOSED DELETIONS:\n- ${p()}`,
  ].join('\n');
  const brief = () => `GOAL: ${p()}\nCONTEXT:\n- ${p()}\nCREATE:\n- ${world.home}/src/a.ts\n- ${p()}\nDONE WHEN:\n- ${p()}\nCONSTRAINTS:\n- ${p()}\nIF BLOCKED: ${p()}`;
  const agent = (n, seconds, extra = {}) => [
    cc.use(seconds, 'Agent', { description: p(), subagent_type: p(), prompt: brief(), ...extra }, `toolu_${n}`),
    cc.launched(seconds + 1, `toolu_${n}`, `agent${n}`),
  ];

  const claude = [
    cc.user(0, `<command-args>${p()}</command-args>`),
    cc.use(1, 'AskUserQuestion', { questions: [{ question: p() }] }, 'toolu_ask'),
    cc.result(2, 'toolu_ask', p(), { answers: { [p()]: p() } }),
    ...agent(1, 3),
    cc.handBack(10, 'agent1', report()),
    cc.notice(10, { agentId: 'agent1', callId: 'toolu_1', summary: p(), durationMs: 5 }),
    ...agent(2, 11),
    cc.notice(12, { agentId: 'agent2', callId: 'toolu_2', status: 'failed', summary: p(), result: p() }),
    ...agent(3, 13),
    cc.notice(20, { agentId: 'agent3', callId: 'toolu_3', result: report() }),
    ...agent(4, 21),
    cc.handBack(22, 'agent4', `QUESTIONS:\n- ${p()}`),
    cc.use(23, 'SendMessage', { to: 'agent4', message: p() }, 'toolu_msg'),
    cc.result(24, 'toolu_msg', p(), { success: true, resumedAgentId: 'agent4' }),
    cc.use(25, 'Task', { description: p(), subagent_type: 'x', prompt: brief() }, 'toolu_fg'),
    cc.result(26, 'toolu_fg', `API Error: ${p()}`, `Error: ${p()}`, { is_error: true }),
  ];
  const antigravity = [
    ag.user(0, p()),
    ag.plan(1, ['ask_question', { questions: [{ question: p() }] }]),
    ag.result(2, `A1: ${p()}`),
    ag.plan(3, ['read_file', { Path: path.join(world.repo, 'a.md') }], ['invoke_subagent', { TypeName: p(), Role: p(), Prompt: brief() }], ['invoke_subagent', { TypeName: 'b', Role: p(), Prompt: p() }]),
    ag.created(4, 'aaaa-1111'),
    ag.result(5, `Encountered error in step execution: ${p()}`, 'ERROR'),
    ag.message(6, 'aaaa-1111', report()),
    ag.plan(7),
  ];
  return { world, claude, antigravity };
}

/** Everything a client can get, including the SSE frames sent while `append` runs. */
async function everythingServed(port, mission, append) {
  const sessions = JSON.parse((await get(port, '/api/sessions')).body).sessions;
  const bodies = [(await get(port, '/api/health')).body, (await get(port, '/api/sessions')).body];
  for (const { id } of sessions) bodies.push((await get(port, `/api/snapshot?sessionId=${id}`)).body);

  const stream = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/events' }, resolve).on('error', reject);
  });
  let frames = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => { frames += chunk; });
  await append();
  await mission.watcher.tick();
  await new Promise((resolve) => setTimeout(resolve, 50));
  stream.destroy();
  assert.match(frames, /event: /);
  bodies.push(frames);
  return { bodies, sessions };
}

function assertNoCanaries(bodies, home) {
  for (const body of bodies) {
    const leak = body.match(/.{0,60}CANARY(?!OK).{0,20}/);
    assert.equal(leak, null, `leaked: ${leak?.[0]}`);
    assert.ok(!body.includes(home), 'the home path is always shortened to ~');
    assert.ok(!body.includes(home.replace(/[^A-Za-z0-9]/g, '-')), 'also in the way Claude Code writes it');
  }
}

describe('nothing private leaves the server', () => {
  it('redacts Claude briefs, tool results, notifications, answers and errors', async () => {
    const { world, claude } = await plantedWorld();
    const file = await world.claude(world.repo, 'main', claude);
    const { mission, port } = await serve({ watchedRepo: world.repo, homeDir: world.home });
    const { bodies } = await everythingServed(port, mission, () => fs.appendFile(file, jsonl([
      cc.use(30, 'Agent', { description: plant(world.home), subagent_type: 'x', prompt: plant(world.home) }, 'toolu_9'),
      cc.launched(31, 'toolu_9', 'agent9'),
      cc.handBack(32, 'agent9', `STATUS: blocked\nQUESTIONS:\n- ${plant(world.home)}`),
    ])));
    assertNoCanaries(bodies, world.home);

    const snapshot = JSON.parse(bodies[2]);
    assert.equal(snapshot.tasks.length, 5, 'the planted records were really read');
    assert.deepEqual(snapshot.tasks.map((t) => t.status), ['done', 'blocked', 'done', 'working', 'blocked']);
    assert.ok(snapshot.tasks[0].reportBack.howToVerify.includes('[REDACTED]'));
    assert.ok(snapshot.tasks[0].deliverables.includes('~/src/a.ts'));
  });

  it('redacts Antigravity prompts, reports, answers and errors', async () => {
    const { world, antigravity } = await plantedWorld();
    const file = await world.antigravity('aaaaaaaa-0000', antigravity);
    const { mission, port } = await serve({ watchedRepo: world.repo, homeDir: world.home });
    const { bodies } = await everythingServed(port, mission, () => fs.appendFile(file, jsonl([
      ag.plan(30, ['invoke_subagent', { TypeName: 'c', Role: plant(world.home), Prompt: plant(world.home) }]),
    ])));
    assertNoCanaries(bodies, world.home);
    assert.deepEqual(JSON.parse(bodies[2]).tasks.map((t) => t.status), ['done', 'blocked']);
  });

  it('redacts the project path, project name and branch of every session', async () => {
    const { world } = await plantedWorld();
    await world.claude(path.join(world.home, 'work', 'sk-CANARY900abcdefghijkl'), 'a', [cc.user(0, 'A')], { branch: 'fix/token=CANARY901pass' });
    await world.claude(world.home, 'b', [cc.user(1, 'B')], { branch: `wip${world.home}/x` });
    const { mission, port } = await serve({ watchedRepo: world.repo, homeDir: world.home });
    const { bodies, sessions } = await everythingServed(port, mission, async () => {});
    assertNoCanaries(bodies, world.home);
    assert.equal(sessions.length, 2);
    assert.ok(sessions.every((s) => s.repoName && s.repoPathRedacted.startsWith('~') && s.branch));
  });

  it('never serves the content of an agent\'s own log', async () => {
    const world = await makeWorld();
    cleanups.push(world.cleanup);
    const file = await world.claude(world.repo, 'main', [cc.user(0, 'Go'), cc.use(1, 'Agent', { description: 'A', subagent_type: 'a', prompt: 'x' }, 'toolu_1'), cc.launched(2, 'toolu_1', 'agent1')]);
    const dir = path.join(file.replace('.jsonl', ''), 'subagents');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'agent-agent1.jsonl'), jsonl([cc.user(3, 'CANARY plain text')]));
    const { mission, port } = await serve({ watchedRepo: world.repo, homeDir: world.home });
    assertNoCanaries((await everythingServed(port, mission, async () => {})).bodies, world.home);
  });
});

describe('redaction patterns', () => {
  const secret = (text) => redactText(text, undefined, { homeDir: HOME });

  it('covers more kinds of secrets', () => {
    for (const text of [
      '-----BEGIN PRIVATE KEY-----\nCANARY\n-----END PRIVATE KEY-----',
      '-----BEGIN OPENSSH PRIVATE KEY-----\nCANARY cut off',
      'AWS_SECRET_ACCESS_KEY=CANARYabcdefgh',
      '{"password": "CANARYabcdefgh"}',
      'passwd: CANARYabcdefgh',
      'postgres://admin:CANARYpw@db.local/app',
      `github_pat_CANARY${'a'.repeat(20)}`,
      `sk_live_CANARY${'a'.repeat(16)}`,
      `glpat-CANARY${'a'.repeat(16)}`,
      'eyJCANARYabcdefgh.eyJCANARYabcdefgh.CANARY',
    ]) assert.ok(!secret(text).includes('CANARY'), secret(text));
  });

  it('leaves ordinary text alone', () => {
    for (const text of ['Count tokens: 12 per row', 'Rename the password field', 'https://example.com/a:b', 'sk-short', 'Secret plans']) {
      assert.equal(secret(text), text);
    }
  });

  it('shortens the home folder in every spelling, but not other people\'s', () => {
    assert.equal(shortenHomePath(`file://${HOME}/a`, HOME), 'file://~/a');
    assert.equal(shortenHomePath(`${HOME}: and (${HOME})`, HOME), '~: and (~)');
    assert.equal(shortenHomePath('-Users-testuser-Developer-app', HOME), '~-Developer-app');
    assert.equal(shortenHomePath('%2FUsers%2Ftestuser%2Fa', HOME), '~%2Fa');
    assert.equal(shortenHomePath(`${HOME}2/a ${HOME}-old/a ${HOME}.bak/a`, HOME), `${HOME}2/a ${HOME}-old/a ${HOME}.bak/a`);
  });
});

describe('every failure answers with an ApiError', () => {
  const failing = (method) => ({
    ready: Promise.resolve(),
    close: async () => {},
    subscribe: () => () => {},
    hasSession: () => true,
    resolveDefaultSessionId: () => 's1',
    getHealth: () => ({}),
    getSessions: () => ({}),
    getSnapshot: () => null,
    getEventsSince: () => ({ needsSnapshot: true, events: [] }),
    [method]: () => { throw new Error(`boom ${HOME}/CANARY`); },
  });

  it('gives a 500 with a body, and no details, when the watcher throws', async () => {
    for (const [method, route] of [
      ['getHealth', '/api/health'],
      ['getSessions', '/api/sessions'],
      ['getSnapshot', '/api/snapshot'],
      ['getSnapshot', '/api/events'],
      ['getEventsSince', '/api/events?sinceSeq=3'],
    ]) {
      const { port } = await serve({ watcher: failing(method) });
      const { status, body } = await get(port, route);
      assert.equal(status, 500, route);
      assertApiError(body, 'INTERNAL_ERROR', true);
      assert.ok(!body.includes('CANARY'));
    }
  });

  it('gives a 404 with a body when a stream has nothing to show', async () => {
    const { port } = await serve({ watcher: failing('unused') });
    const { status, body } = await get(port, '/api/events');
    assert.equal(status, 404);
    assertApiError(body, 'NOT_FOUND', false);
  });

  it('answers requests that are not valid HTTP, or have no Host header', async () => {
    const { port } = await serve({ watcher: failing('unused') });
    const split = (raw) => ({ head: raw.split('\r\n\r\n')[0], body: raw.split('\r\n\r\n')[1] });

    const malformed = split(await sendRaw(port, 'NOT HTTP\r\n\r\n'));
    assert.match(malformed.head, /^HTTP\/1\.1 400/);
    assertApiError(malformed.body, 'BAD_REQUEST', false);

    const noHost = split(await sendRaw(port, 'GET /api/health HTTP/1.1\r\nConnection: close\r\n\r\n'));
    assert.match(noHost.head, /^HTTP\/1\.1 403/);
    assertApiError(noHost.body, 'FORBIDDEN_HOST', false);
  });
});
