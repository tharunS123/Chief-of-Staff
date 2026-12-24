# Token usage: where it goes and what we changed

A `/chief-of-staff` run can use a lot of tokens, most visibly when you ask it to "build a plan" or to carry out a task. This doc explains why, what this repo now does about it, and the options left on the table.

## Where the tokens went

1. **Fan-out.** Every job went through the full workflow, so even a small job or a planning request started several specialists. Each specialist starts cold: it loads its own 7–9 KB of instructions and then re-reads the project.
2. **Repeated reads.** Every specialist's "Start of every job" told it to read `README.md`, `CLAUDE.md`, the plan docs and everything in one or more `docs/` folders. Three agents in parallel meant the same docs read three times, on top of the Chief of Staff's own read.
3. **Reading agent files to find the team.** The Chief of Staff opened each agent file to read its frontmatter, about 70 KB across the bundled agents, although the Agent tool already lists every agent's name and description.
4. **Checking by re-reading.** Checking a report meant reading the delivered files whole, and every job ended with a reviewer agent when one existed.
5. **Long reports.** Reports restated what was in the files, and all of it landed in the Chief of Staff's context.
6. **One model for everything.** Mechanical work ran on the same model as design and review.

## What changed

| Change | Where |
| --- | --- |
| Size the job first: answer questions directly; one agent and no plan table or review round for small jobs; full workflow only for large jobs or on request. | `agents/chief-of-staff.md`, "Spend tokens where they change the result" |
| A plan request goes to the one closest specialist, who writes one plan doc. Others give short answers only where their domain has an open decision. | same section |
| Read once, brief many: briefs carry decisions (one line each) and exact paths and sections, aim for about 300 words, and say what can be skipped. | "Brief and delegate" |
| Find the team from the Agent tool's list, not by opening agent files. | "Orient" |
| Pick a smaller model for mechanical tasks when the Agent tool allows it. | "Spend tokens…" |
| At most three agents at once; ask before a job passes six agent runs. Two small tasks for one specialist share a brief. | "Spend tokens…", "Plan" |
| Check by running the verification commands, `git diff --stat` and the sections the criteria name, not whole files. Reviewer agent only on large or risky jobs or on request. | "Check the work" |
| Every specialist (and `_template.md`) gets "Keep reading lean": start from the brief's paths, search before reading, don't re-read files, skip `CLAUDE.md` when it's already loaded. Reports stay short and point to files. | `agents/*.md` |
| CI fails if an agent prompt grows past 12,000 characters, so the prompts every run loads stay small. | `scripts/validate-agents.sh` |

Nothing about quality gates changed for large jobs: the upfront questions, DONE WHEN criteria, send-back rounds and the rules on deletions and commits are the same.

## Options not taken (yet)

- **`model:` in each agent's frontmatter.** Claude Code supports a per-agent model setting. Pinning specialists to a smaller model would cut cost a lot but could lower the quality of design and architecture work, so the Chief of Staff picks per task instead. Users who want it can add `model: sonnet` to an agent file.
- **Trimming the specialist prompts.** Each is 7–9 KB. Shortening them would save a little on every run but risks losing the rules that make the output good. The size check keeps them from growing instead.
- **A shared "project brief" file** written once by the Chief of Staff for agents to read. That needs a file write, which the Chief of Staff isn't allowed to do, and inline briefs do the same job.

## Measuring a run

In Claude Code, `/cost` shows the session's token use and `/context` shows what fills the context window. Run the same job before and after a change, for example `/chief-of-staff Write a plan for <feature>`, and compare.
