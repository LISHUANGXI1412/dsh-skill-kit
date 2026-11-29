---
name: skill-authoring
description: Write or review a DSH skill (SKILL.md) so a model can find it, load it at the right moment, and follow it. Use when the user asks to create, scaffold, lint, debug, or improve a skill, or when reusable instructions should load on demand instead of living in the prompt.
---

# Skill authoring

A skill is a small, discoverable instruction bundle. The model does not read the body up front: it sees only `name` and `description` in the catalog, decides whether the task matches, and only then loads the body. Every rule below follows from that fact.

## When to use

- The user asks for a new skill, a skill skeleton, or a fix to a broken SKILL.md.
- A repeated workflow should become reusable instructions that load only when relevant.
- A skill exists but the model never seems to pick it, or picks it for the wrong task.
- Reviewing a skill before publishing or sharing it.

Skip this skill when the request is a one-off instruction that fits in the current message, or when the content belongs in a tool description rather than a skill.

## The discovery contract

- A skill is `<root>/<name>/SKILL.md` (directory bundle) or `<root>/<name>.md` (flat file). Nested `**/SKILL.md` files are not discovered.
- Default roots, in priority order: `<project>/.dsh/skills`, `<project>/.agents/skills`, custom roots, `$DSH_HOME/skills`, `~/.agents/skills`.
- Required frontmatter: `name` and `description`. Optional: `whenToUse`, `metadata`, `disable-model-invocation`, `user-invocable`.
- `name` must be lowercase kebab-case (`^[a-z0-9]+(?:-[a-z0-9]+)*$`). An invalid name drops the whole skill.
- The body is re-read on every load; editing it needs no version bump.
- Resources live beside the body in `references/`, `scripts/`, and `assets/`, and resolve from the skill directory.

## Write the description first

The description is the product, not documentation. It has one job: let the model decide "this matches my task" without reading the body.

- State what the skill does **and** when to use it. One or two sentences, under 500 characters (the catalog truncates longer descriptions).
- Lead with the task and outcome, not with "This skill is about...".
- Name the concrete triggers: the user's request verbs, file types, tools, or failure symptoms.
- Add a disambiguator when a neighbouring skill is close: "Use this instead of X when ...".
- Do not repeat the body's procedure in the description; that burns catalog space on every turn.

Weak: `A skill about frontmatter.`

Better: `Lint and repair a DSH SKILL.md: frontmatter, trigger-focused description, and body structure. Use when the user asks to create, review, or fix a skill, or when a skill is not being discovered.`

## Build the body for progressive disclosure

- Open with one line of purpose and, when useful, scope boundaries ("what this does not do").
- Give the normal path as numbered steps. Put variants, long tables, and edge cases in `references/` files.
- Point to each reference with one line saying what it holds and when to read it. The model pays only for what it opens.
- Every referenced path must exist; a dangling path is worse than no path.
- Keep irreversible actions explicit: permissions, destructive commands, and required confirmation belong before the step that performs them.
- Prefer verification steps over assertions. Tell the reader how to prove the result.

## Common anti-patterns

- **Description that describes but never triggers**: the model sees a topic, not a reason to load.
- **Whole manual in the body**: skill loads consume context on every use; move depth into references.
- **Absolute local paths**: machine-specific paths break on another machine; use workspace-relative paths.
- **Duplicate names across roots**: one skill silently shadows another; keep names unique.
- **Optional-by-accident**: a skill with no "when to use" becomes a skill the model never uses.
- **Hidden from the model**: `disable-model-invocation: true` removes it from the catalog entirely; keep it only for human-only commands.
- **Placeholder text left in**: unfinished sections teach the model nothing.

## Workflow

1. Decide whether the content belongs in a skill, a tool description, or the current prompt. Skills are for reusable, on-demand instructions.
2. Write the description with the trigger sentence before writing the body.
3. Draft the body as steps plus a decision map; move detail into `references/`.
4. Run `skill_lint` on the directory (or use the Skills panel) and fix every error and warning.
5. Run `skill_scaffold` for a new skill; it refuses to overwrite and returns a lint summary.
6. Load-test it: ask a realistic request and check whether the skill is discovered and whether the loaded body was enough.

## Self-check

- [ ] `name` is kebab-case and matches the directory or file name.
- [ ] `description` says what it does and when to use it, within 500 characters.
- [ ] Body starts with purpose, then the normal path, then verification.
- [ ] Every `references/`, `scripts/`, or `assets/` path in the body exists.
- [ ] No duplicate skill name under another root.
- [ ] `disable-model-invocation` / `user-invocable` are set only when intentional.
- [ ] No unfinished placeholders, machine-specific paths, or unclosed code fences.
- [ ] `skill_lint` reports no errors, and each remaining warning is deliberate.

Read `references/checklist.md` when you want the compact review checklist without the explanation.
