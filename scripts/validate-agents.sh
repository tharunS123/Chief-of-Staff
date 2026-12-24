#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

python3 - "$REPO_DIR" <<'PY'
import os
import re
import sys
from pathlib import Path

repo = Path(sys.argv[1])
errors: list[str] = []
checked_agents: list[str] = []

KEBAB_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
MAX_AGENT_CHARS = 12000


def parse_frontmatter(path: Path) -> tuple[dict[str, str], str]:
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        errors.append(f"{path.relative_to(repo)}: missing opening YAML frontmatter delimiter '---'")
        return {}, text

    end_idx = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end_idx = i
            break

    if end_idx is None:
        errors.append(f"{path.relative_to(repo)}: missing closing YAML frontmatter delimiter '---'")
        return {}, ""

    fm: dict[str, str] = {}
    for line in lines[1:end_idx]:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if ":" not in line:
            errors.append(f"{path.relative_to(repo)}: malformed frontmatter line: {line!r}")
            continue
        key, val = line.split(":", 1)
        fm[key.strip()] = val.strip().strip('"').strip("'")

    body = "\n".join(lines[end_idx + 1 :]).strip()
    return fm, body


# 1. Check no stray .DS_Store files exist
for ds in repo.rglob(".DS_Store"):
    if ".git" in ds.parts:
        continue
    errors.append(f"Stray macOS metadata file found: {ds.relative_to(repo)}")

# 2. Check README.md exists
readme_path = repo / "README.md"
if not readme_path.is_file():
    errors.append("Missing README.md")
    readme_text = ""
else:
    readme_text = readme_path.read_text(encoding="utf-8")

# 3. Validate chief-of-staff/SKILL.md
skill_path = repo / "chief-of-staff" / "SKILL.md"
if not skill_path.is_file():
    errors.append("Missing chief-of-staff/SKILL.md")
else:
    fm, body = parse_frontmatter(skill_path)
    if fm.get("name") != "chief-of-staff":
        errors.append(
            f"chief-of-staff/SKILL.md: frontmatter 'name' must be 'chief-of-staff' (got {fm.get('name')!r})"
        )
    if len(fm.get("description", "")) < 20:
        errors.append("chief-of-staff/SKILL.md: frontmatter 'description' must be at least 20 characters")
    if not body:
        errors.append("chief-of-staff/SKILL.md: body after frontmatter is empty")

# 4. Validate agents/_template.md exists
template_path = repo / "agents" / "_template.md"
if not template_path.is_file():
    errors.append("Missing agents/_template.md contributor template")

# 5. Validate all agents/*.md (excluding _*.md templates)
agents_dir = repo / "agents"
if not agents_dir.is_dir():
    errors.append("Missing agents/ directory")
else:
    agent_files = sorted(agents_dir.glob("*.md"))
    for path in agent_files:
        stem = path.stem
        if stem.startswith("_"):
            continue
        checked_agents.append(stem)
        rel = path.relative_to(repo)

        if not KEBAB_RE.match(stem):
            errors.append(f"{rel}: filename must be lowercase kebab-case (got {stem!r})")

        fm, body = parse_frontmatter(path)
        name = fm.get("name", "")
        desc = fm.get("description", "")

        if not name:
            errors.append(f"{rel}: missing required frontmatter field 'name'")
        elif name != stem:
            errors.append(f"{rel}: frontmatter 'name' ({name!r}) must match filename ({stem!r})")

        if len(desc) < 20:
            errors.append(f"{rel}: frontmatter 'description' must be at least 20 characters")

        if not body:
            errors.append(f"{rel}: body after frontmatter is empty")

        # Every agent run loads its whole prompt, so keep prompts small.
        size = len(path.read_text(encoding="utf-8"))
        if size > MAX_AGENT_CHARS:
            errors.append(
                f"{rel}: agent prompt is {size} characters; keep it under {MAX_AGENT_CHARS} to limit token use"
            )

        if stem != "chief-of-staff":
            if not re.search(r"^##\s+Boundaries\b", body, re.MULTILINE | re.IGNORECASE):
                errors.append(f"{rel}: missing '## Boundaries' section")
            if not re.search(r"^##\s+Report back\b", body, re.MULTILINE | re.IGNORECASE):
                errors.append(f"{rel}: missing '## Report back' section")
            for field in ("STATUS:", "CREATED / CHANGED:", "HOW TO VERIFY:", "QUESTIONS:"):
                if field not in body:
                    errors.append(f"{rel}: Report back block missing required field '{field}'")

        if readme_text and f"`{stem}`" not in readme_text:
            errors.append(f"README.md: missing catalog entry mentioning `{stem}`")

if not checked_agents:
    errors.append("No agent files found in agents/")

if errors:
    print("Validation failed:\n", file=sys.stderr)
    for err in errors:
        print(f"  - {err}", file=sys.stderr)
    sys.exit(1)

print(f"Validation passed: chief-of-staff/SKILL.md + {len(checked_agents)} agent(s) ({', '.join(checked_agents)}).")
PY
