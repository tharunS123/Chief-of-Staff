## Summary

<!-- Describe what this PR adds or changes, and why it's useful to Chief of Staff users. -->

## Type of Change

- [ ] New specialist agent
- [ ] Update to existing agent or `/chief-of-staff` skill
- [ ] Script / tooling improvement (`install.sh`, validation, CI)
- [ ] Documentation update

## Agent Checklist (if adding or editing an agent)

- [ ] File lives in `agents/<kebab-case-name>.md` and `name:` in frontmatter matches the filename
- [ ] Clear, single-responsibility `description:` for Chief of Staff task matching
- [ ] Appropriate `disallowedTools` configured
- [ ] Includes `## Boundaries` (no unapproved deletions, no commits/pushes, clear domain limits)
- [ ] Includes `## Report back` block (`STATUS`, `CREATED / CHANGED`, `HOW TO VERIFY`, `ASSUMPTIONS`, `QUESTIONS`, `PROPOSED DELETIONS`)
- [ ] Added/updated entry in the **Available Agents** table in `README.md`
- [ ] No private repo references, company-specific paths, or secrets
- [ ] `./scripts/validate-agents.sh` passes locally

## How It Was Tested

<!-- Briefly share the `/chief-of-staff` prompt or script commands you used to verify this change. -->
