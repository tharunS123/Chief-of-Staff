import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LIMITS,
  redactArray,
  redactPath,
  redactSnapshot,
  redactText,
  shortenHomePath,
  truncateText,
} from '../redact.mjs';

describe('redact.mjs', () => {
  it('shortens home directory prefixes to ~ without mangling sibling paths', () => {
    const home = '/Users/alice';
    assert.equal(shortenHomePath('/Users/alice/Developer/Chief-of-Staff', home), '~/Developer/Chief-of-Staff');
    assert.equal(shortenHomePath('/Users/alice', home), '~');
    assert.equal(shortenHomePath('Reading /Users/alice/.env now', home), 'Reading ~/.env now');
    assert.equal(shortenHomePath('Spec: `/Users/alice/Developer/repo/spec.md`', home), 'Spec: `~/Developer/repo/spec.md`');
    assert.equal(shortenHomePath('/Users/alice2/project', home), '/Users/alice2/project');
  });

  it('redacts known API key prefixes', () => {
    const input = [
      'openai=sk-1234567890abcdef1234',
      'gh=ghp_1234567890abcdefghij1234',
      'slack=xoxb-1234567890-abcdef1234',
      'google=AIzaSyA1234567890123456789012345678901',
    ].join(' ');
    const out = redactText(input);
    assert.ok(!out.includes('sk-1234567890'));
    assert.ok(!out.includes('ghp_1234567890'));
    assert.ok(!out.includes('xoxb-1234567890'));
    assert.ok(!out.includes('AIzaSyA1234567890'));
    assert.ok(out.includes('[REDACTED]'));
  });

  it('redacts Bearer tokens, key=value secrets, private keys, and URL query secrets', () => {
    const bearerOut = redactText('Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def');
    assert.ok(!bearerOut.includes('eyJhbGciOi'));
    assert.ok(bearerOut.includes('[REDACTED]'));

    const kvOut = redactText('api_key="supersecretvalue123" password=myverysecretpass token: abcdefgh12345');
    assert.ok(!kvOut.includes('supersecretvalue123'));
    assert.ok(!kvOut.includes('myverysecretpass'));
    assert.ok(!kvOut.includes('abcdefgh12345'));

    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtestsecret\n-----END RSA PRIVATE KEY-----';
    const pemOut = redactText(`key=${pem}`);
    assert.ok(!pemOut.includes('MIIEowIBAAKCAQEA'));
    assert.ok(pemOut.includes('[REDACTED]'));

    const urlOut = redactText('https://example.com/hook?foo=bar&token=mysecret&sig=deadbeef&ok=1');
    assert.ok(urlOut.includes('foo=bar'));
    assert.ok(urlOut.includes('token=[REDACTED]'));
    assert.ok(urlOut.includes('sig=[REDACTED]'));
    assert.ok(!urlOut.includes('mysecret'));
    assert.ok(!urlOut.includes('deadbeef'));
    assert.ok(urlOut.includes('ok=1'));
  });

  it('enforces truncation caps', () => {
    const long = 'a'.repeat(500);
    assert.equal(truncateText(long, LIMITS.summary).length, LIMITS.summary);
    assert.equal(redactText(long, LIMITS.prompt).length, LIMITS.prompt);
    assert.equal(redactText(long, LIMITS.briefGoal).length, LIMITS.briefGoal);
    assert.equal(redactText(long, LIMITS.blockedQuestion).length, LIMITS.blockedQuestion);
    assert.equal(redactText(long, LIMITS.howToVerify).length, LIMITS.howToVerify);
    assert.ok(truncateText(long, 20).endsWith('…'));
  });

  it('redacts paths and arrays safely', () => {
    const home = '/Users/bob';
    assert.equal(redactPath('/Users/bob/repo/file.md', 240, { homeDir: home }), '~/repo/file.md');
    const arr = redactArray(['/Users/bob/a', 'x'.repeat(300), 'token=secretvalue1234'], LIMITS.arrayEntry, { homeDir: home });
    assert.equal(arr[0], '~/a');
    assert.equal(arr[1].length, LIMITS.arrayEntry);
    assert.ok(!arr[2].includes('secretvalue1234'));
  });

  it('redacts full snapshot strings recursively with per-field caps', () => {
    const home = '/Users/charlie';
    const raw = {
      schemaVersion: '1.0',
      mode: 'live',
      revision: 3,
      generatedAt: '2026-12-31T00:00:00.000Z',
      session: {
        id: 'ag-12345678',
        label: 'Test',
        source: 'antigravity',
        repoName: 'Chief-of-Staff',
        repoPathRedacted: '/Users/charlie/Developer/Chief-of-Staff',
        prompt: `Bearer secretTokenValue999 ${'p'.repeat(500)}`,
        jobSize: 'small',
        phase: 'delegate',
        startedAt: '2026-12-31T00:00:00.000Z',
        updatedAt: '2026-12-31T00:00:00.000Z',
        clarifyingQuestions: ['/Users/charlie/q1'],
        clarifyingAnswers: [],
        activeAgentCount: 1,
        totalAgentRuns: 1,
        git: {
          branch: 'main',
          statusShort: ['M /Users/charlie/secret?api_key=abc12345'],
          recentCommits: ['abc1234 feat: test'],
          available: true,
        },
      },
      agents: [],
      tasks: [],
      recentEvents: [
        {
          seq: 1,
          sessionId: 'ag-12345678',
          timestamp: '2026-12-31T00:00:00.000Z',
          kind: 'warning',
          phase: 'orient',
          summary: `sk-1234567890abcdefghijklmn ${'s'.repeat(250)}`,
        },
      ],
      warnings: [],
      counts: { working: 0, blocked: 0, verifying: 0, done: 0, queued: 0 },
    };

    const out = redactSnapshot(raw, { homeDir: home });
    assert.equal(out.session.repoPathRedacted, '~/Developer/Chief-of-Staff');
    assert.ok(!out.session.prompt.includes('secretTokenValue999'));
    assert.equal(out.session.prompt.length, LIMITS.prompt);
    assert.equal(out.session.clarifyingQuestions[0], '~/q1');
    assert.ok(!out.session.git.statusShort[0].includes('abc12345'));
    assert.ok(!out.recentEvents[0].summary.includes('sk-1234567890'));
    assert.equal(out.recentEvents[0].summary.length, LIMITS.summary);
  });
});
