import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createMissionServer } from '../server.mjs';

const VALID_PHASES = new Set(['orient', 'clarify', 'plan', 'delegate', 'questions', 'verify', 'close-out']);
const VALID_TIERS = new Set(['project', 'user', 'bundled', 'other']);
const VALID_COLORS = new Set(['purple', 'cyan', 'green', 'orange', 'yellow', 'blue', 'red', 'pink', 'slate']);
const VALID_STATUSES = new Set(['queued', 'briefing', 'working', 'blocked', 'verifying', 'returning', 'done', 'partial']);
const VALID_EVENT_KINDS = new Set([
  'snapshot',
  'phase_changed',
  'task_updated',
  'agent_dispatched',
  'question_raised',
  'question_answered',
  'send_back',
  'report_received',
  'session_updated',
  'warning',
]);

function assertSnapshotContract(snap) {
  assert.equal(snap.schemaVersion, '1.0');
  assert.ok(snap.mode === 'demo' || snap.mode === 'live');
  assert.equal(typeof snap.revision, 'number');
  assert.equal(typeof snap.generatedAt, 'string');
  assert.ok(snap.session && typeof snap.session === 'object');
  assert.match(snap.session.id, /^[a-zA-Z0-9_-]{1,80}$/);
  assert.ok(VALID_PHASES.has(snap.session.phase));
  assert.ok(snap.session.git && typeof snap.session.git.available === 'boolean');
  assert.ok(Array.isArray(snap.agents) && snap.agents.length >= 1);
  assert.equal(snap.agents[0].name, 'chief-of-staff');
  assert.equal(snap.agents[0].sectorIndex, 0);
  assert.equal(snap.agents[0].isHub, true);

  const agentNames = new Set();
  for (const agent of snap.agents) {
    agentNames.add(agent.name);
    assert.ok(VALID_TIERS.has(agent.tier));
    assert.ok(VALID_COLORS.has(agent.color));
  }

  for (const task of snap.tasks) {
    assert.ok(agentNames.has(task.agentName), `Task agentName ${task.agentName} must exist in snapshot.agents`);
    assert.ok(VALID_STATUSES.has(task.status));
    assert.ok(VALID_PHASES.has(task.phase));
    assert.ok(Number.isInteger(task.progress) && task.progress >= 0 && task.progress <= 100);
  }

  assert.ok(Array.isArray(snap.recentEvents) && snap.recentEvents.length <= 100);
  for (const evt of snap.recentEvents) {
    assert.ok(VALID_EVENT_KINDS.has(evt.kind));
    assert.ok(VALID_PHASES.has(evt.phase));
    assert.ok(evt.summary.length <= 180);
  }

  const expectedWorking = snap.tasks.filter((t) => ['briefing', 'working', 'returning'].includes(t.status)).length;
  const expectedDone = snap.tasks.filter((t) => ['done', 'partial'].includes(t.status)).length;
  const expectedBlocked = snap.tasks.filter((t) => t.status === 'blocked').length;
  const expectedVerifying = snap.tasks.filter((t) => t.status === 'verifying').length;
  const expectedQueued = snap.tasks.filter((t) => t.status === 'queued').length;
  assert.equal(snap.counts.working, expectedWorking);
  assert.equal(snap.counts.done, expectedDone);
  assert.equal(snap.counts.blocked, expectedBlocked);
  assert.equal(snap.counts.verifying, expectedVerifying);
  assert.equal(snap.counts.queued, expectedQueued);
}

function rawRequest({ port, method = 'GET', reqPath = '/api/health', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function openSse({ port, reqPath, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method: 'GET',
        path: reqPath,
        headers,
      },
      (res) => {
        let buffer = '';
        const listeners = [];
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          for (const fn of listeners.slice()) fn(buffer);
        });
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          waitFor(predicate, timeoutMs = 4000) {
            if (predicate(buffer)) return Promise.resolve(buffer);
            return new Promise((resWait, rejWait) => {
              const timer = setTimeout(() => {
                rejWait(new Error(`Timed out waiting for SSE chunk. Got:\n${buffer}`));
              }, timeoutMs);
              const onData = (next) => {
                if (predicate(next)) {
                  clearTimeout(timer);
                  const idx = listeners.indexOf(onData);
                  if (idx !== -1) listeners.splice(idx, 1);
                  resWait(next);
                }
              };
              listeners.push(onData);
            });
          },
          close() {
            req.destroy();
          },
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

const cleanups = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    await fn().catch(() => {});
  }
});

describe('HTTP & SSE contract tests', () => {
  async function setupFixtureServer(extraOptions = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cos-contract-'));
    const repo = path.join(root, 'repo');
    const home = path.join(root, 'home');
    const agDir = path.join(home, '.gemini', 'antigravity', 'brain', 'fca6165a-1111-2222-3333-444444444444', '.system_generated', 'logs');
    await fs.mkdir(path.join(repo, 'agents'), { recursive: true });
    await fs.mkdir(agDir, { recursive: true });

    await fs.writeFile(
      path.join(repo, 'agents', 'chief-of-staff.md'),
      '---\nname: chief-of-staff\ndescription: Hub coordinator\ndisallowedTools: Write, Edit, NotebookEdit\ncolor: purple\n---\n',
    );
    await fs.writeFile(
      path.join(repo, 'agents', 'frontend-developer.md'),
      '---\nname: frontend-developer\ndescription: Builds UI\ndisallowedTools: NotebookEdit\ncolor: blue\n---\n',
    );

    const transcriptPath = path.join(agDir, 'transcript.jsonl');
    await fs.writeFile(
      transcriptPath,
      [
        JSON.stringify({
          type: 'USER_INPUT',
          created_at: '2026-12-31T03:00:00Z',
          content: '/chief-of-staff Build Mission Control dashboard',
        }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-31T03:00:05Z',
          tool_calls: [
            {
              name: 'invoke_subagent',
              args: {
                Name: 'frontend-developer',
                agentId: 'fe-01',
                Prompt: 'GOAL: Build HUD.\nCREATE:\n- `dashboard/src/hud/Sidebar.tsx`\nDONE WHEN:\n- Renders counts',
              },
            },
          ],
        }),
      ].join('\n') + '\n',
    );

    const mission = createMissionServer({
      port: 0,
      watchedRepo: repo,
      homeDir: home,
      pollIntervalMs: 5000,
      keepaliveMs: extraOptions.keepaliveMs ?? 200,
      ...extraOptions,
    });
    const addr = await mission.listen();
    await mission.watcher.ready;

    cleanups.push(async () => {
      await mission.close();
      await fs.rm(root, { recursive: true, force: true });
    });

    return { mission, port: addr.port, transcriptPath };
  }

  it('enforces Host check (403), GET only (405), no CORS wildcard, and error codes (400/404)', async () => {
    const { port } = await setupFixtureServer();

    // 403 FORBIDDEN_HOST
    const badHost = await rawRequest({ port, reqPath: '/api/health', headers: { Host: 'evil.example.com:4174' } });
    assert.equal(badHost.statusCode, 403);
    assert.equal(JSON.parse(badHost.body).error.code, 'FORBIDDEN_HOST');
    assert.equal(badHost.headers['access-control-allow-origin'], undefined);

    // Loopback localhost and [::1] allowed
    const localhostOk = await rawRequest({ port, reqPath: '/api/health', headers: { Host: `localhost:${port}` } });
    assert.equal(localhostOk.statusCode, 200);
    const ipv6Ok = await rawRequest({ port, reqPath: '/api/health', headers: { Host: `[::1]:${port}` } });
    assert.equal(ipv6Ok.statusCode, 200);

    // 405 METHOD_NOT_ALLOWED
    const postRes = await rawRequest({ port, method: 'POST', reqPath: '/api/health' });
    assert.equal(postRes.statusCode, 405);
    assert.equal(postRes.headers.allow, 'GET');
    assert.equal(JSON.parse(postRes.body).error.code, 'METHOD_NOT_ALLOWED');

    // 400 INVALID_SESSION_ID (path traversal attempt)
    const badId = await rawRequest({ port, reqPath: '/api/snapshot?sessionId=../etc/passwd' });
    assert.equal(badId.statusCode, 400);
    assert.equal(JSON.parse(badId.body).error.code, 'INVALID_SESSION_ID');

    // 404 NOT_FOUND unknown session
    const missingSession = await rawRequest({ port, reqPath: '/api/snapshot?sessionId=ag-doesnotexist' });
    assert.equal(missingSession.statusCode, 404);
    assert.equal(JSON.parse(missingSession.body).error.code, 'NOT_FOUND');

    // 404 NOT_FOUND unknown route
    const unknownRoute = await rawRequest({ port, reqPath: '/api/nope' });
    assert.equal(unknownRoute.statusCode, 404);
    assert.equal(JSON.parse(unknownRoute.body).error.code, 'NOT_FOUND');
  });

  it('serves valid /api/health, /api/sessions, and /api/snapshot contracts', async () => {
    const { port } = await setupFixtureServer();

    const healthRes = await rawRequest({ port, reqPath: '/api/health' });
    assert.equal(healthRes.statusCode, 200);
    const health = JSON.parse(healthRes.body);
    assert.equal(health.ok, true);
    assert.equal(health.schemaVersion, '1.0');
    assert.equal(health.sources.manifests, 'ok');
    assert.equal(health.sources.antigravity, 'ok');
    assert.equal(health.sources.claude, 'missing');
    assert.equal(health.sessionCount, 1);

    const sessionsRes = await rawRequest({ port, reqPath: '/api/sessions' });
    assert.equal(sessionsRes.statusCode, 200);
    const sessions = JSON.parse(sessionsRes.body);
    assert.equal(sessions.defaultSessionId, 'ag-fca6165a');
    assert.equal(sessions.sessions.length, 1);
    assert.equal(sessions.sessions[0].taskCount, 1);

    const snapRes = await rawRequest({ port, reqPath: '/api/snapshot?sessionId=ag-fca6165a' });
    assert.equal(snapRes.statusCode, 200);
    const snap = JSON.parse(snapRes.body);
    assertSnapshotContract(snap);
    assert.equal(snap.tasks.length, 1);
    assert.equal(snap.counts.working, 1);
  });

  it('returns empty sessions and idle roster snapshot when no logs exist', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cos-idle-'));
    const repo = path.join(root, 'repo');
    const home = path.join(root, 'home');
    await fs.mkdir(path.join(repo, 'agents'), { recursive: true });
    await fs.mkdir(home, { recursive: true });
    await fs.writeFile(
      path.join(repo, 'agents', 'chief-of-staff.md'),
      '---\nname: chief-of-staff\ndescription: Hub\ncolor: purple\n---\n',
    );
    const mission = createMissionServer({ port: 0, watchedRepo: repo, homeDir: home, pollIntervalMs: 5000 });
    const addr = await mission.listen();
    cleanups.push(async () => {
      await mission.close();
      await fs.rm(root, { recursive: true, force: true });
    });

    const sessionsRes = await rawRequest({ port: addr.port, reqPath: '/api/sessions' });
    assert.equal(sessionsRes.statusCode, 200);
    assert.deepEqual(JSON.parse(sessionsRes.body), { sessions: [], defaultSessionId: null });

    const snapRes = await rawRequest({ port: addr.port, reqPath: '/api/snapshot' });
    assert.equal(snapRes.statusCode, 200);
    const snap = JSON.parse(snapRes.body);
    assertSnapshotContract(snap);
    assert.equal(snap.tasks.length, 0);
    assert.equal(snap.session.phase, 'orient');
  });

  it('streams SSE initial snapshot, keepalive, incremental delta, and sinceSeq resume', async () => {
    const { mission, port, transcriptPath } = await setupFixtureServer({ keepaliveMs: 120 });

    const sse1 = await openSse({ port, reqPath: '/api/events?sessionId=ag-fca6165a' });
    cleanups.push(async () => sse1.close());

    assert.equal(sse1.statusCode, 200);
    assert.match(sse1.headers['content-type'], /text\/event-stream/);
    const initialBuf = await sse1.waitFor((buf) => buf.includes('event: snapshot') && buf.includes(': keepalive '));
    assert.ok(initialBuf.includes('event: snapshot'));
    assert.ok(initialBuf.includes(': keepalive '));

    // Append a REPORT BACK line and trigger tick
    await fs.appendFile(
      transcriptPath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-31T03:00:20Z',
        tool_calls: [
          {
            name: 'send_message',
            args: {
              Recipient: 'parent',
              Message: 'REPORT BACK\nSTATUS: done\nCREATED / CHANGED:\n- Sidebar.tsx\nHOW TO VERIFY: npm test',
            },
          },
        ],
      }) + '\n',
    );
    await mission.watcher.tick();

    const deltaBuf = await sse1.waitFor((buf) => buf.includes('event: delta') && buf.includes('report_received'));
    assert.ok(deltaBuf.includes('report_received'));

    // Resume from seq 1 using sinceSeq -> should replay delta events without snapshot reset
    const sse2 = await openSse({ port, reqPath: '/api/events?sessionId=ag-fca6165a&sinceSeq=1' });
    cleanups.push(async () => sse2.close());
    const resumeBuf = await sse2.waitFor((buf) => buf.includes('event: delta') && buf.includes('report_received'));
    assert.ok(resumeBuf.includes('event: delta'));
    assert.ok(!resumeBuf.includes('event: snapshot'));
  });
});
