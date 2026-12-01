# dsh-skill-kit

English | [中文](README.zh-CN.md)

**Generate high-quality DeepSeek Harness skills**, then lint and review them. A skill is only as useful as its description and structure: the model sees `name` and `description` in the catalog, decides whether the task matches, and only then loads the body. `dsh-skill-kit` turns a structured spec into a complete skill bundle that respects that contract, and keeps a rigorous linter as the quality gate.

- **`skill_generate`** — the primary tool. Takes `name`, a trigger-bearing `description`, `whenToUse`, a `procedure` step list, optional `references`/`scripts`, a body language (`en` / `zh`), and a lint gate (`strict`, off by default). Produces a complete, lint-clean bundle. Dry run by default; `confirm: true` writes atomically; an existing directory is refused unless `force: true`.
- **`skill_lint`** — one skill, one root, or every discovered skill, with `error` / `warn` / `info` problems and a concrete fix hint for each.
- **`skill_scaffold`** (deprecated) — a minimal empty skeleton at `<directory>/<name>/SKILL.md`. Kept for compatibility; use `skill_generate` for real content.
- **Skills panel** — a `conversation.view` tab with two zones: a generator (spec → preview files + lint → write) and the discovered-skill catalog with per-skill problems, including a "Load in new session" action.
- **New-session skill loader** — a skills dropdown in the composer (`conversation.input.left`) with search and root grouping. Choosing a skill inserts its load prompt into the draft; it never sends the message. When the composer cannot be written, it degrades to copying the prompt to the clipboard.
- **Bundled skill** — `skills/skill-authoring/SKILL.md`, a ready-to-install guide to designing high-quality skills (with `references/checklist.md` and `references/examples.md`).

## Why generation first

Anyone can create a `SKILL.md` that the provider accepts. A *good* skill has a description that routes correctly, a body that is a decision map instead of a manual, references that load only when needed, and a verification step that proves the result. Hand-writing all of that from scratch is easy to get wrong, so `skill_generate` encodes those choices in a template, refuses placeholder-ish input, and refuses to write a skill that still has lint errors (strict mode extends the gate to warnings).

## Install

Install the bundle from a local checkout with `plugin_manager` (`action=install_bundle`, target = the package directory). Do not hand-edit the profile's `package.json` or `cordis.patch.yml`.

When the panel is used, `@deepseek-ai/dsh-typert-protocol` must be installed **inside this package directory**, because the Host resolves the import from the package real path rather than from the profile:

```powershell
$env:HTTP_PROXY='http://127.0.0.1:7897'; $env:HTTPS_PROXY='http://127.0.0.1:7897'
cd E:\dsh的工作区\dsh-skill-kit
npm.cmd install --no-save @deepseek-ai/dsh-typert-protocol@0.2.1-rc.2
```

Restart DSH once after installing so the Host half and the panel are both present. The tools work even if the typert dependency is missing — only the panel is disabled in that case.

## Tools

### `skill_generate`

```jsonc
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
      "path": "references/policy.md",           // optional, under references/
      "title": "Release note policy",
      "whenToRead": "the repository defines its own changelog categories",
      "content": "..."                          // optional; omitted = a generated walkthrough
    }
  ],
  "scripts": [
    {
      "path": "scripts/collect.mjs",            // optional, under scripts/
      "description": "List merged pull requests since a tag.",
      "content": "..."                          // optional; omitted = a safe stub
    }
  ],
  "language": "en",                             // "en" | "zh"
  "directory": "E:\\project\\.dsh\\skills",     // optional; defaults to <workspace>/.dsh/skills, or $DSH_HOME/skills without a workspace
  "confirm": false,                             // default false = dry run, writes nothing
  "force": false,                               // replace an existing skill, atomic swap
  "strict": false                               // false: only errors block writes; true: warnings too
}
```

What the generator guarantees:

- **The default directory follows the caller.** When a real session workspace is available the bundle goes to `<workspace>/.dsh/skills` (`directorySource: "cwd"`). When the host only exposes its profile or its installation directory (the Web panel has no session workspace), it falls back to the shared `$DSH_HOME/skills` (`directorySource: "default-global"`), so it never writes inside `~/.dsh/profiles/<name>` or the app bundle. Pass `directory` (for example `<project>/.dsh/skills`) to choose explicitly (`directorySource: "explicit"`).
- `name` is validated as lowercase kebab-case; the skill directory is `<directory>/<name>`, so the file name and directory always match.
- `description` gets a concrete trigger appended if missing, weak openings such as "This skill ..." are rewritten, and descriptions over the 500-character catalog cap are rejected instead of silently truncated.
- The body contains a purpose paragraph, "When to use", numbered procedure steps, guardrails, reference/script pointers, and a self-check list. English and Chinese section labels are both supported.
- Resource paths are normalized (`references//notes/./policy.md` becomes `references/notes/policy.md`) and Windows-ambiguous names (`: ? * " < > |`, reserved device names, trailing dots/spaces) are rejected before writing. Every referenced resource is written in the same pass, and the bundle is re-linted from disk after the write; an on-disk `RESOURCE_MISSING` rolls the write back instead of reporting success.
- A body over ~4,000 characters with no references automatically gets a `references/detail.md` split.
- Every user-authored field (title, description, when-to-use lines, procedure, reference title/when-to-read/content, script description/content) is checked for placeholder markers and absolute local paths. A `whenToRead` that names a bundle path is rejected because SKILL.md already renders that path. Unbalanced code fences are rejected with a readable message.
- The generated bundle is linted before writing. By default only **errors** block; warnings and infos are returned in full but do not block. With `strict: true`, warnings block too; infos never block. A blocked result is `{ ok: false, error: { code: "LINT_FAILED", message, blockedBy: { errors, warnings, infos } }, lint }` and writes nothing.

The result is JSON: `files` (with full content), `lint` (`summary` + `problems`), `dryRun`, `directory`, `directorySource`, `skillDir`, and on a real write `created`, `replaced`, and a re-lint from disk.

Writing is atomic: the bundle is written into a hidden staging directory beside the skills root (never inside it, so discovery cannot see a half-written skill) and renamed into place. With `force: true` the existing directory is moved aside, replaced, verified, and only then removed; if the on-disk re-lint fails, the new directory is removed and the backup restored.

### `skill_lint`

```jsonc
{
  "target": "C:\\path\\to\\my-skill",  // optional: SKILL.md, skill directory, or a directory of skills
  "cwd": "E:\\project",                 // optional: base for relative paths and .git project lookup
  "maxSkills": 200                      // optional: 1-500
}
```

Omit `target` to scan every skill under the default roots:

| Rank | Source | Path |
|---|---|---|
| 100 | `project-dsh` | `<project>/.dsh/skills` |
| 200 | `project-agents` | `<project>/.agents/skills` |
| 300 | `custom` | plugin `skillRoots` |
| 400 | `user-dsh` | `$DSH_HOME/skills` |
| 500 | `user-agents` | `~/.agents/skills` |

The project root is the nearest ancestor containing `.git`. Discovery is one level deep: `<root>/<name>/SKILL.md` or `<root>/<name>.md`; nested `**/SKILL.md` files are not discovered.

When `target` points at an ordinary directory, only `*/SKILL.md` bundles count. Loose `*.md` files are treated as flat skills only inside a skill root — a directory named `skills`, or a path under `.dsh/skills` / `.agents/skills` / `$DSH_HOME/skills`. Other Markdown files (`AGENTS.md`, `HANDOFF.md`, plan files, a direct file target outside a skill root) are skipped and summarized once as an info notice (`SKIPPED_NON_SKILL_MARKDOWN`, "Skipped N non-skill Markdown file(s)"), with the count in `skipped`; they never produce `FRONTMATTER_MISSING` errors.

The result is JSON:

```jsonc
{
  "ok": true,
  "cwd": "E:\\project",
  "target": { "kind": "skill", "path": "E:\\project\\.dsh\\skills\\my-skill\\SKILL.md" },
  "roots": [{ "path": "...", "source": "project-dsh", "rank": 100, "exists": true, "count": 1 }],
  "skills": [{
    "name": "my-skill",
    "description": "...",
    "bodyChars": 1842,
    "problems": [{ "level": "warn", "code": "DESCRIPTION_NO_TRIGGER", "message": "...", "hint": "..." }],
    "summary": { "errors": 0, "warnings": 1, "infos": 0, "total": 1 }
  }],
  "duplicates": [],
  "truncated": false,
  "skipped": 0,
  "notices": [],
  "summary": { "errors": 0, "warnings": 1, "infos": 0, "total": 1 },
  "checked": 1
}
```

### `skill_scaffold` (deprecated)

> **Deprecated** — prefer [`skill_generate`](#skill_generate), which produces a complete, lint-clean skill from a spec. This tool is kept only for compatibility with callers that want an empty skeleton.

```jsonc
{
  "name": "release-notes",
  "description": "Draft release notes from merged pull requests. Use when the user asks for release notes or a changelog.",
  "directory": "E:\\project\\.dsh\\skills", // optional; defaults to <project>/.dsh/skills
  "withReferences": true,                    // default true
  "withScripts": false                       // default false
}
```

Creates `<directory>/<name>/SKILL.md` (plus `references/example.md` and/or `scripts/example.mjs`), then returns the created files and a lint summary. If the skill directory already exists it returns `{ ok: false, error: { code: "SKILL_EXISTS" } }` and writes nothing.

For real content use `skill_generate`; this deprecated tool exists for the "just give me the empty structure" case.

## Skills panel

The Web client half registers a `conversation.view` tab ("Skills" / "技能") with two zones:

1. **Generate** — a form for name, description, when-to-use lines, procedure lines, language, skills root, an optional `references/example.md`, and a strict-mode toggle. Preview calls `skillLint/generatePreview` and shows every planned file plus its lint report. Write asks for confirmation (the dialog lists the skill directory, every file path, and the file count) and only then calls `skillLint/generateWrite` with `confirm: true`, which re-runs the lint gate and writes atomically; the existing-skill list refreshes afterward. Cancelling the dialog sends no request.
2. **Existing skills** — calls `skillLint/snapshot` and re-discovers and re-lints on every refresh, so it never shows a stale catalog. Click a row to expand every problem with its hint. The expanded row also has **Load in new session**, which stages the skill chip in the composer's loader and copies the load prompt; it never sends anything.

If the Host half is not loaded yet, the panel shows an explicit restart hint instead of a raw transport error.

## New-session skill loader

The composer gets a **Skills** dropdown from the list slot `conversation.input.left` (next to the attach button). It lists every discoverable skill grouped by root:

| Group | Root | Priority |
|---|---|---|
| Project · `.dsh/skills` | `<project>/.dsh/skills` | 100 |
| Project · `.agents/skills` | `<project>/.agents/skills` | 200 |
| Custom skill roots | plugin `skillRoots` | 300 |
| User · `$DSH_HOME/skills` | `$DSH_HOME/skills` | 400 |
| User · `~/.agents/skills` | `~/.agents/skills` | 500 |

Host tools scan the agent's workspace. The panel/loader RPC has no session context: when the process runs from the app installation directory (or a profile) and no `cwd` config is set, project rows are suppressed and only custom/user roots are scanned, with the actual roots shown in the UI. Set the plugin `cwd` if the panel must scan a specific project.

The picker has a search box that filters by name, title, or description, shows the first line of each description, and has explicit loading / empty / failure states. Data comes from the Host RPC `skillKit/listSkills`, which reuses the same discovery contract as `skill_lint` and returns a grouped list:

```jsonc
{
  "ok": true,
  "cwd": "E:\\project",
  "skills": [{
    "name": "release-notes",
    "title": "Release Notes",
    "description": "Draft release notes from merged pull requests. Use when ...",
    "descriptionFirstLine": "Draft release notes from merged pull requests. Use when ...",
    "dir": "E:\\project\\.dsh\\skills\\release-notes",
    "path": "E:\\project\\.dsh\\skills\\release-notes\\SKILL.md",
    "root": "E:\\project\\.dsh\\skills",
    "source": "project-dsh",
    "rank": 100,
    "bodyChars": 1842,
    "flat": false
  }],
  "groups": [{ "source": "project-dsh", "path": "...", "count": 1, "exists": true, "skills": [] }],
  "roots": [],
  "errors": [],
  "truncated": false
}
```

A discovery failure is never thrown at the client: unreadable roots land in `errors`, and when no skill is usable the result is `{ "ok": false, "skills": [], "reason": "..." }` so the picker shows one readable empty state.

### What selection does

1. **Insert** — an invisible bridge registered in `conversation.input.dock` captures the standard `inputActions` props (`captureInsertion`, `insertText`, `setDraft`, `submit`, ...). Selecting a skill calls `insertText` at the caret, so the prompt is appended to the current draft and an existing draft is preserved. `submit` is never called: the user still presses send.
2. **Copy** — if the write bridge is unavailable or the session is frozen, the prompt is copied to the clipboard instead and a short status line says so.
3. **Stage** — the selected skill stays visible as a chip next to the dropdown; clicking the chip copies its prompt again, and `×` clears it.

The prompt is bilingual and includes the skill name plus its description, so the model can decide to load the skill and follow its procedure. Nothing is sent automatically and no session is started automatically. The picker is rendered only where the composer is (an active conversation, including a fresh one), not on the empty hero screen.

## Install the bundled `skill-authoring` skill

The guide ships inside the package. Copy it into a scanned root to make it available to agents:

```powershell
# per-user, available in every project
New-Item -ItemType Directory -Force "$HOME\.dsh\skills" | Out-Null
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "$HOME\.dsh\skills\skill-authoring"

# or per project (highest priority)
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "E:\project\.dsh\skills\skill-authoring"
```

Then run `skill_lint` on the copied directory, or just ask the model to use the `skill-authoring` skill. The guide points at `references/checklist.md` for a compact review list and `references/examples.md` for worked weak-versus-strong examples.

## Lint rules

Errors mean the provider drops the skill or the file cannot work. Warnings mean the skill still loads but is easier to miss or misuse. Infos are polish.

| Code | Level | Meaning |
|---|---|---|
| `FRONTMATTER_MISSING` | error | File does not start with a `---` block |
| `FRONTMATTER_UNCLOSED` | error | Frontmatter block never closes |
| `FRONTMATTER_PARSE` | error | Invalid YAML subset, duplicate key, unquoted `": "`, tabs |
| `NAME_MISSING` / `NAME_INVALID` | error | Missing name, or not lowercase kebab-case |
| `NAME_TOO_LONG` | warn | Name over 64 characters |
| `NAME_FILE_MISMATCH` | warn | Frontmatter name differs from the directory or flat file name |
| `NAME_DUPLICATE` | error | Another discovered skill uses the same name |
| `DESCRIPTION_MISSING` | error | No description |
| `DESCRIPTION_NO_TRIGGER` | warn | Says what it is about, not when to use it |
| `DESCRIPTION_TOO_SHORT` / `DESCRIPTION_TOO_LONG` | warn | Under 20 / over 500 characters (catalog truncates at 500) |
| `DESCRIPTION_WEAK_START` / `DESCRIPTION_MULTILINE` | info | Generic opening, or a description that renders poorly |
| `INVOCATION_LEGACY_KEY` | error | Legacy key the provider rejects (`disableModelInvocation`, …) |
| `INVOCATION_INVALID_BOOLEAN` | error | Value outside boolean / 1/0 / true/false/yes/no/on/off |
| `INVOCATION_MODEL_HIDDEN` | info | Skill is hidden from the model catalog |
| `METADATA_INVALID` | warn | `metadata` is not a mapping |
| `FRONTMATTER_UNKNOWN_KEY` | info | Key the provider ignores |
| `BODY_EMPTY` | error | No body |
| `BODY_TOO_SHORT` / `BODY_TOO_LONG` | warn | Under 200 / over 20,000 characters |
| `BODY_NO_HEADING` | warn | No Markdown heading |
| `BODY_UNBALANCED_FENCE` | warn | Unclosed code fence |
| `BODY_MANY_SECTIONS` / `BODY_TODO` / `BODY_ABSOLUTE_PATH` | info | Structure and portability polish |
| `PROGRESSIVE_DISCLOSURE` | info | Long body with no `references/` split |
| `RESOURCE_MISSING` | warn | `references/…`, `scripts/…`, or `assets/…` path does not exist |
| `FILE_UNREADABLE` | error | Discovery found the file but it could not be read |

The checks are pure functions in `lib/lint.js`; filesystem discovery lives in `lib/discover.js`, so every rule is unit-testable without a host.

## Configuration

`cordis.patch.yml` inserts one Host row:

| Field | Default | Meaning |
|---|---|---|
| `maxSkills` | `200` | Maximum skills one report inspects (1–500) |
| `skillRoots` | `[]` | Extra roots scanned at rank 300 |
| `cwd` | agent working directory | Base directory override |
| `dshHome` / `agentsHome` | `$DSH_HOME` / `$DSH_AGENTS_HOME` | Root overrides |

## Development

```powershell
cd E:\dsh的工作区\dsh-skill-kit
node --test
npm.cmd pack --dry-run
```

`node --test` runs 86 cases covering frontmatter parsing, lint rules, collection conflicts, discovery, target classification (ordinary directory, skill root, mixed directory, non-skill Markdown), report assembly, tool wiring, scaffold writing, the generator (English and Chinese rendering, dry run, force replacement, atomic writes, lint-clean output, default-directory sources, and the `directorySource` echo), the lint gate (errors always block, warnings only in strict mode, infos never), and the skill loader's list formatting, grouping, empty state, and failure degradation. It also pins the RPC wire contract by reflecting host parameter names against the panel's args, the installation-directory cwd fallback, resource-path normalization and post-write rollback, Unicode/space/colon resource references, truncation dropped counts, and the transient-artifact discovery skip.

## Publish

This package follows the release-kit flow: `publish.cmd -PackageDir <package> -Bump patch|minor|major`. CI publishes on `v*` tags with npm Trusted Publishing (OIDC + provenance); no npm token is stored.

## Limits

- The linter parses the YAML subset used by `SKILL.md`; unusual YAML features are reported as parse problems rather than accepted.
- Discovery mirrors the filesystem provider's one-level rule; it does not query remote skill providers.
- The generator templates a strong starting point; the spec's wording still decides whether the skill is actually useful. Review the preview.
- The panel requires DSH restart after installation (Host module generation), like every view plugin.

## License

MIT © 2026 LISHUANGXI1412
