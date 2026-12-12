#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="symlink"
TARGET_BASE="${HOME}/.claude"
SELECTED_AGENTS=""
FORCE=0
DRY_RUN=0
UNINSTALL=0

usage() {
  cat <<'EOF'
Install or uninstall the Chief of Staff skill and agents for Claude Code.

Usage:
  ./install.sh [options]

Options:
  --agents <list>    Comma-separated list of specialist agents to install
                     in addition to chief-of-staff (e.g. ux-designer,design-systems).
                     Defaults to all agents in agents/ (excluding _template.md).
  --copy             Copy files instead of creating symlinks.
  --project <path>   Install into <path>/.claude/ instead of ~/.claude/.
  --force            Overwrite existing files or symlinks that differ.
  --dry-run          Show what would change without modifying anything.
  --uninstall        Remove symlinks installed from this repository.
  -h, --help         Show this help message.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --agents)
      if [[ $# -lt 2 ]]; then
        echo "Error: --agents requires a comma-separated value." >&2
        exit 1
      fi
      SELECTED_AGENTS="$2"
      shift 2
      ;;
    --copy)
      MODE="copy"
      shift
      ;;
    --project)
      if [[ $# -lt 2 ]]; then
        echo "Error: --project requires a directory path." >&2
        exit 1
      fi
      if [[ ! -d "$2" ]]; then
        echo "Error: project directory does not exist: $2" >&2
        exit 1
      fi
      TARGET_BASE="$(cd "$2" && pwd)/.claude"
      shift 2
      ;;
    --force)
      FORCE=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

SKILLS_DIR="${TARGET_BASE}/skills"
AGENTS_DIR="${TARGET_BASE}/agents"

resolve_path() {
  local target="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import os, sys; print(os.path.realpath(sys.argv[1]))' "$target"
  elif command -v realpath >/dev/null 2>&1; then
    realpath "$target"
  else
    echo "$target"
  fi
}

run_cmd() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

collect_agents() {
  local result=()
  if [[ -z "$SELECTED_AGENTS" ]]; then
    local f base
    for f in "${REPO_DIR}/agents/"*.md; do
      [[ -e "$f" ]] || continue
      base="$(basename "$f" .md)"
      [[ "$base" == _* ]] && continue
      result+=("$base")
    done
  else
    result+=("chief-of-staff")
    local IFS=','
    read -ra requested <<< "$SELECTED_AGENTS"
    local raw name existing seen
    for raw in "${requested[@]}"; do
      name="$(echo "$raw" | tr -d '[:space:]')"
      [[ -z "$name" ]] && continue
      if [[ "$name" == _* ]]; then
        echo "Error: template files cannot be installed: $name" >&2
        exit 1
      fi
      if [[ ! -f "${REPO_DIR}/agents/${name}.md" ]]; then
        echo "Error: agent not found in agents/: ${name}.md" >&2
        exit 1
      fi
      seen=0
      for existing in "${result[@]}"; do
        if [[ "$existing" == "$name" ]]; then
          seen=1
          break
        fi
      done
      if [[ "$seen" -eq 0 ]]; then
        result+=("$name")
      fi
    done
  fi
  printf '%s\n' "${result[@]}"
}

install_entry() {
  local src="$1"
  local dst="$2"
  local label="$3"

  local resolved_src
  resolved_src="$(resolve_path "$src")"

  if [[ -L "$dst" ]]; then
    local resolved_dst
    resolved_dst="$(resolve_path "$dst")"
    if [[ "$resolved_dst" == "$resolved_src" && "$MODE" == "symlink" ]]; then
      echo "  ok   ${label} (already linked)"
      return 0
    fi
    if [[ "$FORCE" -ne 1 ]]; then
      echo "  skip ${label} (existing symlink at ${dst}; pass --force to replace)"
      return 0
    fi
    run_cmd rm "$dst"
  elif [[ -e "$dst" ]]; then
    if [[ "$FORCE" -ne 1 ]]; then
      echo "  skip ${label} (existing file/dir at ${dst}; pass --force to replace)"
      return 0
    fi
    run_cmd rm -rf "$dst"
  fi

  if [[ "$MODE" == "symlink" ]]; then
    run_cmd ln -s "$src" "$dst"
    echo "  link ${label} -> ${dst}"
  else
    if [[ -d "$src" ]]; then
      run_cmd cp -R "$src" "$dst"
    else
      run_cmd cp "$src" "$dst"
    fi
    echo "  copy ${label} -> ${dst}"
  fi
}

uninstall_entry() {
  local src="$1"
  local dst="$2"
  local label="$3"

  if [[ ! -e "$dst" && ! -L "$dst" ]]; then
    echo "  none ${label} (not installed)"
    return 0
  fi

  local resolved_src
  resolved_src="$(resolve_path "$src")"

  if [[ -L "$dst" ]]; then
    local resolved_dst
    resolved_dst="$(resolve_path "$dst")"
    if [[ "$resolved_dst" == "$resolved_src" ]]; then
      run_cmd rm "$dst"
      echo "  rm   ${label} (${dst})"
    else
      echo "  skip ${label} (symlink points elsewhere: ${dst})"
    fi
  elif [[ "$FORCE" -eq 1 ]]; then
    run_cmd rm -rf "$dst"
    echo "  rm   ${label} (${dst})"
  else
    echo "  skip ${label} (${dst} is not a symlink; pass --force to remove copied files)"
  fi
}

AGENTS_LIST=()
while IFS= read -r agent_name; do
  [[ -n "$agent_name" ]] && AGENTS_LIST+=("$agent_name")
done < <(collect_agents)

if [[ "$UNINSTALL" -eq 1 ]]; then
  echo "Uninstalling from ${TARGET_BASE}..."
  uninstall_entry "${REPO_DIR}/chief-of-staff" "${SKILLS_DIR}/chief-of-staff" "skill:chief-of-staff"
  for name in "${AGENTS_LIST[@]}"; do
    uninstall_entry "${REPO_DIR}/agents/${name}.md" "${AGENTS_DIR}/${name}.md" "agent:${name}"
  done
  echo ""
  echo "Done. Open a new Claude Code session for changes to take effect."
  exit 0
fi

echo "Installing (${MODE}) into ${TARGET_BASE}..."
run_cmd mkdir -p "$SKILLS_DIR" "$AGENTS_DIR"

install_entry "${REPO_DIR}/chief-of-staff" "${SKILLS_DIR}/chief-of-staff" "skill:chief-of-staff"

for name in "${AGENTS_LIST[@]}"; do
  install_entry "${REPO_DIR}/agents/${name}.md" "${AGENTS_DIR}/${name}.md" "agent:${name}"
done

echo ""
echo "Done. Open a new Claude Code session so the skill and agents show up."
echo "Try it with: /chief-of-staff <what you want done>"
