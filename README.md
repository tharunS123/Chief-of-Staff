# Chief of Staff for Claude Code

[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE) [![Claude Code skill](https://img.shields.io/badge/Claude%20Code-Skill-blue)](chief-of-staff/SKILL.md)

A Claude Code skill and community roster of specialist subagents. Start a job with `/chief-of-staff` and let one orchestrator clarify requirements up front, break work into a dependency-ordered plan, delegate tasks with structured briefs, verify deliverables against checkable criteria, and report back—without doing the implementation itself.

It’s just Markdown agents and a bash installer, with no extra dependencies, no build step, and nothing to compile.

[See an example run](#example-run) · [Quick Start](#quick-start)

```mermaid
flowchart TD
    You["You (/chief-of-staff)"] --> CoS["Chief of Staff"]
    CoS -->|"1. Reads project docs & agents"| Project[".claude/agents/*.md"]
    CoS -->|"2. Uses installed specialists"| User["~/.claude/agents/*.md"]
    CoS -->|"3. Delegates with briefs"| Specialists["UX Designer, Design Systems, Your Agents"]
    Specialists -->|"REPORT BACK contract"| CoS
    CoS -->|"Verifies DONE WHEN & summarizes"| You
```

## Why use this?

- **Ask once, up front**: Gathers clarifying questions in a single batch instead of interrupting mid-task.
- **Strict separation of concerns**: Chief of Staff manages, plans, and verifies; specialists own their domain and deliverables.
- **Extensible team**: Works out of the box with the bundled agents and automatically picks up any custom or community agents you install in `~/.claude/agents/` or `.claude/agents/`.
- **Project-local overrides**: Override any agent inside a specific repository by placing a customized copy in `<repo>/.claude/agents/<name>.md`.

## Example run

Codex ran this example in a sample project using the repository’s Chief of Staff and specialist instructions, with the `/chief-of-staff` prompt as input.

![Opening Codex transcript showing the onboarding prompt, two clarifying questions, and the operator’s answers](assets/example-run.png)

<details>
<summary>Read the real run transcript</summary>

**Prompt**

> /chief-of-staff Design and specify the onboarding flow for first-time teams, including empty/loading/error states and the design-system tokens it needs

**Chief of Staff | One batch of questions**

> 1. Who starts onboarding: a team owner or an invited teammate?
> 2. Are teammate invitations required or optional during setup?

**Operator | Sample project defaults**

> 1. A team owner creates the workspace.
> 2. Invitations are optional. Owners can skip to the dashboard.

**Chief of Staff | Dependency-ordered plan**

> 1. ux-designer: Use the sample project brief and the answers above to write docs/ux/onboarding.md. Depends on the opening decisions.
> 2. design-systems: Use the verified UX spec to write docs/design-system/specs/onboarding.md. Depends on step 1 passing verification.

**Brief sent to `ux-designer`**

> GOAL: Specify the first-time onboarding flow for a small-team workspace. \
> CONTEXT: The team owner creates a workspace. Invites are optional and the owner can skip to the dashboard. The sample has no existing UI. Read its README.md. \
> CREATE: docs/ux/onboarding.md \
> DONE WHEN: The spec maps workspace creation, optional invites and the skip path to the dashboard. It documents empty, loading, error and success states with user-facing copy and recovery from a failed invite. \
> CONSTRAINTS / OUT OF SCOPE: UX documentation only. No production code, token definitions, deletions, commits or pushes. \
> IF BLOCKED: Return QUESTIONS for decisions outside the brief. \
> REPORT BACK: Give STATUS, CREATED / CHANGED, HOW TO VERIFY, ASSUMPTIONS, QUESTIONS and PROPOSED DELETIONS.

**`ux-designer` reports back**

> STATUS: done \
> CREATED / CHANGED: docs/ux/onboarding.md \
> HOW TO VERIFY: Read Flow for workspace creation, the optional invite, and the skip path to the dashboard. Read State matrix and Copy deck for all four states, 28 copy entries, and failed invite recovery. \
> ASSUMPTIONS: A workspace name is the only required input. The sample covers one invite during setup. \
> QUESTIONS: None \
> PROPOSED DELETIONS: None

**Chief of Staff checks the UX brief’s `DONE WHEN` criteria**

> PASS - Workspace creation leads to an optional invite. Both a confirmed send and skipping lead to the dashboard. \
> PASS - The three screens cover empty, loading, error and success. The copy deck has 28 entries. \
> PASS - A failed invite preserves the entered address and offers retry or skip. An unknown outcome offers a status check before retrying.

[...]

**`design-systems` reports back after the verified UX handoff**

> STATUS: done \
> CREATED / CHANGED: docs/design-system/specs/onboarding.md \
> HOW TO VERIFY: Review the semantic color, spacing, and focus tokens. Check the 12 screen-state mappings, including the separate paths for confirmed invite failures and unknown outcomes. Follow the contrast and keyboard-focus checks. \
> ASSUMPTIONS: The proposal covers the sample project's light theme and uses native form controls. \
> QUESTIONS: None \
> PROPOSED DELETIONS: None

**Chief of Staff checks the design-system brief’s `DONE WHEN` criteria**

> PASS - The proposal defines semantic color, spacing and focus tokens with values or aliases. \
> PASS - Twelve screen-state mappings cover all three screens. Confirmed invite failure offers retry and skip. Unknown outcome calls for a status check before retry. \
> PASS - The specified text, border, error and focus pairs meet their contrast thresholds. The spec lists keyboard and focus checks for implementation.

</details>

**Prerequisites** — Claude Code installed, macOS or Linux with bash, and Git. Windows and WSL are untested.

## Quick Start

### Option 1: Install script (recommended)

Clone the repository and run `./install.sh`:

```bash
git clone https://github.com/tharunS123/Chief-of-Staff.git
cd Chief-of-Staff
./install.sh
```

This symlinks `chief-of-staff/` into `~/.claude/skills/chief-of-staff` and all bundled agents into `~/.claude/agents/`.

Useful flags:

```bash
./install.sh --dry-run                         # Preview changes without modifying anything
./install.sh --agents ux-designer              # Install Chief of Staff plus specific specialists
./install.sh --copy                            # Copy files instead of symlinking
./install.sh --project /path/to/your-repo      # Install into a project's .claude/ folder
./install.sh --uninstall                       # Remove symlinks created by this repo
```

Open a **new Claude Code session** after installing so the skill and agents are loaded.

### Option 2: Let Claude Code set it up for you

From inside a cloned copy of this repository, paste this prompt into Claude Code:

```text
Run ./install.sh to install the chief-of-staff skill and agents into my Claude Code setup, verify the symlinks are in place, and let me know once it's done.
```

Then, whenever you want to add a new specialist to your team:

```text
Use PROMPT_MODEL.md and agents/_template.md to create a new subagent for [YOUR NEEDS], validate it with ./scripts/validate-agents.sh, and install it with ./install.sh.
```

### Option 3: Manual symlink setup

```bash
mkdir -p ~/.claude/skills ~/.claude/agents

# Link the /chief-of-staff skill
ln -s "$(pwd)/chief-of-staff" ~/.claude/skills/chief-of-staff

# Link the agents you want
ln -s "$(pwd)/agents/chief-of-staff.md" ~/.claude/agents/chief-of-staff.md
ln -s "$(pwd)/agents/ux-designer.md" ~/.claude/agents/ux-designer.md
ln -s "$(pwd)/agents/design-systems.md" ~/.claude/agents/design-systems.md
```

> **Note:** Never place custom skills inside `~/.claude/skills/synced/`. Claude manages that directory for synced skills.

## Usage

In any project, start a new Claude Code session and run:

```text
/chief-of-staff Design and specify the onboarding flow for first-time teams
```

Or launch Claude Code directly with Chief of Staff as the main agent:

```bash
claude --agent chief-of-staff
```

### Team discovery order

When a job starts, Chief of Staff assembles your team in this order:

1. **Project agents** (`.claude/agents/*.md` in the current repo) — takes precedence when an agent exists in both project and user folders.
2. **User-installed agents** (`~/.claude/agents/*.md`) — includes bundled agents from this repo plus any custom or community agents you install.
3. **Other available agents** — any remaining agents exposed by Claude Code when no project or user specialist fits.

If a task needs a role that none of your agents cover, Chief of Staff flags the gap and tells you what kind of specialist to add instead of trying to do the work itself.

### Keeping token use down

Every agent Chief of Staff starts begins cold and reads the project again, so cost grows with the number of agents, review rounds and full-file reads. Chief of Staff sizes each job before it plans:

- **Questions** are answered directly, with no agents.
- **Small jobs** go to one agent with no plan table or separate review round.
- **Plan requests** go to the one closest specialist, who writes one plan doc, instead of the whole team writing specs.
- **Briefs** carry the decisions and exact paths, so specialists read only what they need, search before reading, and send back short reports.
- **Model choice:** mechanical tasks can run on a smaller model when the Agent tool allows it.

To get the full team on a small job, say so in your request (for example, "full review"). See [`docs/token-usage.md`](docs/token-usage.md) for where tokens go and how to measure a run.

## Available Agents

| Agent | File | Scope |
| --- | --- | --- |
| `chief-of-staff` | [`agents/chief-of-staff.md`](agents/chief-of-staff.md) | Orchestrates the job: asks upfront questions, plans tasks, briefs specialists, checks outputs, and summarizes results. |
| `ux-designer` | [`agents/ux-designer.md`](agents/ux-designer.md) | Defines users, flows, empty/loading/error/success states, and interface copy in `docs/ux/`. |
| `design-systems` | [`agents/design-systems.md`](agents/design-systems.md) | Maps designs to tokens, components, and patterns, writes proposals, and reviews UI specs/code in `docs/design-system/`. |
| `systems-architect` | [`agents/systems-architect.md`](agents/systems-architect.md) | Defines module/service boundaries, API/event contracts, resilience/security rules, and ADRs in `docs/architecture/`. |
| `data-architect` | [`agents/data-architect.md`](agents/data-architect.md) | Designs domain schemas, constraints, indexes, zero-downtime migrations/backfills, lineage, and PII/retention rules in `docs/data/`. |
| `frontend-developer` | [`agents/frontend-developer.md`](agents/frontend-developer.md) | Implements production UI components, views, client state, accessibility, and frontend tests from UX and design-system specs. |
| `swift-macos-engineer` | [`agents/swift-macos-engineer.md`](agents/swift-macos-engineer.md) | Builds native macOS apps, menu bar/HUD interfaces, TCC permission flows, and Swift packages using Swift 6, SwiftUI, and AppKit. |
| `voice-ai-engineer` | [`agents/voice-ai-engineer.md`](agents/voice-ai-engineer.md) | Implements audio capture, VAD/turn-taking, streaming/batch ASR, TTS, barge-in, and transcript post-processing across local and cloud models. |
| `privacy-engineer` | [`agents/privacy-engineer.md`](agents/privacy-engineer.md) | Implements and audits PII minimization, log/telemetry/AI-prompt redaction, consent and local-only gates, retention/erasure flows, and privacy canary tests. |

## Skills

| Skill | Path | Description |
| --- | --- | --- |
| `chief-of-staff` | [`chief-of-staff/SKILL.md`](chief-of-staff/SKILL.md) | Activates Chief of Staff mode in the current session via `/chief-of-staff`. |

## Create Your Own Agent

You can extend your team with any specialist—backend architect, QA reviewer, technical writer, database optimizer, or domain-specific expert:

1. **Prompt Claude Code** using [`PROMPT_MODEL.md`](PROMPT_MODEL.md), or copy [`agents/_template.md`](agents/_template.md) to `agents/<your-agent-name>.md`.
2. Fill in the YAML frontmatter (`name`, `description`, optional `disallowedTools` and `color`), clear `Boundaries`, and the standard `Report back` block so Chief of Staff can delegate and check work reliably.
3. Add your agent to the **Available Agents** table above.
4. Validate your changes:

```bash
./scripts/validate-agents.sh
```

5. Install locally and start a new Claude Code session:

```bash
./install.sh
```

## Contributing

Contributions are welcome—especially new specialist agents that others can drop straight into their Chief of Staff workflow!

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for agent design guidelines, local validation steps, and pull request requirements. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Run [`./scripts/ci.sh`](scripts/ci.sh) locally. The same checks are configured in [`.circleci/config.yml`](.circleci/config.yml).

## License

Licensed under the [MIT License](LICENSE).
