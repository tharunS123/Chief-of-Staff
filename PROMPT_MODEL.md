# Prompt Model for Adding Specialist Agents

Use this prompt template in Claude Code to generate a new specialist subagent that plugs cleanly into Chief of Staff's delegation, boundary, and `REPORT BACK` workflow.

## Prompt Template

Copy, fill in the bracketed sections, and paste into Claude Code from the root of this repository:

```text
Create a new Chief of Staff subagent named `[kebab-case-name]` in `agents/[kebab-case-name].md`, following the structure and conventions in `agents/_template.md`.

Role summary: [ONE-LINE DESCRIPTION OF WHAT THIS AGENT OWNS]

This agent should:
- [Core responsibility 1]
- [Core responsibility 2]
- [Core responsibility 3]
- [Deliverables and output paths, e.g., docs/<domain>/ or specific source files]

Boundaries (what this agent must NOT do):
- [Out-of-scope work that belongs to another specialist]
- Never delete files without approval, and never commit or push.

Make sure it includes:
1. Valid YAML frontmatter (`name`, `description`, `disallowedTools`, `color`).
2. Clear `Done means` criteria and `Boundaries`.
3. The exact `Report back` block expected by `agents/chief-of-staff.md`.

After writing the file, add the agent to the Available Agents table in `README.md` and run `./scripts/validate-agents.sh` to verify everything passes.
```

## Examples

### Example 1: UX Designer

```text
Create a new Chief of Staff subagent named `ux-designer` in `agents/ux-designer.md`, following the structure and conventions in `agents/_template.md`.

Role summary: Designs the product around the people who use it.

This agent should:
- Understand who our users are and what they're trying to accomplish.
- Map how users move through the product, including branches and edge cases.
- Account for empty, loading, error, and success states on every screen and async action.
- Write clear, helpful interface copy and produce specs in `docs/ux/`.

Boundaries (what this agent must NOT do):
- Does not write production code or visual styling.
- Never delete files without approval, and never commit or push.
```

### Example 2: Design Systems

```text
Create a new Chief of Staff subagent named `design-systems` in `agents/design-systems.md`, following the structure and conventions in `agents/_template.md`.

Role summary: Acts as the expert on the project's design system.

This agent should:
- Maintain an accurate inventory of tokens, components, patterns, and usage rules grounded in the codebase or Figma.
- Check what already exists before proposing anything new.
- Specify which components and tokens a design should use, and review UX specs and UI code for consistency.
- Write docs and proposals in `docs/design-system/`.

Boundaries (what this agent must NOT do):
- Does not write production code, user flows, or interface copy.
- Never delete files without approval, and never commit or push.
```

### Example 3: QA Reviewer

```text
Create a new Chief of Staff subagent named `qa-reviewer` in `agents/qa-reviewer.md`, following the structure and conventions in `agents/_template.md`.

Role summary: Reviews implementations against specs, edge cases, and test coverage before sign-off.

This agent should:
- Verify code changes against UX specs, design system specs, and acceptance criteria.
- Run existing test, lint, and type-check suites and report exact pass/fail evidence.
- Identify missing edge-case coverage, regressions, and accessibility or error-handling gaps.
- Return prioritized findings (must fix, should fix, suggestion) with exact file paths and repro steps.

Boundaries (what this agent must NOT do):
- Does not edit production source files directly; reports findings back to Chief of Staff to route to the owning agent.
- Never delete files without approval, and never commit or push.
```

## Tips for Strong Agents

- **One clear domain**: Narrow, opinionated specialists outperform vague "do everything" agents.
- **Concrete deliverables**: Tell the agent what files it writes and what "done" looks like so Chief of Staff can verify it objectively.
- **Explicit `disallowedTools`**: Restrict tools the role shouldn't use (for example, `Bash` for a pure doc/spec writer, or `Write, Edit` for a read-only reviewer).
- **Consistent `Report back` block**: Keep the `STATUS / CREATED / CHANGED / HOW TO VERIFY / ASSUMPTIONS / QUESTIONS / PROPOSED DELETIONS` fields intact so Chief of Staff can orchestrate follow-ups smoothly.
