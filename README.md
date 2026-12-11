# My skills and agents

This is where I keep the skills and subagents I write myself.

- Skills: `~/.claude/my-skills/<name>/SKILL.md`
- Agents: `~/.claude/my-skills/agents/<name>.md`

Claude only looks for skills in `~/.claude/skills/` and for agents in `~/.claude/agents/`, so each one here is linked into those folders.

## Comman Prompt

### Use this prompt, and have claude do all the work. 

```text
Add this repo to my claude/skills, and finish the setup process. And let me know onces done and I will tell you what to-do next. 
```
Next,
```text
Use the `PROMPT_MODE.md` to create an subagent for [YOUR NEEDS].
```

## Add a skill

1. Create `~/.claude/my-skills/<name>/SKILL.md`, with a `name:` and `description:` in the frontmatter.
2. Link it in, replacing `my-skill-name` with the folder name:

```bash
cd ~/.claude/skills && ln -s ../my-skills/my-skill-name my-skill-name
```

3. Open a new session so the skill shows up.

## Add an agent

1. There prompting example in `PROMPT_MODEL.md` for formating your prompt for the subagent. 

2. Create `~/.claude/my-skills/agents/<name>.md`, with a `name:` and `description:` in the frontmatter.
3. Link it in, replacing `my-agent-name` with the file name:

```bash
cd ~/.claude/agents && ln -s ../my-skills/agents/my-agent-name.md my-agent-name.md
```

4. Open a new session so the agent shows up.

Don't put skills in `~/.claude/skills/synced/`. Claude manages that folder, and it holds the shared skills it syncs, not yours.

## What's here

Skills:
- `chief-of-staff`: turns the session into the Chief of Staff for a job (`/chief-of-staff`).

Agents:
- `agents/chief-of-staff.md`: plans the work and delegates to the other agents.
- `agents/ux-designer.md`: users, flows, screen states and interface copy.
- `agents/design-systems.md`: tokens, components, patterns and design review.

Each project can have its own copy of an agent in its `.claude/agents/` folder. The project's copy is used inside that project, and this one is used everywhere else. The MUX repo has its own versions of these three.
