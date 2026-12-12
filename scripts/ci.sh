#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

echo "==> Running agent & skill validation..."
./scripts/validate-agents.sh

echo "==> Running install.sh smoke tests..."
TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

TMP_HOME="$TMP_ROOT/home"
TMP_PROJ="$TMP_ROOT/project"
mkdir -p "$TMP_HOME" "$TMP_PROJ"

HOME="$TMP_HOME" ./install.sh --dry-run >/dev/null
HOME="$TMP_HOME" ./install.sh >/dev/null
test -L "$TMP_HOME/.claude/skills/chief-of-staff"
test -L "$TMP_HOME/.claude/agents/chief-of-staff.md"
test -L "$TMP_HOME/.claude/agents/ux-designer.md"
test -L "$TMP_HOME/.claude/agents/design-systems.md"
test ! -e "$TMP_HOME/.claude/agents/_template.md"

# Idempotent re-run
HOME="$TMP_HOME" ./install.sh >/dev/null

# Uninstall
HOME="$TMP_HOME" ./install.sh --uninstall >/dev/null
test ! -e "$TMP_HOME/.claude/skills/chief-of-staff"
test ! -e "$TMP_HOME/.claude/agents/chief-of-staff.md"

# Selective agent install
HOME="$TMP_HOME" ./install.sh --agents ux-designer >/dev/null
test -L "$TMP_HOME/.claude/agents/chief-of-staff.md"
test -L "$TMP_HOME/.claude/agents/ux-designer.md"
test ! -e "$TMP_HOME/.claude/agents/design-systems.md"

# Copy into a project-local .claude/ folder
./install.sh --copy --project "$TMP_PROJ" >/dev/null
test -f "$TMP_PROJ/.claude/skills/chief-of-staff/SKILL.md"
test -f "$TMP_PROJ/.claude/agents/chief-of-staff.md"
test ! -L "$TMP_PROJ/.claude/agents/chief-of-staff.md"

echo "==> All CI checks passed."
