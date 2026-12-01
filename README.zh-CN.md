# dsh-skill-kit

[English](README.md) | 中文

**生成高质量的 DeepSeek Harness 技能**，再做检查和审阅。技能好不好用，取决于 description 和正文结构：模型在目录里只看得到 `name` 和 `description`，判断任务是否匹配后才加载正文。`dsh-skill-kit` 把结构化 spec 变成完整、符合这套约定的技能包，并把严格的 linter 作为质量闸门。

- **`skill_generate`** —— 主力工具。接收 `name`、带触发词的 `description`、`whenToUse`、`procedure` 步骤数组、可选的 `references` / `scripts`、正文语言（`en` / `zh`）以及 lint 闸门模式（`strict`，默认关闭），生成完整、lint 零问题的技能目录。默认试运行；`confirm: true` 才原子落盘；目标已存在时除非 `force: true` 否则拒绝覆盖。
- **`skill_lint`** —— 可检查单个技能、单个根目录或全部已发现技能，输出 `error` / `warn` / `info` 三级问题，每条都带具体修复建议。
- **`skill_scaffold`**（已废弃）—— 只需要空骨架时，在 `<directory>/<name>/SKILL.md` 生成最小结构。仅为兼容保留；有实际内容请用 `skill_generate`。
- **技能面板** —— `conversation.view` 标签页分为两区：生成器（spec → 预览文件与 lint → 写入）和已发现技能列表；展开行里有「加载到新会话」入口。
- **新会话技能加载器** —— 输入框左侧（`conversation.input.left`）的技能下拉框，支持搜索并按根目录分组。选中技能会把加载提示词插入草稿，绝不自动发送；输入框无法写入时退化为复制提示词到剪贴板。
- **随包技能** —— `skills/skill-authoring/SKILL.md`，一份可直接安装的「如何设计高质量技能」指南（附 `references/checklist.md` 与 `references/examples.md`）。

## 为什么以生成为主

让提供方接受一个 `SKILL.md` 很容易，做出一个好技能很难：description 要能被正确路由，正文要是决策地图而不是手册，参考资料只在需要时加载，最后还要有能证明结果的验证步骤。从零手写容易漏项，所以 `skill_generate` 把这些选择固化进模板，拒绝占位式输入，并拒绝写出仍含 lint error 的技能（可选 strict 把 warning 也纳入闸门）。

## 安装

用 `plugin_manager` 从本地目录安装（`action=install_bundle`，target 传包目录）。不要手改 profile 的 `package.json` / `cordis.patch.yml`。

使用面板时，`@deepseek-ai/dsh-typert-protocol` 必须装在**本包目录内**：宿主是按包的真实路径解析 import 的，不会从 profile 找。

```powershell
$env:HTTP_PROXY='http://127.0.0.1:7897'; $env:HTTPS_PROXY='http://127.0.0.1:7897'
cd E:\dsh的工作区\dsh-skill-kit
npm.cmd install --no-save @deepseek-ai/dsh-typert-protocol@0.2.1-rc.2
```

安装后重启一次 DSH，宿主半边与面板都会就位。若缺 typert 依赖，三个工具仍可用，只是没有面板。

## 工具

### `skill_generate`

```jsonc
{
  "name": "release-notes",
  "description": "根据已合并的 PR 生成发布说明。当用户要求发布说明或变更日志时使用。",
  "whenToUse": ["用户要求变更日志或发布公告。"],
  "procedure": [
    "收集上一个发布标签之后的合并 PR。",
    "按变更类型分组，删掉仅内部可见的条目。",
    "写出说明，并核对每个条目都链接到真实 PR。"
  ],
  "references": [
    {
      "path": "references/policy.md",           // 可选，必须在 references/ 下
      "title": "发布说明规范",
      "whenToRead": "仓库自定义了变更类别",
      "content": "..."                          // 可选；省略则根据步骤生成详细走查
    }
  ],
  "scripts": [
    {
      "path": "scripts/collect.mjs",            // 可选，必须在 scripts/ 下
      "description": "列出某个标签之后的合并 PR。",
      "content": "..."                          // 可选；省略则生成安全占位脚本
    }
  ],
  "language": "zh",                             // "en" | "zh"
  "directory": "E:\\project\\.dsh\\skills",     // 可选；默认 <工作区>/.dsh/skills，没有工作区时退回 $DSH_HOME/skills
  "confirm": false,                             // 默认 false = 试运行，不写盘
  "force": false,                               // 覆盖已有技能时使用，原子替换
  "strict": false                               // false：只有 error 阻止写入；true：warning 也阻止
}
```

生成器的保证：

- **默认目录取决于调用方**：确实拿到会话工作区时写入 `<工作区>/.dsh/skills`（`directorySource: "cwd"`）；宿主只暴露 profile 或安装目录时（Web 面板没有会话工作区），回退到共享的 `$DSH_HOME/skills`（`directorySource: "default-global"`），因此绝不会写进 `~/.dsh/profiles/<name>` 或应用安装目录。也可以显式传 `directory`（例如 `<项目>/.dsh/skills`，`directorySource: "explicit"`）。
- `name` 校验为小写 kebab-case；技能目录固定为 `<directory>/<name>`，目录名与 frontmatter name 永远一致。
- `description` 缺少触发句时自动补一句；「This skill ...」「用于 ...」这类弱开头会被改写成任务开头；超过目录 500 字符上限会直接拒绝，而不是悄悄截断。
- 正文包含目的段、「何时使用」、编号步骤、护栏、参考/脚本指针与自检清单；中英文小节标题都支持。
- 资源路径会先规范化（`references//notes/./policy.md` 变成 `references/notes/policy.md`）；Windows 歧义字符（`: ? * " < > |`）、保留设备名、尾随点/空格会在写盘前拒绝。正文点名的每个资源都在同一次生成中写出，写盘后还会从磁盘重新 lint；若磁盘上出现 `RESOURCE_MISSING`，整次写入回滚，而不是报告成功。
- 正文超过约 4000 字符且没有 references 时，自动拆分出 `references/detail.md`。
- 所有用户可写字段（title、description、何时使用、步骤、reference 的 title/whenToRead/content、script 的 description/content）都会检查占位标记与本机绝对路径；`whenToRead` 里若写了 bundle 路径会直接拒绝，因为 SKILL.md 已经渲染该路径。未闭合代码围栏也会给出可读错误。
- 生成结果写入前会过 lint 闸门：默认只有 **error** 阻止写入，warning 与 info 会完整返回但不阻止；`strict: true` 时 warning 也阻止，info 永远不阻止。被拦截时返回 `{ ok: false, error: { code: "LINT_FAILED", message, blockedBy: { errors, warnings, infos } }, lint }`，且不写任何文件。

返回 JSON：`files`（含完整内容）、`lint`（`summary` + `problems`）、`dryRun`、`directory`、`directorySource`、`skillDir`；真正写入时还有 `created`、`replaced` 和从磁盘重新 lint 的结果。

落盘是原子的：先把整个包写进技能根**旁边**的隐藏暂存目录（不放进技能根，避免 discovery 看到半成品），再重命名到目标位置；`force: true` 时先移走旧目录、替换、从磁盘复查，最后才删除备份；复查失败会删除新目录并恢复备份。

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

当 `target` 指向普通目录时，只有 `*/SKILL.md` 目录包算技能。散装 `*.md` 只有在技能根语境下才算散装技能：目录名是 `skills`，或路径位于 `.dsh/skills` / `.agents/skills` / `$DSH_HOME/skills` 之下。其它 Markdown（`AGENTS.md`、`HANDOFF.md`、计划文件，以及技能根之外的直接文件 target）会被跳过，并只在结果里汇总一条 info（`SKIPPED_NON_SKILL_MARKDOWN`，「Skipped N non-skill Markdown file(s)」），数量在 `skipped` 字段里；它们不会再产生 `FRONTMATTER_MISSING` 假 error。

返回 JSON，包含 `roots`、每个技能的 `problems` 与 `summary`、重名冲突 `duplicates` 和总数汇总。

### `skill_scaffold`（已废弃）

> **已废弃** —— 请优先使用 [`skill_generate`](#skill_generate)，它会从 spec 生成完整、lint 零问题的技能。本工具仅为兼容「只想要空结构」的旧调用而保留。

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

需要真实内容请用 `skill_generate`；这个已废弃的工具只服务「先给我一个空结构」的场景。

## 技能面板

Web 客户端注册 `conversation.view` 标签页（「技能」/「Skills」），分为两区：

1. **生成** —— 表单填写名称、描述、何时使用（每行一条）、步骤（每行一步）、语言、技能根目录、是否附带 `references/example.md`，以及严格模式开关。预览调用 `skillLint/generatePreview`，展示将写入的每个文件及其 lint 结果；写入会先弹确认框（列出技能目录、每个文件路径与文件数量），确认后才带 `confirm: true` 调用 `skillLint/generateWrite`，它再跑一次 lint 闸门后原子落盘，并刷新下方技能列表。取消确认框不会发出任何请求。
2. **已有技能** —— 调用 `skillLint/snapshot`，每次刷新都重新发现并 lint，不会显示过期目录。点击行展开全部问题与修复建议；展开区里的「加载到新会话」会把技能芯片暂存到输入区加载器，并复制加载提示词，不会自动发送。

宿主半边未加载时，面板显示「重启一次 DSH」的明确提示，而不是裸传输错误。

## 新会话技能加载器

输入框会获得一个「技能」下拉框，来自 list 槽位 `conversation.input.left`（在附件按钮旁）。它按根目录分组列出所有可发现的技能：

| 分组 | 根目录 | 优先级 |
|---|---|---|
| 项目 · `.dsh/skills` | `<项目>/.dsh/skills` | 100 |
| 项目 · `.agents/skills` | `<项目>/.agents/skills` | 200 |
| 自定义技能根目录 | 插件 `skillRoots` | 300 |
| 用户 · `$DSH_HOME/skills` | `$DSH_HOME/skills` | 400 |
| 用户 · `~/.agents/skills` | `~/.agents/skills` | 500 |

宿主工具扫描的是 agent 的工作区；面板/加载器的 RPC 没有会话上下文。当进程从应用安装目录（或 profile）启动、且没有配置插件 `cwd` 时，会隐藏项目根目录，只扫描自定义/用户根目录，并在界面里显示「实际扫描」的路径。需要面板扫描某个项目时，请设置插件 `cwd`。

下拉框带搜索（按名称、标题、描述过滤），显示每项描述首行，并有明确的加载中 / 空 / 失败状态。数据来自宿主 RPC `skillKit/listSkills`，它复用与 `skill_lint` 相同的发现逻辑并返回分组列表：

```jsonc
{
  "ok": true,
  "cwd": "E:\\project",
  "skills": [{
    "name": "release-notes",
    "title": "Release Notes",
    "description": "根据已合并的 PR 生成发布说明。当用户要求发布说明时使用。",
    "descriptionFirstLine": "根据已合并的 PR 生成发布说明。当用户要求发布说明时使用。",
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

发现失败不会抛到客户端：不可读的根目录进入 `errors`；完全没有可用技能时返回 `{ "ok": false, "skills": [], "reason": "..." }`，下拉框只需显示一个可读的空状态。

### 选择技能后发生什么

1. **插入** —— 在 `conversation.input.dock` 注册一个隐形桥接组件，拿到标准 `inputActions` props（`captureInsertion`、`insertText`、`setDraft`、`submit` 等）。选择技能时调用 `insertText` 在光标处追加提示词，已有草稿会保留。**绝不调用 `submit`**：仍然由用户按发送。
2. **复制** —— 写入桥接不可用或当前会话已冻结时，改为把提示词复制到剪贴板，并显示一行状态说明。
3. **暂存** —— 选中的技能会以芯片形式留在下拉框旁；点击芯片可再次复制提示词，`×` 清除选择。

提示词中英双语，包含技能名与描述，便于模型决定加载该技能并按步骤执行。不会自动发消息，也不会自动开始会话。加载器只渲染在输入框存在的界面（包括新建的会话），不会出现在没有会话的 hero 空状态页。

## 安装随包的 `skill-authoring` 技能

把包内的指南复制到任意被扫描的根目录即可：

```powershell
# 用户级：所有项目可用
New-Item -ItemType Directory -Force "$HOME\.dsh\skills" | Out-Null
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "$HOME\.dsh\skills\skill-authoring"

# 或项目级（优先级最高）
Copy-Item -Recurse -Force "E:\dsh的工作区\dsh-skill-kit\skills\skill-authoring" "E:\project\.dsh\skills\skill-authoring"
```

复制后对新目录跑一次 `skill_lint`，或直接让模型使用 `skill-authoring` 技能。指南里 `references/checklist.md` 是精简审查清单，`references/examples.md` 是弱/强描述与参考文件的对照示例。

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

`node --test` 共 86 个用例，覆盖 frontmatter 解析、lint 规则、跨技能重名、发现、target 分类（普通目录、技能根、混合目录、非技能 Markdown）、报告组装、工具接线、scaffold 写盘、生成器（中英文渲染、试运行、force 替换、原子写入、lint 零问题、默认目录来源与 `directorySource` 回显）、lint 闸门（error 永远阻止、warning 仅严格模式阻止、info 永不阻止），以及技能加载器的列表格式化、分组、空状态与失败降级。另含 RPC wire 契约反射、安装目录 cwd 回退、资源路径规范化与写后回滚、Unicode/空格/冒号资源引用、截断丢弃计数、临时产物发现跳过等回归用例。

## 发布

遵循 release-kit 流程：`publish.cmd -PackageDir <包目录> -Bump patch|minor|major`。CI 在 `v*` tag 上用 npm Trusted Publishing（OIDC + provenance）发布，不保存 npm token。

## 限制

- linter 解析的是 `SKILL.md` 用到的 YAML 子集；非常规 YAML 会作为解析问题报告，而不是被接受。
- 发现逻辑镜像文件系统提供方的一层规则，不查询远程技能提供方。
- 生成器给出高质量起点，但 spec 的措辞仍决定技能是否好用；请认真看预览。
- 面板与所有 view 插件一样，安装后需要重启 DSH（Host 模块代际）。

## 许可

MIT © 2026 LISHUANGXI1412
