---
name: skill-authoring
description: Design and generate a high-quality DSH skill (SKILL.md) that a model can discover, load at the right moment, and follow without extra context. Use when the user asks to create, generate, scaffold, review, lint, or improve a skill, or when a reusable workflow should load on demand instead of living in the prompt.
---

# Skill authoring

A skill is a small instruction bundle that loads only when it is relevant. The model never reads the body up front: it sees `name` and `description` in the tool catalog, decides whether the request matches, and only then loads the body. Everything below follows from that one fact.

The goal is not "a file that passes lint". The goal is a skill that a competent model actually picks up at the right moment and can execute without asking follow-up questions about the workflow itself.

## The discovery contract

- A skill is `<root>/<name>/SKILL.md` (directory bundle) or `<root>/<name>.md` (flat file). Nested `**/SKILL.md` files are not discovered.
- Default roots, highest priority first: `<project>/.dsh/skills`, `<project>/.agents/skills`, custom roots, `$DSH_HOME/skills`, `~/.agents/skills`.
- Required frontmatter: `name` and `description`. Optional: `whenToUse`, `metadata`, `disable-model-invocation`, `user-invocable`.
- `name` must be lowercase kebab-case (`^[a-z0-9]+(?:-[a-z0-9]+)*$`). An invalid name drops the whole skill.
- The body is re-read on every load, so editing it needs no version bump.
- Resources live beside the body in `references/`, `scripts/`, and `assets/`, and resolve from the skill directory.

Get the contract wrong and no amount of good prose helps: the provider silently ignores the skill.

## Write the description first

The description is the product. It has one job: let the model decide "this matches my task" without loading the body. Treat it as a routing rule, not as documentation.

Use this shape:

> **[What the skill produces]. Use when [concrete request, trigger, or symptom].**

Write the "when" as the user's situation, not as a feature list. Name the verbs, file types, tools, or failure symptoms that should make the model reach for it.

- Keep it to one or two sentences, under 500 characters (the catalog truncates longer descriptions).
- Lead with the outcome, not with "This skill is about ..." or "用于 ...".
- Add a disambiguator when a neighbouring skill is close: "Use this instead of X when ...".
- Do not repeat the body's procedure in the description; that burns catalog space on every turn.
- If the trigger is vague ("helps with files"), the skill will be chosen for the wrong tasks and skipped for the right ones.

Weak: `A skill about frontmatter.`

Better: `Repair a DSH SKILL.md so the model can discover and load it: frontmatter contract, trigger-focused description, body structure, and resource paths. Use when the user asks to create, review, or fix a skill, or when a skill is not being discovered.`

## Design the body as a decision map

The loaded body should tell the model what to do next, not everything there is to know. A good body has four parts:

1. **Purpose and scope** — one paragraph: what result this produces, and what it deliberately does not do.
2. **When to use** — the requests and preconditions that make this skill the right choice, plus when to skip it.
3. **Procedure** — numbered steps in execution order. Each step is one action with an observable outcome. Name decision points ("if X, do Y; otherwise Z") instead of hiding them in prose.
4. **Verification** — how to prove the result is correct before reporting success.

Guardrails belong next to the step they protect: irreversible actions (delete, publish, deploy, change shared state) need an explicit confirmation point before they run. Do not bury them in a checklist at the end.

Prefer concrete verbs and named inputs over abstractions. "Read the failing test and quote the assertion" beats "investigate the problem". If the procedure needs the same setup every time, put the setup first as a numbered step, not as an assumption.

## Use progressive disclosure

The body is the always-loaded part of the skill; every reference is paid for only when opened. Split accordingly:

- Keep the body as the decision map and the normal path.
- Move long tables, exhaustive examples, per-tool notes, and edge-case catalogs into `references/*.md`.
- Point to each reference with one line that says what it holds and when to read it: `` `references/checklist.md` — the compact pass/fail review list. Read it when you only need the checks, not the reasoning. ``
- Never reference a file that does not exist; a dangling path is worse than no path.
- Keep scripts small, argument-driven, deterministic, and safe to run twice. Describe each one in the body with a line explaining when to run it.
- A body over roughly 4,000 characters without any reference file is a signal to split.

## Common anti-patterns

- **Description that describes but never triggers** — the model sees a topic, not a reason to load.
- **Whole manual in the body** — the payload is paid on every use; depth belongs in references.
- **A procedure that is a topic list** — "check the config" is not a step a model can execute or verify.
- **Placeholder text left in** — unfinished sections teach the model nothing and are obvious to reviewers.
- **Absolute local paths** — machine-specific paths break elsewhere; use workspace-relative paths.
- **Duplicate names across roots** — one skill silently shadows another; keep names unique.
- **Hidden from the model** — `disable-model-invocation: true` removes the skill from the catalog; keep it only for human-only commands.
- **Optional-by-accident** — a skill with no "when to use" becomes one the model never uses.

## Generate, then verify

For a new skill you usually do not need to hand-write the file:

1. Write the spec first: `name`, a trigger-bearing `description`, the bullet list for "when to use", the ordered `procedure`, and any `references` or `scripts`.
2. Run `skill_generate` with that spec. It defaults to a dry run: it returns every planned file plus a lint report and writes nothing.
3. Read the preview like a reviewer: is the description a routing rule, do the steps have observable outcomes, does every reference earn its load?
4. Call `skill_generate` again with `confirm: true` to write the bundle atomically. Use `force: true` only when intentionally replacing an existing directory.
5. Run `skill_lint` on the directory and fix every error and warning. Then load-test it: ask a realistic request and check whether the skill was discovered and whether the loaded body was sufficient.

`skill_scaffold` remains available for a minimal empty skeleton when the user only wants the structure. The Skills panel exposes the same generation preview and lint results in the Web UI.

## Self-check

- [ ] `name` is kebab-case and matches the directory or file name.
- [ ] `description` states the outcome and a concrete trigger within 500 characters, and names no other skill's job.
- [ ] Body starts with purpose and scope, then "when to use", then numbered steps, then verification.
- [ ] Every step has an observable outcome; decision points and guardrails are explicit.
- [ ] Every `references/`, `scripts/`, or `assets/` path in the body exists and is described in one line.
- [ ] No duplicate skill name under another root.
- [ ] `disable-model-invocation` / `user-invocable` are set only when intentional.
- [ ] No unfinished placeholders, machine-specific paths, or unclosed code fences.
- [ ] `skill_lint` reports no problems, and the skill was load-tested with a realistic request.

Read `references/checklist.md` for the compact pass/fail review list, and `references/examples.md` when you want worked weak-versus-strong descriptions and a reference-file example.
