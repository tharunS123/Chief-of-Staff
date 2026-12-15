# Chief of Staff for Claude Code

[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE) [![Claude Code skill](https://img.shields.io/badge/Claude%20Code-Skill-blue)](chief-of-staff/SKILL.md)

A Claude Code skill and community roster of specialist subagents. Start a job with `/chief-of-staff` and let one orchestrator clarify requirements up front, break work into a dependency-ordered plan, delegate tasks with structured briefs, verify deliverables against checkable criteria, and report back—without doing the implementation itself.

It’s just Markdown agents and a bash installer, with no extra dependencies, no build step, and nothing to compile.

[See an illustrative run](#example-run) · [Quick Start](#quick-start)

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

*Illustrative example — trimmed for readability*

An onboarding request goes from one batch of questions to a UX spec, a component mapping, and a final check against the brief.

<details>
<summary>Read the prompt, plan, specialist handoff, and verification</summary>

**Prompt**

```text
/chief-of-staff Specify the empty state shown before a team sends its first invite.
```

**Chief of Staff asks both questions in one batch**

1. Who should see this state? Team owners (recommended) or all members?
2. Where should the primary action lead? The existing invite form (recommended) or a new setup step?

**You** choose team owners and the existing invite form.

**Chief of Staff shows the plan before dispatching**

| Step | Owner | Inputs | Output | Depends on |
| --- | --- | --- | --- | --- |
| 1 | `ux-designer` | Your answers and the current invite flow | `docs/ux/first-invite.md` | Your answers |
| 2 | `design-systems` | The UX spec and component inventory | `docs/design-system/specs/first-invite.md` | Verified output from step 1 |

**Brief sent to `ux-designer`**

```text
GOAL: Specify the empty state before a team's first invite.
CONTEXT: Only team owners see it. The project already has an invite form.
CREATE: docs/ux/first-invite.md
DONE WHEN: The spec states when the empty state appears and disappears, gives
  the exact primary action label, and routes it to the existing invite form.
CONSTRAINTS / OUT OF SCOPE: UX docs only. No deletions, commits, or pushes.
IF BLOCKED: Return QUESTIONS for decisions you need from the user.
REPORT BACK: Use the standard report block.
```

**`ux-designer` sends REPORT BACK**

```text
STATUS: done
CREATED / CHANGED: docs/ux/first-invite.md
HOW TO VERIFY: Read the Visibility and Primary action sections.
ASSUMPTIONS: A successfully sent invite ends the empty state.
QUESTIONS: None
PROPOSED DELETIONS: None
```

**Chief of Staff verifies and closes out**

- Opened the UX spec and checked each `DONE WHEN` item. The state appears for team owners with no sent invites and disappears after the first successful send. The primary action reads **Invite a teammate** and opens the existing invite form.
- Sent the verified spec to `design-systems` and checked its output against that brief. The mapping uses the existing empty-state component and primary button, and keeps the label and destination from the UX spec.
- Reported both deliverables to you with the first-send assumption. The job produced the UX spec and component mapping only.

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
