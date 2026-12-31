import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { redactPath, redactText } from '../redact.mjs';

export const VALID_COLORS = new Set([
  'purple',
  'cyan',
  'green',
  'orange',
  'yellow',
  'blue',
  'red',
  'pink',
  'slate',
]);

export const TIER_PRIORITY = Object.freeze({
  project: 0,
  user: 1,
  bundled: 2,
  other: 3,
});

function stripWrappingQuotes(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
    }
  }
  return trimmed;
}

/**
 * Lightweight zero-dependency YAML frontmatter parser for agent manifests.
 * Returns null if opening/closing `---` delimiters are missing or invalid.
 */
export function parseFrontmatter(content) {
  if (typeof content !== 'string') return null;
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n') && normalized !== '---') {
    return null;
  }

  const endIdx = normalized.indexOf('\n---', 3);
  if (endIdx === -1) return null;

  const afterFence = normalized.slice(endIdx + 4);
  if (afterFence.length > 0 && afterFence[0] !== '\n') {
    // Closing delimiter had trailing non-newline text on the same line (invalid fence).
    const firstNewline = afterFence.indexOf('\n');
    const trailing = (firstNewline === -1 ? afterFence : afterFence.slice(0, firstNewline)).trim();
    if (trailing.length > 0) return null;
  }

  const block = normalized.slice(4, endIdx);
  const lines = block.split('\n');
  const data = {};

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i += 1;
      continue;
    }

    const match = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
    if (!match) {
      i += 1;
      continue;
    }

    const key = match[1];
    const rawVal = match[2];
    const trimmedVal = rawVal.trim();

    if (trimmedVal === '|' || trimmedVal === '>' || trimmedVal === '|-' || trimmedVal === '>-') {
      const scalarLines = [];
      i += 1;
      while (i < lines.length && (/^\s+/.test(lines[i]) || lines[i].trim() === '')) {
        scalarLines.push(lines[i].replace(/^\s{2,}/, ''));
        i += 1;
      }
      data[key] = trimmedVal.startsWith('>')
        ? scalarLines.join(' ').replace(/\s+/g, ' ').trim()
        : scalarLines.join('\n').trim();
      continue;
    }

    if (trimmedVal === '') {
      // Check for YAML list items on subsequent lines.
      const items = [];
      let j = i + 1;
      while (j < lines.length) {
        const listMatch = lines[j].match(/^\s*-\s+(.*)$/);
        if (listMatch) {
          items.push(stripWrappingQuotes(listMatch[1]));
          j += 1;
        } else if (!lines[j].trim()) {
          j += 1;
        } else {
          break;
        }
      }
      if (items.length > 0) {
        data[key] = items;
        i = j;
        continue;
      }
      data[key] = '';
      i += 1;
      continue;
    }

    if (trimmedVal.startsWith('[') && trimmedVal.endsWith(']')) {
      const inner = trimmedVal.slice(1, -1).trim();
      data[key] = inner
        ? inner.split(',').map((item) => stripWrappingQuotes(item)).filter(Boolean)
        : [];
      i += 1;
      continue;
    }

    data[key] = stripWrappingQuotes(trimmedVal);
    i += 1;
  }

  return data;
}

function normalizeTools(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string' && value.trim()) {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function normalizeColor(value) {
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (VALID_COLORS.has(lower)) return lower;
  }
  return 'slate';
}

function formatSourcePath(filePath, watchedRepo, homeDir) {
  const rel = path.relative(watchedRepo, filePath);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return rel.split(path.sep).join('/');
  }
  return redactPath(filePath, 240, { homeDir });
}

export function sortAndIndexAgents(agentsList) {
  const byName = new Map();
  for (const agent of agentsList) {
    if (!agent || !agent.name) continue;
    byName.set(agent.name, { ...agent });
  }

  let hub = byName.get('chief-of-staff');
  if (hub) {
    byName.delete('chief-of-staff');
    hub = { ...hub, isHub: true, sectorIndex: 0 };
  } else {
    hub = {
      name: 'chief-of-staff',
      description: 'Coordinates specialist agents and keeps work moving.',
      disallowedTools: ['Write', 'Edit', 'NotebookEdit'],
      color: 'purple',
      tier: 'bundled',
      isHub: true,
      sourcePath: 'agents/chief-of-staff.md',
      sectorIndex: 0,
    };
  }

  const rest = Array.from(byName.values()).sort((a, b) => {
    const tierDiff = (TIER_PRIORITY[a.tier] ?? 9) - (TIER_PRIORITY[b.tier] ?? 9);
    if (tierDiff !== 0) return tierDiff;
    return a.name.localeCompare(b.name);
  });

  const indexed = [hub];
  for (let i = 0; i < rest.length; i += 1) {
    indexed.push({
      ...rest[i],
      isHub: false,
      sectorIndex: i + 1,
    });
  }
  return indexed;
}

/**
 * Returns the 4 scan roots in ascending precedence order (later wins on name collision).
 */
export function getManifestSources(watchedRepo, homeDir = os.homedir()) {
  return [
    { dir: path.join(watchedRepo, 'agents'), tier: 'bundled' },
    { dir: path.join(homeDir, '.claude', 'agents'), tier: 'user' },
    { dir: path.join(watchedRepo, '.agents', 'agents'), tier: 'project' },
    { dir: path.join(watchedRepo, '.claude', 'agents'), tier: 'project' },
  ];
}

/**
 * Scans agent manifest markdown files with Section 5.1 override precedence.
 */
export async function loadAgentManifests(options = {}) {
  const watchedRepo = path.resolve(options.watchedRepo || process.cwd());
  const homeDir = options.homeDir || os.homedir();
  const sources = getManifestSources(watchedRepo, homeDir);

  const byName = new Map();
  const warnings = [];
  let dirsFound = 0;
  let filesParsed = 0;

  for (const source of sources) {
    let entries;
    try {
      entries = await fs.readdir(source.dir, { withFileTypes: true });
      dirsFound += 1;
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        continue;
      }
      warnings.push(
        redactText(`Unable to read agent manifests in ${source.dir}: ${err?.code || 'ERROR'}`, 180, { homeDir }),
      );
      continue;
    }

    const mdFiles = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    for (const fileName of mdFiles) {
      const fullPath = path.join(source.dir, fileName);
      let content;
      try {
        content = await fs.readFile(fullPath, 'utf8');
      } catch (err) {
        warnings.push(
          redactText(`Skipped unreadable manifest ${formatSourcePath(fullPath, watchedRepo, homeDir)}: ${err?.code || 'ERROR'}`, 180, { homeDir }),
        );
        continue;
      }

      const fm = parseFrontmatter(content);
      const name = typeof fm?.name === 'string' ? fm.name.trim() : '';
      if (!fm || !name) {
        warnings.push(
          redactText(`Skipped malformed agent manifest: ${formatSourcePath(fullPath, watchedRepo, homeDir)}`, 180, { homeDir }),
        );
        continue;
      }

      byName.set(name, {
        name: redactText(name, 80, { homeDir }),
        description: redactText(fm.description ?? '', 240, { homeDir }),
        disallowedTools: normalizeTools(fm.disallowedTools).map((t) => redactText(t, 80, { homeDir })),
        color: normalizeColor(fm.color),
        tier: source.tier,
        isHub: name === 'chief-of-staff',
        sourcePath: formatSourcePath(fullPath, watchedRepo, homeDir),
        sectorIndex: 0,
      });
      filesParsed += 1;
    }
  }

  let status = 'missing';
  if (filesParsed > 0) status = 'ok';
  else if (dirsFound > 0) status = 'empty';

  const agents = filesParsed > 0 ? sortAndIndexAgents(Array.from(byName.values())) : sortAndIndexAgents([]);

  return {
    status,
    agents,
    warnings,
    watchedDirs: sources.map((s) => s.dir),
  };
}
