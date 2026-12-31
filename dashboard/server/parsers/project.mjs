import path from 'node:path';
import { redactPath, redactText } from '../redact.mjs';
import { unavailableGitSummary } from './git.mjs';

export const UNKNOWN_PROJECT = 'Unknown project';
const WORKTREE_RE = /^(.+?)\/\.claude\/worktrees\/[^/]+(?:\/.*)?$/;
const MAX_EVIDENCE = 400;
const SYSTEM_DIR_RE = /^\/(?:private\/)?(?:tmp|var|etc|usr|opt|bin|dev)\//;

/** Claude Code names a project's log folder after its path, with "-" for every other character. */
export function encodeProjectFolder(dir) {
  return String(dir).replace(/[^A-Za-z0-9]/g, '-');
}

function isInside(root, target) {
  return target === root || target.startsWith(root.endsWith('/') ? root : `${root}/`);
}

/**
 * Records where a Claude session runs. The project is where the session started:
 * the ancestor of `cwd` that its log folder is named after. Moving into a
 * sub-folder later does not change it.
 */
export function noteClaudeCwd(project, cwd, gitBranch) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return;
  project.cwd = path.normalize(cwd);
  if (typeof gitBranch === 'string') {
    project.branch = gitBranch && gitBranch !== 'HEAD' ? gitBranch : null; // "HEAD" is a detached checkout.
  }
  if (project.rootConfirmed) return;
  let dir = project.cwd;
  while (project.folder && dir !== path.dirname(dir)) {
    if (encodeProjectFolder(dir) === project.folder) {
      project.root = dir;
      project.rootConfirmed = true;
      return;
    }
    dir = path.dirname(dir);
  }
  project.root ??= project.cwd;
}

/**
 * Antigravity logs have no working directory. The best evidence is where commands
 * `cd` to and which files the tools touch, so count those.
 */
export function noteAntigravityPaths(project, args, homeDir) {
  const bump = (map, key) => {
    if (map.has(key) || map.size < MAX_EVIDENCE) map.set(key, (map.get(key) || 0) + 1);
  };
  const isProjectPath = (value) => {
    if (!path.isAbsolute(value)) return false;
    if (homeDir && isInside(homeDir, value)) return !/^$|^\.|^Library(?:\/|$)/.test(path.relative(homeDir, value));
    return true;
  };

  for (const value of [args.Path, args.path, args.AbsolutePath, args.TargetFile]) {
    if (typeof value === 'string' && isProjectPath(value)) bump(project.paths, path.normalize(value));
  }
  if (typeof args.Cwd === 'string' && isProjectPath(args.Cwd)) bump(project.dirs, path.normalize(args.Cwd));
  const command = args.CommandLine ?? args.command;
  if (typeof command !== 'string') return;
  for (const match of command.slice(0, 4000).matchAll(/(?<![\w:/.~-])(cd\s+)?["']?(\/[^\s"'`;|&<>()\\]+)/g)) {
    if (isProjectPath(match[2])) bump(match[1] ? project.dirs : project.paths, path.normalize(match[2]));
  }
}

function resolveAntigravityRoot(project, watchedRoots, homeDir) {
  // Temp and system folders are only a project when the watched repo itself is in one.
  const isSystemDir = (dir) => SYSTEM_DIR_RE.test(`${dir}/`) && !(homeDir && isInside(homeDir, dir));
  let watched = 0;
  let other = 0;
  for (const [target, count] of [...project.dirs, ...project.paths]) {
    if (watchedRoots.some((root) => isInside(root, target))) watched += count;
    else if (!isSystemDir(target) && !watchedRoots.some((root) => isInside(target, root))) other += count; // A parent folder is no project of its own.
  }
  if (watched > 0 && watched >= other) return watchedRoots[0];
  const [best] = [...project.dirs]
    .filter(([dir]) => !isSystemDir(dir) && !watchedRoots.some((root) => isInside(root, dir)))
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
  return best ? best[0] : null; // Touched files alone don't say where a project starts: don't guess.
}

/**
 * Describes the project a session belongs to. Git data is only live for the
 * watched repo: for any other project the branch comes from the session's log.
 */
export function describeProject({ draft, watchedRoots, gitSummary, homeDir }) {
  const { project, source } = draft;
  const root = project.root ?? (source === 'antigravity' ? resolveAntigravityRoot(project, watchedRoots, homeDir) : null);
  const worktree = (project.cwd ?? root)?.match(WORKTREE_RE);
  const base = worktree ? worktree[1] : root;
  const branch = project.branch ? redactText(project.branch, 240, { homeDir }) : null;

  if (base && watchedRoots.some((watched) => isInside(watched, base))) {
    const live = gitSummary || unavailableGitSummary();
    return {
      repoName: nameOf(watchedRoots[0], homeDir),
      repoPathRedacted: redactPath(watchedRoots[0], 240, { homeDir }),
      // Antigravity never logs a branch, so the repo's current one is the closest answer.
      branch: branch ?? (source === 'antigravity' ? live.branch : null),
      isWatchedRepo: true,
      // A worktree has its own checkout, which the watched repo's git status doesn't describe.
      git: worktree ? { ...unavailableGitSummary(), branch } : live,
    };
  }
  return {
    repoName: base ? nameOf(base, homeDir) : UNKNOWN_PROJECT,
    repoPathRedacted: base ? redactPath(base, 240, { homeDir }) : '',
    branch,
    isWatchedRepo: false,
    git: { ...unavailableGitSummary(), branch },
  };
}

function nameOf(dir, homeDir) {
  if (homeDir && path.normalize(dir) === path.normalize(homeDir)) return '~'; // The folder name is the user's name.
  return redactText(path.basename(dir), 120, { homeDir }) || dir;
}
