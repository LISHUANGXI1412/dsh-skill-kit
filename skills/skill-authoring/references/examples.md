# Worked examples

Read this file when you want concrete before/after examples instead of the rules in the parent SKILL.md.

## Descriptions: weak to strong

The weak version reads like documentation. The strong version reads like a routing rule: it names the outcome and the moment to load.

| Weak | Strong |
|---|---|
| `A skill about release notes.` | `Draft release notes from merged pull requests, grouped by change type. Use when the user asks for a changelog, release announcement, or notes for a version.` |
| `Helps with spreadsheets.` | `Build and repair Excel workbooks with formulas that recalculate correctly. Use when the user asks to create, edit, or debug an .xlsx file.` |
| `用于处理技能文件。` | `生成并校验 DSH 技能（SKILL.md）：description 触发词、正文步骤与资源引用。当用户要求新建、审查或修复技能时使用。` |
| `This skill reviews code.` | `Review a diff for correctness, security, and missing tests, and report findings by severity. Use when the user asks for a code review, a pre-merge check, or a second pass on a risky change.` |

Note what the strong versions share:

- First clause: the product or outcome.
- Second clause: the request or symptom that should trigger loading.
- Concrete nouns: `.xlsx`, pull requests, a version, a pre-merge check.
- No procedure details; those belong in the body.

## A description disambiguator

When two skills overlap, say which one wins:

> `Write a new SKILL.md from a structured spec, including references and scripts. Use when the user wants to create a skill; use skill-authoring instead when the task is reviewing or repairing an existing one.`

The second clause prevents the model from loading the generator for a review task.

## Body: decision map versus manual

Weak body (a topic list, no executable steps):

```text
- Frontmatter matters.
- Descriptions are important.
- Check the body.
```

Strong body (steps with outcomes and a verification):

```text
1. Parse the file and quote every frontmatter key the provider reads.
2. Compare the name with the directory name and the kebab-case grammar; report the mismatch if any.
3. Check the description for a concrete "use when" trigger and count its characters.
4. Prove the result with a command that exits non-zero on any error.
```

## Reference file: pointer and content

The body should carry a one-line pointer:

> `references/errors.md` — full error catalog with cause and fix. Read it when a command fails with a code you do not recognize.

The reference file itself should start with the same promise, so a model that opens it directly still knows why it is there:

```markdown
# Error catalog

Read this file when a command fails with an unknown code.

## E_EXAMPLE

Cause: the input does not match the expected shape.
Fix: re-read the input and quote the failing field.
```

## Generation spec example

`skill_generate` takes the same thinking as a structured object:

```json
{
  "name": "release-notes",
  "description": "Draft release notes from merged pull requests. Use when the user asks for release notes or a changelog.",
  "whenToUse": ["The user asks for a changelog or a release announcement."],
  "procedure": [
    "Collect the merged pull requests since the last release tag.",
    "Group the changes by type and drop internal-only entries.",
    "Write the note and verify every entry links to a real pull request."
  ],
  "references": [
    {
      "path": "references/policy.md",
      "title": "Release note policy",
      "whenToRead": "the repository defines its own changelog categories"
    }
  ],
  "language": "en",
  "confirm": false
}
```

The dry run returns the planned files and their lint report. Re-submit the same spec with `"confirm": true` only after reading the preview.
