# Skill review checklist

Use this checklist when you only need the pass/fail list. For the reasoning behind each item, read the parent SKILL.md.

## Frontmatter

- [ ] File starts with `---` and has a closing `---`.
- [ ] `name` exists and matches `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
- [ ] `name` matches the bundle directory (or the flat file name).
- [ ] `description` exists and is 20–500 characters.
- [ ] `description` contains a concrete trigger ("Use when ...").
- [ ] No legacy keys (`disableModelInvocation`, `modelInvocable`, `userInvocable`).
- [ ] Invocation booleans use `true`/`false` (or 1/0), not arbitrary strings.
- [ ] `metadata`, if present, is a mapping.

## Body

- [ ] Non-empty, over ~200 characters, with at least one heading.
- [ ] Purpose in the first paragraph; normal path in ordered steps.
- [ ] Deep detail lives in `references/`, with a one-line pointer per file.
- [ ] Every referenced resource path exists.
- [ ] Verification step is explicit.
- [ ] No TODO/TBD/FIXME, absolute local paths, or unbalanced code fences.
- [ ] Under ~20,000 characters, or clearly split across references.

## Catalog hygiene

- [ ] No other discovered skill uses the same name.
- [ ] The trigger does not shadow a neighbouring skill with a broader description.
- [ ] Human-only skills set `disable-model-invocation: true` intentionally.
