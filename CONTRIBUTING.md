# Contributing

Thanks for helping grow the Chief of Staff agent roster! This repository is designed so developers can share reusable, well-scoped specialist agents that work cleanly with `/chief-of-staff`.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md) when contributing.

## Ways to Contribute

- **Add a new specialist agent** (e.g., backend architect, QA reviewer, accessibility auditor, technical writer, database designer).
- **Improve existing agents or the Chief of Staff workflow** (clearer briefs, sharper boundaries, better edge-case handling).
- **Improve installation, validation, or documentation**.
- **Propose a new agent idea** by opening a [New Agent Request](.github/ISSUE_TEMPLATE/new-agent-request.yml) issue.

## Design Standards for Agents

Every specialist agent in `agents/` should follow these principles:

1. **Single, clear domain**: Focus on one role with crisp ownership. Avoid broad "full-stack do-everything" agents that overlap ambiguously with other specialists.
2. **Self-contained and generic**: Do not reference private repositories, internal company names, or personal filesystem paths. Agents should work in any project.
3. **Explicit `disallowedTools`**: Restrict tools the role should not use (for example, `Bash` for a pure spec writer, or `Write, Edit` for a read-only reviewer).
4. **Clear `Boundaries`**: Spell out what the agent does *not* touch, prohibit unapproved deletions, and prohibit committing or pushing.
5. **Chief of Staff `Report back` contract**: End with the standard report block so Chief of Staff can check `DONE WHEN` criteria, relay `QUESTIONS`, and review `PROPOSED DELETIONS`:

```text
STATUS: done | partial | blocked
CREATED / CHANGED: paths
HOW TO VERIFY: commands or steps
ASSUMPTIONS: ...
QUESTIONS: ...
PROPOSED DELETIONS: ...
```

## How to Add a New Agent

1. **Fork and clone** the repository.
2. **Create your agent file** in `agents/<kebab-case-name>.md`:
   - Start from [`agents/_template.md`](agents/_template.md), or
   - Use [`PROMPT_MODEL.md`](PROMPT_MODEL.md) to draft it with Claude Code.
3. **Ensure the frontmatter matches the filename**:
   - `name` must be lowercase `kebab-case` and match the filename without `.md`.
   - `description` should clearly explain what the agent owns and does not own (Chief of Staff reads this to route tasks).
4. **Add your agent to the catalog** in [`README.md`](README.md) under **Available Agents**.
5. **Validate locally** (runs both agent validation and `install.sh` smoke tests):

```bash
./scripts/ci.sh
```

   Optionally enable the repo's pre-commit hook so checks run automatically before every commit:

```bash
git config core.hooksPath .githooks
```

6. **Test it with Chief of Staff**:
   - Install locally with `./install.sh` (or `./install.sh --agents <your-agent-name>`).
   - Start a new Claude Code session in a sample project and run `/chief-of-staff` on a task that exercises your agent.
7. **Open a Pull Request** using the PR template checklist and briefly describe how you tested the agent.

## Pull Request Checks

Run [`./scripts/ci.sh`](scripts/ci.sh) locally before opening a pull request. The optional local pre-commit hook (`.githooks/pre-commit`) runs the script, and [`.circleci/config.yml`](.circleci/config.yml) configures the same checks for CircleCI.

The script checks the following.

- Valid YAML frontmatter (`name` matches filename, non-empty `description`).
- Required `## Boundaries` and `## Report back` sections (including `STATUS:`, `CREATED / CHANGED:`, `HOW TO VERIFY:`, `QUESTIONS:`).
- Matching entry in `README.md`.
- Clean `install.sh` symlink, copy, selective agent, and uninstall behavior.
- No stray OS metadata files (such as `.DS_Store`).
