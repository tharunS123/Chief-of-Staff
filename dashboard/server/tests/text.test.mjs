import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanPromptText, cleanTitle, extractPaths, isRealQuestion, parseBrief, parseReport } from '../parsers/text.mjs';
import { at, HOME } from './fixtures.mjs';

describe('titles, labels and prompts', () => {
  const cases = [
    ['slash command', '<command-message>chief-of-staff</command-message> <command-name>/chief-of-staff</command-name> <command-args>Fix the login page</command-args>', 'Fix the login page'],
    ['slash command cut short by the log', '<command-name>/x</command-name><command-args>Fix the lo', 'Fix the lo'],
    ['slash command without arguments', '<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args></command-args>', ''],
    ['system reminder before the text', '<system-reminder>\nPrivate notes\n</system-reminder>\nAdd a chart', 'Add a chart'],
    ['only a system reminder', '<system-reminder>Private notes</system-reminder>', ''],
    ['system reminder that never closes', 'Add a chart\n<system-reminder>\nPrivate notes', 'Add a chart'],
    ['other tags keep their text', '<pasted_content id="1">Some log</pasted_content> explain this', 'Some log explain this'],
    ['leading quote, command and GOAL', '"/chief-of-staff GOAL: Ship it"', 'Ship it'],
    ['quoted GOAL', '"GOAL: Ship it', 'Ship it'],
    ['bold GOAL', '**GOAL:** Ship it', 'Ship it'],
    ['white space', '  Ship \n\n it\t now ', 'Ship it now'],
    ['a similar command name is kept', '/chief-of-staff-lite go', '/chief-of-staff-lite go'],
    ['comparison signs are not tags', 'Fix a < b and c > d', 'Fix a < b and c > d'],
  ];
  for (const [name, raw, expected] of cases) {
    it(name, () => assert.equal(cleanPromptText(raw), expected));
  }

  it('cleans before cutting, so a long wrapper cannot survive in half', () => {
    const raw = `<system-reminder>${'x'.repeat(5000)}</system-reminder>Real request`;
    assert.equal(cleanTitle(raw, 52, HOME), 'Real request');
  });

  it('redacts before cutting, so half a secret cannot survive either', () => {
    const out = cleanTitle(`${'a'.repeat(40)} sk-canary1234567890abcdef`, 52, HOME);
    assert.ok(!out.includes('sk-canary'), out);
  });
});

describe('questions', () => {
  it('does not take "none" for a question', () => {
    for (const raw of ['', '  ', 'None', 'none.', 'NONE!', 'N/A', 'n/a.', 'NA', '- None.', '* n/a', '1. None', '**None.**', '(none)', '"None."', 'No questions.', 'None, all settled.', '-', '…', undefined, null]) {
      assert.equal(isRealQuestion(raw), false, JSON.stringify(raw));
    }
    for (const raw of ['Which port?', '- Should it be None or null?', 'Nonetheless, which one?', 'N/A or empty: which one?', 'None of the tests cover this. Is that fine?']) {
      assert.equal(isRealQuestion(raw), true, raw);
    }
  });
});

describe('deliverables', () => {
  it('keeps paths and drops the sentences around them', () => {
    assert.deepEqual(
      extractPaths([
        'server/**, src/types/mission.ts, vite.config.ts, and sections 3 and 4 of the spec so they match.',
        'In vite.config.ts, make the /api proxy target honour PORT (default 4174), so and/or works.',
        '`src/scene` (the 3D scene) and `docs/ux/`',
        '[the spec](docs/spec.md) describes GET `/api/health`, Node.js and e.g. version 1.0.',
        'A short summary of what you found, written for the owner.',
        'src/parser.ts:42 and every ".md" file',
      ]),
      ['server/**', 'src/types/mission.ts', 'vite.config.ts', 'src/scene', 'docs/ux/', 'docs/spec.md', 'src/parser.ts'],
    );
  });

  it('gives an empty list when the brief names no path', () => {
    assert.deepEqual(parseBrief('GOAL: Research\nCREATE:\n- A ranked list of options with reasons', HOME).deliverables, []);
  });
});

describe('briefs and reports', () => {
  it('reads headings with notes, slashes and no colon, and ends a section at an unknown heading', () => {
    const { brief } = parseBrief(
      'GOAL: Build it.\n\nCONTEXT\n- One\n\nCREATE / CHANGE (you own only these)\n- `src/a.ts`\n\nDONE WHEN\n- Tests pass\n  on every machine\n- Lint passes\n\nSTYLE NOTES\n- Not a check\n\nCONSTRAINTS / OUT OF SCOPE\n- No new packages\n\nREPORT BACK:\n  STATUS: done | partial | blocked',
      HOME,
    );
    assert.equal(brief.goal, 'Build it.');
    assert.deepEqual(brief.create, ['`src/a.ts`']);
    assert.deepEqual(brief.doneWhen.map((c) => c.label), ['Tests pass on every machine', 'Lint passes']);
    assert.deepEqual(brief.constraints, ['No new packages']);
  });

  it('takes the status from the first status word', () => {
    const status = (text) => parseReport(text, at(0), HOME)?.report.status;
    assert.equal(status('STATUS: done. Nothing is blocked.'), 'done');
    assert.equal(status('**STATUS:** Done — see below'), 'done');
    assert.equal(status('REPORT BACK:\n- STATUS: partial\n- QUESTIONS: none'), 'partial');
    assert.equal(status('STATUS: done | CREATED / CHANGED: a.ts'), 'done');
    assert.equal(status('STATUS: not done yet'), 'partial');
    assert.equal(status('STATUS: blocked'), 'blocked');
    assert.equal(status('QUESTIONS:\n- Which port?'), 'blocked');
    assert.equal(status('QUESTIONS:\n- None.'), 'done');
    assert.equal(status('Everything went well.'), undefined);
  });

  it('removes a private key before splitting the report into lines', () => {
    const { report } = parseReport('STATUS: done\nASSUMPTIONS:\n-----BEGIN PRIVATE KEY-----\nCANARYKEYLINE1\nCANARYKEYLINE2\n-----END PRIVATE KEY-----\n- Fine', at(0), HOME);
    assert.ok(!JSON.stringify(report).includes('CANARYKEYLINE'));
  });
});
