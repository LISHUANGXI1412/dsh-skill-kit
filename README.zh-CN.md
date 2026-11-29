# dsh-skill-kit

[English](README.md) | 中文

检查、生成并审阅 **DeepSeek Harness 技能**（`SKILL.md`）。技能好不好用，取决于 description 和正文结构：模型在目录里只看得到 `name` 和 `description`，判断任务是否匹配后才加载正文。`dsh-skill-kit` 检查这套约定，并生成已经符合它的骨架。

- **`skill_lint`** —— 可检查单个技能、单个根目录或全部已发现技能，输出 `error` / `warn` / `info` 三级问题，每条都带具体修复建议。
- **`skill_scaffold`** —— 在 `<directory>/<name>/SKILL.md` 生成 lint 干净的骨架，可选 `references/` 与 `scripts/`；已存在的技能拒绝覆盖。
- **技能面板** —— `conversation.view` 标签页列出已发现的技能与 lint 摘要，点击行展开全部问题与建议。
- **随包技能** —— `skills/skill-authoring/SKILL.md`，一份可直接安装的「如何写出高质量技能」指南。

## 安装

用 `plugin_manager` 从本地目录安装（`action=install_bundle`，target 传包目录）。不要手改 profile 的 `package.json` / `cordis.patch.yml`。

使用面板时，`@deepseek-ai/dsh-typert-protocol` 必须装在**本包目录内**：宿主是按包的真实路径解析 import 的，不会从 profile 找。

```powershell
$env:HTTP_PROXY='http://127.0.0.1:7897'; $env:HTTPS_PROXY='http://127.0.0.1:7897'
cd E:\dsh的工作区\dsh-skill-kit
npm.cmd install --no-save @deepseek-ai/dsh-typert-protocol@0.2.1-rc.2
```

安装后重启一次 DSH，宿主半边与面板都会就位。若缺 typert 依赖，两个工具仍可用，只是没有面板。

## 工具

### `skill_lint`

```jsonc
{
  "target": "C:\\path\\to\\my-skill",  // 可选：SKILL.md、技能目录、或技能根目录
  "cwd": "E:\\project",                 // 可选：相对路径与 .git 项目根解析基准
  "maxSkills": 200                      // 可选：1-500
}
```

省略 `target` 时扫描默认根目录下的全部技能：

| 优先级 | 来源 | 路径 |
|---|---|---|
| 100 | `project-dsh` | `<项目>/.dsh/skills` |
| 200 | `project-agents` | `<项目>/.agents/skills` |
| 300 | `custom` | 插件 `skillRoots` |
| 400 | `user-dsh` | `$DSH_HOME/skills` |
| 500 | `user-agents` | `~/.agents/skills` |

项目根是最近的含 `.git` 祖先目录。发现只扫一层：`<root>/<name>/SKILL.md` 或 `<root>/<name>.md`；嵌套的 `**/SKILL.md` 不会被发现。

返回 JSON，包含 `roots`、每个技能的 `problems` 与 `summary`、重名冲突 `duplicates` 和总数汇总。

### `skill_scaffold`

```jsonc
{
  "name": "release-notes",
  "description": "根据已合并的 PR 生成发布说明。当用户要求发布说明或变更日志时使用。",
  "directory": "E:\\project\\.dsh\\skills", // 可选，默认 <项目>/.dsh/skills
  "withReferences": true,                    // 默认 true
  "withScripts": false                       // 默认 false
}
```

生成 `<directory>/<name>/SKILL.md`（以及可选的 `references/example.md`、`scripts/example.mjs`），返回创建的文件清单和 lint 摘要。目录已存在时返回 `{ ok: false, error: { code: "SKILL_EXISTS" } }`，不写入任何文件。

description 若缺少「何时使用」触发句，scaffold 会自动补一句并把 `descriptionAdjusted` 置为 `true`。

## 技能面板

Web 客户端注册 `conversation.view` 标签页（「技能」/「Skills」）。每次刷新都重新发现并 lint（`skillLint/snapshot`），不会显示过期目录。表格列出名称、路径、来源、问题计数与描述；点击行展开全部问题与修复建议。宿主半边未加载时，面板显示「重启一次 DSH」的明确提示，而不是裸传输错误。

## 安装随包的 `skill-authoring` 技能

把包内的指南复制到任意被扫描的根目录即可：

```powershell
# 用户级：所有项目可用
New-Item -ItemType Directory -Force "$HOME\.dsh\skills" | Out-Null
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "$HOME\.dsh\skills\skill-authoring"

# 或项目级（优先级最高）
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "E:\project\.dsh\skills\skill-authoring"
```

复制后对新目录跑一次 `skill_lint`，或直接让模型使用 `skill-authoring` 技能。

## Lint 规则

error 表示提供方会丢弃该技能或文件无法工作；warn 表示技能仍能加载，但更容易被忽略或误用；info 是打磨项。

| 代码 | 级别 | 含义 |
|---|---|---|
| `FRONTMATTER_MISSING` | error | 文件不是以 `---` 开头 |
| `FRONTMATTER_UNCLOSED` | error | frontmatter 没有闭合 |
| `FRONTMATTER_PARSE` | error | YAML 子集解析失败、重复 key、未加引号的 `": "`、Tab |
| `NAME_MISSING` / `NAME_INVALID` | error | 缺 name，或不是小写 kebab-case |
| `NAME_TOO_LONG` | warn | 名称超过 64 字符 |
| `NAME_FILE_MISMATCH` | warn | frontmatter name 与目录名/文件名不一致 |
| `NAME_DUPLICATE` | error | 另一个已发现技能同名 |
| `DESCRIPTION_MISSING` | error | 缺 description |
| `DESCRIPTION_NO_TRIGGER` | warn | 只说了「是什么」，没说「何时用」 |
| `DESCRIPTION_TOO_SHORT` / `DESCRIPTION_TOO_LONG` | warn | 少于 20 / 多于 500 字符（目录会截断到 500） |
| `DESCRIPTION_WEAK_START` / `DESCRIPTION_MULTILINE` | info | 泛泛开头，或换行导致目录显示不佳 |
| `INVOCATION_LEGACY_KEY` | error | 提供方拒绝的旧 key（`disableModelInvocation` 等） |
| `INVOCATION_INVALID_BOOLEAN` | error | 取值不是 boolean / 1/0 / true/false/yes/no/on/off |
| `INVOCATION_MODEL_HIDDEN` | info | 技能对模型目录隐藏 |
| `METADATA_INVALID` | warn | `metadata` 不是映射 |
| `FRONTMATTER_UNKNOWN_KEY` | info | 提供方不会读取的 key |
| `BODY_EMPTY` | error | 正文为空 |
| `BODY_TOO_SHORT` / `BODY_TOO_LONG` | warn | 少于 200 / 多于 20000 字符 |
| `BODY_NO_HEADING` | warn | 没有 Markdown 标题 |
| `BODY_UNBALANCED_FENCE` | warn | 代码围栏未闭合 |
| `BODY_MANY_SECTIONS` / `BODY_TODO` / `BODY_ABSOLUTE_PATH` | info | 结构与可移植性打磨 |
| `PROGRESSIVE_DISCLOSURE` | info | 正文很长却没有拆分到 `references/` |
| `RESOURCE_MISSING` | warn | `references/…`、`scripts/…`、`assets/…` 路径不存在 |
| `FILE_UNREADABLE` | error | 发现了文件但读取失败 |

规则全部是 `lib/lint.js` 里的纯函数，文件系统发现位于 `lib/discover.js`，因此不依赖宿主即可单元测试。

## 配置

`cordis.patch.yml` 插入一个 Host 行：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `maxSkills` | `200` | 单次报告检查的技能上限（1–500） |
| `skillRoots` | `[]` | 额外扫描根，排在优先级 300 |
| `cwd` | agent 工作目录 | 基准目录覆盖 |
| `dshHome` / `agentsHome` | `$DSH_HOME` / `$DSH_AGENTS_HOME` | 根目录覆盖 |

## 开发

```powershell
cd E:\dsh的工作区\dsh-skill-kit
node --test
npm.cmd pack --dry-run
```

`node --test` 共 41 个用例，覆盖 frontmatter 解析、lint 规则、跨技能重名、发现、报告组装、工具接线与 scaffold 写盘。

## 发布

遵循 release-kit 流程：`publish.cmd -PackageDir <包目录> -Bump patch|minor|major`。CI 在 `v*` tag 上用 npm Trusted Publishing（OIDC + provenance）发布，不保存 npm token。

## 限制

- linter 解析的是 `SKILL.md` 用到的 YAML 子集；非常规 YAML 会作为解析问题报告，而不是被接受。
- 发现逻辑镜像文件系统提供方的一层规则，不查询远程技能提供方。
- 面板与所有 view 插件一样，安装后需要重启 DSH（Host 模块代际）。

## 许可

MIT © 2026 LISHUANGXI1412
