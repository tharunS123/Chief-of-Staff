import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LIMITS, redactText } from '../redact.mjs';
import { applyToolCallToDraft } from './antigravity.mjs';

export const MAX_CLAUDE_FILES = 5;
export const MAX_CLAUDE_DEPTH = 2;

const CLAUDE_TOOL_NAMES = new Set(['Task', 'Agent', 'SendMessage', 'AskUserQuestion']);

async function walkJsonl(dir, depth, results) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      try {
        const stat = await fs.stat(fullPath);
        if (stat.isFile()) {
          results.push({ filePath: fullPath, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // Ignore unreadable file silently.
      }
    } else if (entry.isDirectory() && depth < MAX_CLAUDE_DEPTH) {
      await walkJsonl(fullPath, depth + 1, results);
    }
  }
}

/**
 * Optional best-effort scan of ~/.claude/projects/**\/*.jsonl (depth <= 2, newest 5 files).
 * Returns status 'missing' silently when absent or unreadable.
 */
export async function discoverClaudeLogs(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const rootDir = options.claudeRoot || path.join(homeDir, '.claude', 'projects');

  try {
    const stat = await fs.stat(rootDir);
    if (!stat.isDirectory()) {
      return { status: 'missing', rootDir, files: [] };
    }
  } catch {
    return { status: 'missing', rootDir, files: [] };
  }

  const found = [];
  await walkJsonl(rootDir, 0, found);
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const files = found.slice(0, MAX_CLAUDE_FILES).map((item) => {
    const hash8 = crypto.createHash('sha256').update(item.filePath).digest('hex').slice(0, 8);
    return {
      id: `cc-${hash8}`,
      filePath: item.filePath,
      mtimeMs: item.mtimeMs,
    };
  });

  return {
    status: files.length > 0 ? 'ok' : 'empty',
    rootDir,
    files,
  };
}

/**
 * Best-effort parser for Claude Code JSONL user/assistant message lines.
 * Unknown record shapes are ignored silently without warning noise.
 */
export function applyClaudeRecord(draft, record, options = {}) {
  const homeDir = options.homeDir;
  if (!record || typeof record !== 'object') return [];

  const type = String(record.type || record.role || '').toLowerCase();
  if (type !== 'user' && type !== 'assistant') return [];

  const rawTs = record.timestamp || record.created_at;
  const timestamp = typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs))
    ? new Date(rawTs).toISOString()
    : draft.updatedAt;

  const message = record.message && typeof record.message === 'object' ? record.message : record;
  const content = message?.content;
  const events = [];

  if (type === 'user' && !draft.prompt) {
    let text = '';
    if (typeof content === 'string') {
      text = content;
    } else if (Array.isArray(content)) {
      const firstText = content.find((b) => b && b.type === 'text' && typeof b.text === 'string');
      if (firstText) text = firstText.text;
    }
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (cleaned) {
      draft.prompt = redactText(cleaned, LIMITS.prompt, { homeDir });
      draft.label = cleaned.length > 52 ? `${cleaned.slice(0, 51)}…` : cleaned;
    }
  }

  if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'tool_use' && CLAUDE_TOOL_NAMES.has(block.name)) {
        events.push(
          ...applyToolCallToDraft(
            draft,
            { name: block.name, input: block.input },
            timestamp,
            { homeDir },
          ),
        );
      }
    }
  }

  return events;
}
