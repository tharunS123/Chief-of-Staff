import { execFile as execFileCb } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { redactGitSummary } from '../redact.mjs';

const execFile = promisify(execFileCb);

const GIT_TIMEOUT_MS = 2500;
const GIT_MAX_BUFFER = 65536;
const DEFAULT_CACHE_TTL_MS = 5000;

export function unavailableGitSummary() {
  return {
    branch: null,
    statusShort: [],
    recentCommits: [],
    available: false,
  };
}

async function getGitMtimeKey(watchedRepo) {
  const candidates = [
    path.join(watchedRepo, '.git', 'HEAD'),
    path.join(watchedRepo, '.git', 'index'),
    path.join(watchedRepo, '.git'),
  ];
  const parts = [];
  for (const filePath of candidates) {
    try {
      const stat = await fs.stat(filePath);
      parts.push(`${stat.mtimeMs}:${stat.size}`);
    } catch {
      parts.push('x');
    }
  }
  return parts.join('|');
}

async function runGit(args, cwd) {
  const { stdout } = await execFile('git', args, {
    cwd,
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: GIT_MAX_BUFFER,
    windowsHide: true,
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: '0',
    },
  });
  return stdout;
}

/**
 * Creates a cached, strictly read-only git metadata reader.
 */
export function createGitReader(options = {}) {
  const watchedRepo = path.resolve(options.watchedRepo || process.cwd());
  const homeDir = options.homeDir;
  const cacheTtlMs = typeof options.cacheTtlMs === 'number' ? options.cacheTtlMs : DEFAULT_CACHE_TTL_MS;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();

  let cached = null;
  let cachedAt = 0;
  let cachedMtimeKey = '';

  return {
    async read({ force = false } = {}) {
      const now = nowFn();
      const mtimeKey = await getGitMtimeKey(watchedRepo);

      if (
        !force &&
        cached &&
        mtimeKey === cachedMtimeKey &&
        now - cachedAt < cacheTtlMs
      ) {
        return { summary: cached, changed: false };
      }

      let nextSummary;
      try {
        const [branchRaw, statusRaw, logRaw] = await Promise.all([
          runGit(['rev-parse', '--abbrev-ref', 'HEAD'], watchedRepo),
          runGit(['status', '--short'], watchedRepo),
          runGit(['log', '--oneline', '-5'], watchedRepo),
        ]);

        const branch = branchRaw.trim() || null;
        const statusShort = statusRaw
          .split(/\r?\n/)
          .map((line) => line.trimEnd())
          .filter(Boolean)
          .slice(0, 50);
        const recentCommits = logRaw
          .split(/\r?\n/)
          .map((line) => line.trimEnd())
          .filter(Boolean)
          .slice(0, 5);

        nextSummary = redactGitSummary(
          {
            branch,
            statusShort,
            recentCommits,
            available: true,
          },
          { homeDir },
        );
      } catch {
        nextSummary = unavailableGitSummary();
      }

      const prevJson = cached ? JSON.stringify(cached) : '';
      const nextJson = JSON.stringify(nextSummary);
      cached = nextSummary;
      cachedAt = now;
      cachedMtimeKey = mtimeKey;

      return { summary: nextSummary, changed: prevJson !== nextJson };
    },

    invalidate() {
      cached = null;
      cachedAt = 0;
      cachedMtimeKey = '';
    },
  };
}
