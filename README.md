# dsh-skill-kit

English | [中文](README.zh-CN.md)

Lint, scaffold, and review **DeepSeek Harness skills** (`SKILL.md`). A skill is only as useful as its description and structure: the model sees `name` and `description` in the catalog, decides whether the task matches, and only then loads the body. `dsh-skill-kit` checks that contract and generates a skeleton that already respects it.

- **`skill_lint`** — one skill, one root, or every discovered skill, with `error` / `warn` / `info` problems and a concrete fix hint for each.
- **`skill_scaffold`** — a lint-clean bundle at `<directory>/<name>/SKILL.md`, with optional `references/` and `scripts/`. It refuses to overwrite an existing skill.
- **Skills panel** — a `conversation.view` tab listing discovered skills with their lint summary; click a row to see every problem and hint.
- **Bundled skill** — `skills/skill-authoring/SKILL.md`, a ready-to-install guide to writing high-quality skills.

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
  "summary": { "errors": 0, "warnings": 1, "infos": 0, "total": 1 },
  "checked": 1
}
```

### `skill_scaffold`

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

If the description has no trigger sentence, the scaffold appends one (`Use when the user asks about <Name> ...`) and reports `descriptionAdjusted: true`.

## Skills panel

The Web client half registers a `conversation.view` tab ("Skills" / "技能"). It calls `skillLint/snapshot` and re-discovers and re-lints on every refresh, so it never shows a stale catalog. Rows show the skill name, path, source, issue counts, and description; click a row to expand every problem with its hint. If the Host half is not loaded yet, the panel shows an explicit restart hint instead of a raw transport error.

## Install the bundled `skill-authoring` skill

The guide ships inside the package. Copy it into a scanned root to make it available to agents:

```powershell
# per-user, available in every project
New-Item -ItemType Directory -Force "$HOME\.dsh\skills" | Out-Null
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "$HOME\.dsh\skills\skill-authoring"

# or per project (highest priority)
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "E:\project\.dsh\skills\skill-authoring"
```

Then run `skill_lint` on the copied directory, or just ask the model to use the `skill-authoring` skill.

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

`node --test` runs 41 cases across frontmatter parsing, lint rules, collection conflicts, discovery, report assembly, tool wiring, and scaffold writing.

## Publish

This package follows the release-kit flow: `publish.cmd -PackageDir <package> -Bump patch|minor|major`. CI publishes on `v*` tags with npm Trusted Publishing (OIDC + provenance); no npm token is stored.

## Limits

- The linter parses the YAML subset used by `SKILL.md`; unusual YAML features are reported as parse problems rather than accepted.
- Discovery mirrors the filesystem provider's one-level rule; it does not query remote skill providers.
- The panel requires DSH restart after installation (Host module generation), like every view plugin.

## License

MIT © 2026 LISHUANGXI1412
