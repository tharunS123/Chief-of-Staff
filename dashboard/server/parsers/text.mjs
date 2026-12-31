import { LIMITS, redactText } from '../redact.mjs';

/** Longest text any parser looks at. Longer log fields are cut here first. */
export const MAX_TEXT_CHARS = 200_000;
const MAX_LIST_ITEMS = 30;
const MAX_DELIVERABLES = 20;

// ---------------------------------------------------------------------------
// Titles, labels and prompts
// ---------------------------------------------------------------------------

/** Blocks the harness injects around or next to what the user typed. Dropped with their content. */
const INJECTED_BLOCKS = [
  'system-reminder',
  'command-message',
  'command-name',
  'command-contents',
  'local-command-caveat',
  'local-command-stdout',
  'local-command-stderr',
  'bash-stdout',
  'bash-stderr',
  'task-notification',
  'agent-message',
  'teammate-message',
  'tools-used-before-summary',
  'user-prompt-submit-hook',
  'ide_opened_file',
  'ide_selection',
  'ADDITIONAL_METADATA',
  'USER_SETTINGS_CHANGE',
  'SYSTEM_MESSAGE',
  'EPHEMERAL_MESSAGE',
  'SKILL',
].join('|');
const CLOSED_BLOCK_RE = new RegExp(`<(${INJECTED_BLOCKS})(?:\\s[^<>]*)?>[\\s\\S]*?</\\1\\s*>`, 'gi');
// The log may cut a block before its closing tag. Only trust that at the start of a line.
const OPEN_BLOCK_RE = new RegExp(`(^|\\n)[ \\t]*<(?:${INJECTED_BLOCKS})(?:\\s[^<>]*)?>[\\s\\S]*$`, 'i');
const TAG_RE = /<\/?[a-zA-Z][\w:-]*(?:\s[^<>]*)?\/?>/g;
const LEADING_NOISE = [
  /^[\s"'`“”‘’]+/,
  /^\/chief-of-staff(?![\w-])[\s:]*/i,
  /^(?:\*\*|__)?GOAL(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*/i,
];

/**
 * Turns a raw log message into the words the user actually typed.
 * Always runs on the whole text: cutting first would halve the wrappers.
 */
export function cleanPromptText(raw) {
  let text = String(raw ?? '').slice(0, MAX_TEXT_CHARS);
  const args = text.match(/<command-args>([\s\S]*?)(?:<\/command-args>|$)/i);
  if (args) text = args[1];
  text = text.replace(CLOSED_BLOCK_RE, ' ').replace(OPEN_BLOCK_RE, ' ').replace(TAG_RE, ' ');

  let wasQuoted = false;
  let previous;
  do {
    previous = text;
    wasQuoted ||= /^\s*["“]/.test(text);
    for (const noise of LEADING_NOISE) text = text.replace(noise, '');
  } while (text !== previous);

  text = text.replace(/\s+/g, ' ').trim();
  // The opening quote is gone, so drop the closing one that matched it.
  const quotes = text.match(/["“”]/g) || [];
  return wasQuoted && quotes.length === 1 && /["”]$/.test(text) ? text.slice(0, -1).trimEnd() : text;
}

/** Cleans, then redacts, then cuts. Any other order leaks half a wrapper or half a secret. */
export function cleanTitle(raw, maxLen, homeDir) {
  return redactText(cleanPromptText(raw), maxLen, { homeDir });
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

/** "", "None", "- none.", "**N/A**" and "None, all settled." are not questions. */
export function isRealQuestion(raw) {
  const text = String(raw ?? '')
    .replace(/^[\s>*_`"'“”([{•–—-]+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/[*_`"'“”)\]}]+/g, '')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return false;
  if (/^(?:none|n\/?a|nil|nothing|no(?: open| further)? questions?)[\s.,;:!-]*$/i.test(text)) return false;
  return !(/^(?:none|n\/a)\s*[.,;:!–—-]/i.test(text) && !text.includes('?'));
}

// ---------------------------------------------------------------------------
// Labelled sections (briefs and reports)
// ---------------------------------------------------------------------------

const SECTION_KEYS = [
  [/^GOAL$/, 'GOAL'],
  [/^CONTEXT$/, 'CONTEXT'],
  [/^(?:CREATED?(?:\s*\/\s*CHANGED?)?|CHANGED)$/, 'CREATE'], // briefs and reports use both forms
  [/^DONE[\s-]*WHEN$/, 'DONE WHEN'],
  [/^(?:CONSTRAINTS|OUT OF SCOPE)$/, 'CONSTRAINTS'],
  [/^IF BLOCKED$/, 'IF BLOCKED'],
  [/^REPORT BACK$/, 'REPORT BACK'],
  [/^STATUS$/, 'STATUS'],
  [/^HOW TO VERIFY$/, 'HOW TO VERIFY'],
  [/^ASSUMPTIONS?$/, 'ASSUMPTIONS'],
  [/^QUESTIONS?$/, 'QUESTIONS'],
  [/^PROPOSED DELETIONS?$/, 'PROPOSED DELETIONS'],
];
const KEY_SOURCE = 'GOAL|CONTEXT|CREATED?(?:\\s*\\/\\s*CHANGED?)?|CHANGED|DONE[\\s-]*WHEN|CONSTRAINTS|OUT OF SCOPE|IF BLOCKED|REPORT BACK|STATUS|HOW TO VERIFY|ASSUMPTIONS?|QUESTIONS?|PROPOSED DELETIONS?';
const HEADING_RE = new RegExp(
  '^([-*•]\\s+)?(#{1,6}\\s+)?(\\*\\*|__)?' // bullet, markdown heading, bold
  + `(${KEY_SOURCE})(?![A-Za-z])`
  + '(?:\\s*\\/\\s*[A-Z][A-Z ]*|\\s+FOR\\s+[A-Z ]+)*' // "CONSTRAINTS / OUT OF SCOPE", "QUESTIONS FOR THE OWNER"
  + '\\s*(?:\\*\\*|__)?\\s*(\\([^)]*\\))?\\s*(?:\\*\\*|__)?\\s*(:)?(?:\\*\\*|__)?\\s*',
  'i',
);
// An unknown heading ("HEADLINE", "NOT VERIFIED (…)", "## Notes") ends the section above it.
const OTHER_HEADING_RE = /^(?:#{1,6}\s+\S.*|(?:\*\*|__)?[A-Z][A-Z0-9 ,'’&/-]{3,60}(?:\*\*|__)?\s*(?:\([^)]*\))?\s*(?:\*\*|__)?(?:\s*:.*)?)$/;
const INLINE_SPLIT_RE = new RegExp(`\\s+\\|\\s+(?=(?:${KEY_SOURCE})\\s*:)`, 'g');

function matchHeading(line) {
  const head = line.slice(0, 200);
  const match = head.match(HEADING_RE);
  if (!match) return null;
  const [whole, bullet, hashes, bold, rawKey, , colon] = match;
  const rest = line.slice(whole.length).trim();
  const upper = rawKey === rawKey.toUpperCase();
  const isHeading = colon ? upper || !bullet : rest === '' && (upper || Boolean(hashes || bold));
  if (!isHeading) return null;
  const normalized = rawKey.toUpperCase().replace(/\s+/g, ' ');
  const entry = SECTION_KEYS.find(([re]) => re.test(normalized));
  return entry ? { key: entry[1], rest } : null;
}

/** Splits a brief or report into its labelled sections. Unlabelled text is ignored. */
export function extractSections(raw) {
  const sections = {};
  let current = null;
  const lines = String(raw ?? '').slice(0, MAX_TEXT_CHARS).replace(INLINE_SPLIT_RE, '\n').split(/\r?\n/);
  for (const line of lines) {
    const stripped = line.trim();
    const heading = matchHeading(stripped);
    if (heading) {
      current = heading.key === 'REPORT BACK' ? null : heading.key;
      if (current) {
        sections[current] = sections[current] || [];
        if (heading.rest) sections[current].push(heading.rest);
      }
    } else if (stripped.length <= 200 && OTHER_HEADING_RE.test(stripped)) {
      current = null;
    } else if (current) {
      sections[current].push(line);
    }
  }
  return Object.fromEntries(Object.entries(sections).map(([key, value]) => [key, value.join('\n').trim()]));
}

/** Splits a section into list items, joining wrapped lines onto the item they belong to. */
export function splitListItems(sectionText) {
  if (!sectionText) return [];
  const items = [];
  let inBullet = false;
  for (const line of sectionText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      inBullet = false;
      continue;
    }
    const bullet = trimmed.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      items.push(bullet[1].trim());
      inBullet = true;
    } else if (inBullet && /^\s/.test(line)) {
      items[items.length - 1] += ` ${trimmed}`;
    } else {
      items.push(trimmed);
      inBullet = false;
    }
  }
  return items.filter(isRealQuestion).slice(0, MAX_LIST_ITEMS);
}

// ---------------------------------------------------------------------------
// Deliverables: paths only, never sentences
// ---------------------------------------------------------------------------

const FILE_EXT_RE = /\.(?:[cm]?[jt]sx?|json[5cl]?|mdx?|txt|rst|html?|s?css|less|svg|png|jpe?g|webp|gif|ico|ya?ml|toml|ini|cfg|conf|env|lock|py|rb|go|rs|swift|kts?|java|c|h|cc|cpp|hpp|m|mm|sh|zsh|bash|sql|graphql|proto|plist|xcodeproj|entitlements|csv|pdf|wav|mp3|glb|gltf|vue|svelte|astro|tf|gradle|xml)$/i;
const LIBRARY_NAME_RE = /^(?:node|next|three|vue|nuxt|express|d3|react|alpine|ember|backbone|chart|p5|moment|day)\.js$/i;
const BARE_FILE_RE = /^(?:Dockerfile|Makefile|LICENSE|CODEOWNERS|README|Gemfile|Podfile|Procfile|\.[a-z][\w.-]*(?:ignore|rc|env|config))$/;
const SEGMENT_RE = /^[\w@.*~+%=()[\]{},$!-]*$/;

function asPath(token, quoted) {
  let text = token
    .replace(/^[("'`[<]+/, '')
    .replace(/[)"'`\]>,;:!?]+$/, '')
    .replace(/:\d+(?:-\d+)?$/, '')
    .replace(/\.$/, '');
  if (text.endsWith('}') && !text.includes('{')) text = text.slice(0, -1);
  if (!text || text.length > 200 || /\s/.test(text) || text.includes('://') || !/[A-Za-z*]/.test(text)) return null;

  const base = text.replace(/\/+$/, '').split('/').pop();
  if (/^\.(?:[a-z0-9]{1,5})$/i.test(base) && !/^\.env$/.test(base)) return null; // "*.md" said as ".md"

  if (!text.includes('/')) {
    if (BARE_FILE_RE.test(text)) return text;
    return FILE_EXT_RE.test(text) && !LIBRARY_NAME_RE.test(text) ? text : null;
  }

  const segments = text.split('/');
  if (!segments.every((segment) => SEGMENT_RE.test(segment)) || text.startsWith('/api/')) return null;
  const named = segments.filter(Boolean);
  if (FILE_EXT_RE.test(text) || text.endsWith('/') || text.includes('*')) return text;
  if (/^(?:\.{1,2}|~)\//.test(text)) return text;
  if (text.startsWith('/')) return named.length >= 3 ? text : null;
  // "src/scene" is a path, "and/or" is not: without other evidence, only trust code formatting.
  return quoted && named.length >= 2 ? text : null;
}

export function extractPaths(lines) {
  const found = new Set();
  for (const line of lines) {
    const flat = String(line).replace(/\[[^\]]*\]\(([^)\s]+)\)/g, ' $1 ');
    flat.split(/(`[^`]*`)/).forEach((part) => {
      const quoted = part.length > 2 && part.startsWith('`') && part.endsWith('`');
      const body = quoted ? part.slice(1, -1).trim() : part;
      const isCode = quoted && !/\s/.test(body);
      for (const token of body.split(/\s+|[,;|](?![^{]*\})/)) {
        const candidate = asPath(token, isCode);
        if (candidate) found.add(candidate);
      }
    });
  }
  return Array.from(found).slice(0, MAX_DELIVERABLES);
}

// ---------------------------------------------------------------------------
// Briefs and reports
// ---------------------------------------------------------------------------

export function parseBrief(rawText, homeDir) {
  // Redact the whole text first: a private key is only recognisable before it is split into lines.
  const text = redactText(String(rawText ?? '').slice(0, MAX_TEXT_CHARS), undefined, { homeDir });
  const sections = extractSections(text);
  const list = (key) => splitListItems(sections[key]);
  const cap = (items) => items.map((item) => redactText(item, LIMITS.arrayEntry, { homeDir }));
  return {
    brief: {
      goal: cleanTitle(sections.GOAL || text, LIMITS.briefGoal, homeDir),
      context: cap(list('CONTEXT')),
      create: cap(list('CREATE')),
      doneWhen: cap(list('DONE WHEN')).map((label, idx) => ({ id: `dw-${idx + 1}`, label, state: 'pending' })),
      constraints: cap(list('CONSTRAINTS')),
      ifBlocked: sections['IF BLOCKED']
        ? redactText(sections['IF BLOCKED'].replace(/\s+/g, ' '), LIMITS.arrayEntry, { homeDir })
        : 'Return a QUESTIONS block.',
    },
    hasGoal: Boolean(sections.GOAL),
    deliverables: extractPaths(list('CREATE')),
  };
}

function readStatusWord(raw) {
  const text = String(raw ?? '').replace(/[*_`]/g, '').trim();
  // The untouched template ("done | partial | blocked") says nothing.
  if (/done\s*\|\s*partial/i.test(text)) return null;
  // First word wins, so "done. Nothing is blocked" stays done.
  const match = text.match(/\b(not (?:done|complete)|incomplete|unfinished|partial(?:ly)?|failed|blocked|done|completed?|success(?:ful)?|pass(?:ed)?)\b/i);
  if (!match) return null;
  const word = match[1].toLowerCase();
  if (word === 'blocked') return 'blocked';
  return /^(?:done|complete|success|pass)/.test(word) ? 'done' : 'partial';
}

/**
 * Parses an agent's final message. Returns null when it has none of the report
 * labels: then only the harness can say how the run ended.
 */
export function parseReport(rawText, timestamp, homeDir) {
  const text = redactText(String(rawText ?? '').slice(0, MAX_TEXT_CHARS), undefined, { homeDir });
  const sections = extractSections(text);
  const labels = ['STATUS', 'CREATE', 'HOW TO VERIFY', 'ASSUMPTIONS', 'QUESTIONS', 'PROPOSED DELETIONS'];
  if (!labels.some((label) => label in sections)) return null;

  const cap = (key, max = LIMITS.arrayEntry) => splitListItems(sections[key]).map((item) => redactText(item, max, { homeDir }));
  const questions = cap('QUESTIONS');
  const claimed = readStatusWord(sections.STATUS);
  // A bare QUESTIONS block is how a brief tells an agent to say "I am blocked".
  const onlyQuestions = !('STATUS' in sections) && !('CREATE' in sections) && questions.length > 0;
  const status = claimed ?? (onlyQuestions ? 'blocked' : 'done');

  return {
    claimed: claimed ?? (onlyQuestions ? 'blocked' : null),
    statusLine: redactText((sections.STATUS || '').replace(/\s+/g, ' '), LIMITS.blockedQuestion, { homeDir }),
    createdPaths: extractPaths(splitListItems(sections.CREATE)),
    report: {
      status,
      createdOrChanged: cap('CREATE'),
      howToVerify: redactText((sections['HOW TO VERIFY'] || '').replace(/\s+/g, ' ').trim(), LIMITS.howToVerify, { homeDir }),
      assumptions: cap('ASSUMPTIONS'),
      questions,
      proposedDeletions: cap('PROPOSED DELETIONS'),
      reportedAt: timestamp,
    },
  };
}
