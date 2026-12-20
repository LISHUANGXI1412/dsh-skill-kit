// Structured generation of complete, lint-clean DSH skills.
//
// `planSkillGeneration` is pure: a normalized spec becomes the exact file set
// that will be written, so the caller can preview it and lint it before anything
// touches disk. `writeGeneratedSkill` publishes that file set atomically: every
// file is written into a hidden temp directory first and the directory is then
// renamed into place, so an interrupted run never leaves a half-written skill.
//
// The generator is deliberately strict about spec text. A spec that would make
// the linter complain (placeholder markers, absolute local paths, an unclosed
// code fence) is rejected with a readable TypeError instead of silently writing
// a skill that fails its own quality gate.

import { existsSync } from 'node:fs'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { listBundleResources, resolveDshHome } from './discover.js'
import { hasTrigger, LIMITS, lintSkill, SKILL_NAME, triggerSentence } from './lint.js'
import { titleFromName } from './scaffold.js'

/** Languages the generator can render a skill body in. */
export const GENERATOR_LANGUAGES = Object.freeze(['en', 'zh'])

/** Default folder names for the two optional resource kinds. */
export const RESOURCE_DIRECTORIES = Object.freeze(['references', 'scripts'])

/** Error thrown when the target skill directory already exists and force is off. */
export class GenerateExistsError extends Error {
  constructor(skillDir) {
    super(
      `A skill already exists at ${skillDir}. Pass force: true to replace that directory atomically, or choose another name.`,
    )
    this.name = 'GenerateExistsError'
    this.code = 'SKILL_EXISTS'
    this.skillDir = skillDir
  }
}

/** Error thrown when the written bundle does not match its planned lint state. */
export class GeneratedSkillVerificationError extends Error {
  constructor(skillDir, problems) {
    const first = problems[0]
    super(
      `The skill was written to ${skillDir}, but the on-disk lint check failed` +
        (first === undefined ? '.' : ` (${first.code}: ${first.message})`),
    )
    this.name = 'GeneratedSkillVerificationError'
    this.code = 'GENERATED_SKILL_INVALID'
    this.skillDir = skillDir
    this.problems = problems
  }
}

const LABELS = Object.freeze({
  en: {
    whenToUse: 'When to use',
    procedure: 'Procedure',
    references: 'References',
    scripts: 'Scripts',
    selfCheckTitle: 'Self-check',
    intro: (title) =>
      `This skill produces ${title} and proves it with the procedure below. Work through the steps, stop at the guardrail, and treat the self-check as the definition of done.`,
    defaultWhenToUse: [
      'The user request matches the description above.',
      'The task touches the files, tools, or systems the procedure names.',
    ],
    skip: 'Skip this skill when a built-in tool or a more specific skill already covers the request.',
    guardrail:
      'Before an irreversible step (delete, publish, deploy, or change shared state), state the effect and ask for confirmation.',
    readWhen: (when) => `Read it when ${when}.`,
    referenceWhenDefault: 'the short body is not enough for the case at hand',
    scriptDefault: 'a deterministic helper the procedure can run',
    scriptNote: 'Read a script before running it; these are deterministic helpers, not installers.',
    selfCheck: [
      'The description still states what the skill produces and when to use it.',
      'Every resource named in this body exists and is described in one line.',
      'The procedure ends with a verification step that proves the result.',
      'No placeholder markers, machine-specific absolute paths, or unclosed code fences remain.',
    ],
    detailTitle: 'Detailed walkthrough',
    detailWhen: 'a step needs more context than the one-line procedure',
    detailEdge:
      'If a step fails or its output is ambiguous, stop, report the exact step, and ask for the missing input instead of guessing.',
    edgeTitle: 'Edge cases',
    walkthrough: 'Detailed walkthrough',
  },
  zh: {
    whenToUse: '何时使用',
    procedure: '步骤',
    references: '参考资料',
    scripts: '脚本',
    selfCheckTitle: '自检',
    intro: (title) =>
      `本技能产出${title}，并用下面的步骤和自检证明结果。按步骤执行，遇到护栏先停下，文末自检就是「完成」的标准。`,
    defaultWhenToUse: ['用户的请求与上面的描述一致。', '任务涉及步骤里点名的文件、工具或系统。'],
    skip: '如果内置工具或更专门的技能已经覆盖该请求，跳过本技能。',
    guardrail: '执行不可逆操作（删除、发布、部署或改动共享状态）之前，先说明影响并征求确认。',
    readWhen: (when) => `当${when}时阅读。`,
    referenceWhenDefault: '当前情况仅靠正文不够',
    scriptDefault: '步骤可以调用的确定性辅助脚本',
    scriptNote: '运行脚本前先读一遍；它们应当是确定性的辅助工具，而不是安装器。',
    selfCheck: [
      'description 仍然同时说明技能产出什么、何时使用。',
      '正文点名的每个资源文件都存在，并且用一行说明了用途。',
      '步骤的最后一步是能证明结果的验证动作。',
      '没有占位标记、机器相关的绝对路径或未闭合的代码围栏。',
    ],
    detailTitle: '详细步骤',
    detailWhen: '某一步需要比简版步骤更多的上下文',
    detailEdge: '某一步失败或输出含糊时，停下并报告具体是哪一步、缺什么输入，不要猜。',
    edgeTitle: '边界情况',
    walkthrough: '详细步骤',
  },
})

const HAZARD_MARKERS = /\b(?:TODO|TBD|FIXME)\b/
const ABSOLUTE_PATH = /(?:^|[\s(`])(?:[A-Za-z]:\\|\/(?:home|Users|root)\/)/
const RESOURCE_PATH_MENTION = /(?:^|[\s`"'([{])(?:references|scripts|assets)\//
const WINDOWS_INVALID_PATH = /[<>:"|?*\u0000-\u001f]/
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
const WEAK_START = /^(?:this skill|a skill|the skill)\s+/i
const WEAK_START_ZH = /^用于/

/**
 * Plan a complete skill file set without touching the filesystem.
 *
 * @param {{
 *   name: string,
 *   description: string,
 *   title?: string,
 *   whenToUse?: string | string[],
 *   procedure: string | string[],
 *   references?: Array<string | {path?: string, file?: string, title?: string, whenToRead?: string, content?: string}>,
 *   scripts?: Array<{path?: string, file?: string, name?: string, description?: string, content?: string}>,
 *   language?: 'en' | 'zh',
 * }} spec - the structured skill description.
 * @returns {{
 *   name: string,
 *   title: string,
 *   description: string,
 *   descriptionAdjusted: boolean,
 *   language: 'en' | 'zh',
 *   warnings: Array<{code: string, message: string}>,
 *   files: Array<{path: string, content: string}>,
 * }}
 */
export function planSkillGeneration(spec = {}) {
  const name = String(spec.name ?? '').trim()
  if (!SKILL_NAME.test(name)) {
    throw new TypeError(`Invalid skill name "${name}": use lowercase kebab-case such as "my-skill".`)
  }

  const language = normalizeLanguage(spec.language)
  const description = normalizeDescription(spec.description, name, language)
  const title = (nonEmptyString(spec.title) ?? titleFromName(name)).replace(/\s+/g, ' ').trim()
  assertLintCleanText(title, 'title')

  const procedure = normalizeLines(spec.procedure, 'procedure').filter((step) => step !== '')
  if (procedure.length === 0) {
    throw new TypeError('A non-empty "procedure" array is required; list the concrete steps a model should follow.')
  }
  for (const step of procedure) assertLintCleanText(step, 'procedure step')

  const whenToUse = normalizeLines(spec.whenToUse, 'whenToUse').filter((entry) => entry !== '')
  for (const entry of whenToUse) assertLintCleanText(entry, 'whenToUse entry')

  const references = normalizeReferences(spec.references)
  const scripts = normalizeScripts(spec.scripts)
  const warnings = []

  for (const reference of references) {
    assertLintCleanText(reference.title, `reference ${reference.path} title`)
    assertLintCleanText(reference.whenToRead, `reference ${reference.path} whenToRead`)
    assertLintCleanText(reference.content, `reference ${reference.path}`)
  }
  for (const script of scripts) {
    if (script.description !== '') assertLintCleanText(script.description, `script ${script.path} description`)
    assertLintCleanText(script.content, `script ${script.path} content`)
  }

  let files = buildFiles({ name, title, description: description.text, language, whenToUse, procedure, references, scripts })
  const skillBody = fileContent(files, 'SKILL.md')

  if (skillBody.length > LIMITS.bodyMaxLength) {
    throw new TypeError(
      `The generated body is ${skillBody.length} characters, over the ${LIMITS.bodyMaxLength} limit. Move long detail into "references" instead of the procedure.`,
    )
  }

  // A long body with no reference file is an always-loaded payload. Split one
  // automatically so the generated skill still follows progressive disclosure.
  if (skillBody.length > LIMITS.bodyProgressiveDisclosureLength && references.length === 0) {
    references.push({
      path: 'references/detail.md',
      title: LABELS[language].detailTitle,
      whenToRead: LABELS[language].detailWhen,
      content: renderDetailReference({ language, title, whenToRead: LABELS[language].detailWhen, procedure }),
    })
    warnings.push({
      code: 'REFERENCES_AUTO_SPLIT',
      message:
        'The body exceeded 4000 characters, so a references/detail.md file was added automatically to keep deep detail out of the always-loaded body.',
    })
    files = buildFiles({ name, title, description: description.text, language, whenToUse, procedure, references, scripts })
  }

  for (const file of files) {
    if (file.path.endsWith('.md')) assertBalancedFences(file.content, file.path)
  }

  return {
    name,
    title,
    description: description.text,
    descriptionAdjusted: description.adjusted,
    language,
    warnings,
    files,
  }
}

/**
 * Resolve the skills root and say where that decision came from.
 *
 * `source` is one of:
 * - `explicit` — the caller passed `directory`.
 * - `default-global` — the host only exposes the running profile or a host
 *   installation directory as its cwd, so the shared `$DSH_HOME/skills` root is
 *   used. A project target requires an explicit `directory` or a real workspace.
 * - `cwd` — a real session workspace was available, so `<cwd>/.dsh/skills` is used.
 *
 * The running DSH profile and the application installation directory are never
 * destinations.
 *
 * @param {{directory?: string, cwd?: string, dshHome?: string}} options - explicit
 *   root plus the base directory and shared DSH home.
 * @returns {Promise<{directory: string, source: 'explicit' | 'default-global' | 'cwd'}>}
 */
export async function resolveGenerateDirectoryInfo(options = {}) {
  const cwd = resolve(options.cwd || process.cwd())
  if (typeof options.directory === 'string' && options.directory.trim() !== '') {
    return { directory: resolve(cwd, options.directory.trim()), source: 'explicit' }
  }
  if (isDshProfileDirectory(cwd) || isHostInstallDirectory(cwd)) {
    const home = options.dshHome === undefined ? resolveDshHome() : resolve(options.dshHome)
    return { directory: join(home, 'skills'), source: 'default-global' }
  }
  return { directory: join(cwd, '.dsh', 'skills'), source: 'cwd' }
}

/**
 * Return whether a path looks like a DSH installation rather than a user
 * workspace. A GUI host commonly runs with its installation directory as
 * `process.cwd()`; using that as a project root would write skills into the app
 * bundle, so callers fall back to the user-global root instead.
 *
 * @param {string} path - absolute or relative path.
 * @returns {boolean}
 */
export function isHostInstallDirectory(path) {
  const resolved = resolve(String(path ?? ''))
  const normalized = resolved.replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase()
  if (normalized === '') return false
  if (/^[a-z]:$/.test(normalized)) return true
  if (/(?:^|\/)resources\/app(?:\.asar(?:\.unpacked)?)?(?:\/|$)/.test(normalized)) return true
  if (/\.asar(?:\.unpacked)?(?:\/|$)/.test(normalized)) return true
  // 官方 npm/CLI 安装：cwd 落在 @deepseek-ai/dsh 包目录里（例如从包的 lib/ 启动）。
  if (/(?:^|\/)@deepseek-ai\/dsh(?:\/|$)/.test(normalized)) return true
  try {
    const execDir = dirname(process.execPath).replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase()
    if (
      execDir !== '' &&
      (normalized === execDir ||
        normalized.startsWith(`${execDir}/`) ||
        execDir.startsWith(`${normalized}/`))
    ) {
      return true
    }
  } catch {}
  // Electron apps run from an install directory even when the host process is a
  // Node child whose execPath lives under that same directory; recognize the
  // bundle markers so a bare app root still falls back to the global root.
  try {
    if (
      existsSync(join(resolved, 'resources', 'app.asar')) ||
      existsSync(join(resolved, 'resources', 'app.asar.unpacked')) ||
      existsSync(join(resolved, 'DSH NEXT.exe'))
    ) {
      return true
    }
  } catch {}
  return false
}

/**
 * Resolve just the skills root; see resolveGenerateDirectoryInfo for the source.
 *
 * @param {{directory?: string, cwd?: string, dshHome?: string}} options - explicit
 *   root plus the base directory and shared DSH home.
 * @returns {Promise<string>}
 */
export async function resolveGenerateDirectory(options = {}) {
  const info = await resolveGenerateDirectoryInfo(options)
  return info.directory
}

function isDshProfileDirectory(path) {
  const normalized = String(path ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/g, '')
    .toLowerCase()
  const profileDir = process.env.DSH_PROFILE_DIR
  if (typeof profileDir === 'string' && profileDir.trim() !== '') {
    const normalizedProfile = resolve(profileDir).replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase()
    if (normalized === normalizedProfile) return true
  }
  return /(?:^|\/)\.dsh\/profiles\/[^/]+$/.test(normalized)
}

/**
 * Decide whether a lint report blocks writing a generated skill.
 *
 * Errors always block. Warnings block only in strict mode. Infos never block:
 * they are style suggestions and would otherwise make the generator unusable.
 *
 * @param {{summary?: {errors?: number, warnings?: number, infos?: number}} | null} lint - lint result.
 * @param {boolean} strict - when true, warnings count as blocking too.
 * @returns {boolean}
 */
export function lintBlocksWrite(lint, strict = false) {
  const summary = lint !== null && typeof lint === 'object' && lint.summary !== undefined ? lint.summary : {}
  const errors = Number(summary.errors) || 0
  const warnings = Number(summary.warnings) || 0
  if (errors > 0) return true
  return strict === true && warnings > 0
}

/**
 * A readable explanation of which level blocked a write.
 *
 * @param {{summary?: {errors?: number, warnings?: number}} | null} lint - lint result.
 * @param {boolean} strict - whether strict mode was requested.
 * @returns {string}
 */
export function lintGateMessage(lint, strict = false) {
  const summary = lint !== null && typeof lint === 'object' && lint.summary !== undefined ? lint.summary : {}
  const errors = Number(summary.errors) || 0
  const warnings = Number(summary.warnings) || 0
  if (errors > 0) {
    return `Blocked by ${errors} lint error(s); fix them and run skill_generate again.`
  }
  if (strict === true && warnings > 0) {
    return `Blocked by ${warnings} lint warning(s) because strict mode is on; fix them or retry without strict.`
  }
  return 'No blocking lint problems.'
}

/**
 * Lint a plan before it is written. The planned file list is passed as the
 * existing resource set, so a resource the body names can only resolve to a file
 * the same plan will create.
 *
 * @param {ReturnType<typeof planSkillGeneration>} plan - planned file set.
 * @param {string} skillDir - absolute skill directory the plan targets.
 * @returns {ReturnType<typeof lintSkill>}
 */
export function lintGeneratedPlan(plan, skillDir) {
  const skillFile = plan.files.find((file) => file.path === 'SKILL.md')
  return lintSkill({
    text: skillFile === undefined ? '' : skillFile.content,
    path: join(skillDir, 'SKILL.md'),
    directory: skillDir,
    existingResources: plan.files.map((file) => file.path),
  })
}

/**
 * Lint a skill that is already on disk.
 *
 * @param {string} skillDir - absolute skill directory.
 * @returns {Promise<ReturnType<typeof lintSkill>>}
 */
export async function lintGeneratedSkill(skillDir) {
  const skillFile = join(skillDir, 'SKILL.md')
  const text = await readFile(skillFile, 'utf8')
  const existingResources = await listBundleResources(skillDir)
  return lintSkill({ text, path: skillFile, directory: skillDir, existingResources })
}

/**
 * Publish a planned skill into `<directory>/<name>` atomically.
 *
 * The whole bundle is written into a hidden staging directory beside the skills
 * root, then renamed into place. With `force: true` an existing skill is moved
 * aside, replaced, and the backup removed only after the on-disk lint passes, so
 * the visible directory is never a partial write.
 *
 * @param {{
 *   directory: string,
 *   plan: ReturnType<typeof planSkillGeneration>,
 *   force?: boolean,
 * }} options - parent skills root, the plan, and the overwrite flag.
 * @returns {Promise<{skillDir: string, created: string[], replaced: boolean}>}
 */
export async function writeGeneratedSkill(options = {}) {
  const directory = resolve(options.directory)
  const plan = options.plan
  if (!plan || !Array.isArray(plan.files) || plan.files.length === 0) {
    throw new TypeError('A plan with at least one file is required.')
  }
  const force = options.force === true
  const skillDir = join(directory, plan.name)

  if (!force && (await pathExists(skillDir))) throw new GenerateExistsError(skillDir)

  await mkdir(directory, { recursive: true })
  const stamp = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  // Keep staging and backups beside the skills root, not inside it: discovery
  // scans that root directly, so a leftover stage with SKILL.md would otherwise
  // appear as a duplicate skill after an interrupted run.
  const scratch = dirname(directory)
  const tempDir = join(scratch, `.${basename(directory)}.tmp-${plan.name}-${stamp}`)
  await mkdir(tempDir, { recursive: true })

  let replaced = false
  try {
    for (const file of plan.files) {
      const target = join(tempDir, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, file.content, { encoding: 'utf8' })
    }

    const published = await publishDirectory({ directory, skillDir, tempDir, stamp, force })
    replaced = published.replaced
    try {
      const lint = await lintGeneratedSkill(skillDir)
      const blocking = lint.problems.filter(
        (problem) => problem.level === 'error' || problem.code === 'RESOURCE_MISSING',
      )
      if (blocking.length > 0) throw new GeneratedSkillVerificationError(skillDir, blocking)
    } catch (error) {
      await revertPublished(skillDir, published.backup)
      throw error
    }
    if (published.backup !== null) await rm(published.backup, { recursive: true, force: true }).catch(() => {})
    return { skillDir, created: plan.files.map((file) => join(skillDir, file.path)), replaced }
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}

async function publishDirectory({ directory, skillDir, tempDir, stamp, force }) {
  if (!(await pathExists(skillDir))) {
    try {
      await rename(tempDir, skillDir)
      return { replaced: false, backup: null }
    } catch (error) {
      if (!isDirectoryConflict(error)) throw error
      // Another writer won the race between the check and the rename.
      if (!force) throw new GenerateExistsError(skillDir)
    }
  } else if (!force) {
    throw new GenerateExistsError(skillDir)
  }

  const backup = join(dirname(directory), `.${basename(skillDir)}.old-${stamp}`)
  await rename(skillDir, backup)
  try {
    await rename(tempDir, skillDir)
  } catch (error) {
    await rename(backup, skillDir).catch(() => {})
    throw error
  }
  return { replaced: true, backup }
}

async function revertPublished(skillDir, backup) {
  await rm(skillDir, { recursive: true, force: true }).catch(() => {})
  if (backup !== null) await rename(backup, skillDir).catch(() => {})
}

function buildFiles({ name, title, description, language, whenToUse, procedure, references, scripts }) {
  const labels = LABELS[language]
  const files = [
    {
      path: 'SKILL.md',
      content: renderSkillMarkdown({ name, title, description, labels, whenToUse, procedure, references, scripts }),
    },
  ]

  for (const reference of references) {
    files.push({
      path: reference.path,
      content:
        reference.content !== ''
          ? ensureTrailingNewline(reference.content)
          : renderDetailReference({ language, title: reference.title, whenToRead: reference.whenToRead, procedure }),
    })
  }

  for (const script of scripts) {
    files.push({
      path: script.path,
      content: script.content !== '' ? ensureTrailingNewline(script.content) : renderScriptStub({ title, script }),
    })
  }

  return files
}

function renderSkillMarkdown({ name, title, description, labels, whenToUse, procedure, references, scripts }) {
  const lines = ['---', `name: ${name}`, `description: ${JSON.stringify(description)}`, '---', '', `# ${title}`, '']
  lines.push(labels.intro(title), '')

  lines.push(`## ${labels.whenToUse}`, '')
  const bullets = whenToUse.length > 0 ? whenToUse : labels.defaultWhenToUse
  for (const bullet of bullets) lines.push(`- ${bullet.replace(/\n/g, '\n  ')}`)
  lines.push(`- ${labels.skip}`, '')

  lines.push(`## ${labels.procedure}`, '')
  procedure.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.replace(/\n/g, '\n   ')}`)
  })
  lines.push('', labels.guardrail, '')

  if (references.length > 0) {
    lines.push(`## ${labels.references}`, '')
    for (const reference of references) {
      lines.push(`- \`${reference.path}\` — ${reference.title}. ${labels.readWhen(reference.whenToRead)}`)
    }
    lines.push('')
  }

  if (scripts.length > 0) {
    lines.push(`## ${labels.scripts}`, '')
    for (const script of scripts) {
      const description = script.description !== '' ? script.description : labels.scriptDefault
      lines.push(`- \`${script.path}\` — ${description}`)
    }
    lines.push('', labels.scriptNote, '')
  }

  lines.push(`## ${labels.selfCheckTitle}`, '')
  for (const item of labels.selfCheck) lines.push(`- [ ] ${item}`)
  lines.push('')

  return lines.join('\n')
}

function renderDetailReference({ language, title, whenToRead, procedure }) {
  const labels = LABELS[language]
  const when = whenToRead === '' ? labels.referenceWhenDefault : whenToRead
  const lines = [`# ${title}`, '', labels.readWhen(when), '']

  lines.push(`## ${labels.walkthrough}`, '')
  procedure.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.replace(/\n/g, '\n   ')}`)
  })
  lines.push('')

  lines.push(`## ${labels.edgeTitle}`, '', `- ${labels.detailEdge}`, '')

  return lines.join('\n')
}

function renderScriptStub({ title, script }) {
  const purpose = script.description !== '' ? script.description : `${title} helper`
  return [
    '#!/usr/bin/env node',
    `// ${purpose}.`,
    '// Keep this script argument-driven, deterministic, and safe to run twice.',
    "console.log('replace this helper with the real implementation')",
    '',
  ].join('\n')
}

function normalizeReferences(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new TypeError('"references" must be an array of file specs or strings.')
  const seen = new Set()
  return value.map((entry, index) => {
    if (typeof entry === 'string') {
      const title = entry.trim()
      if (title === '') throw new TypeError('A reference string must be a non-empty title.')
      const path = `references/${slug(title) || `reference-${index + 1}`}.md`
      assertUniqueResource(path, seen)
      return { path, title, whenToRead: '', content: '' }
    }
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new TypeError('Each reference must be a string title or an object such as {path, title, whenToRead, content}.')
    }
    const rawPath = firstString(entry.path, entry.file, entry.name)
    const title = nonEmptyString(entry.title) ?? (rawPath === null ? `Reference ${index + 1}` : titleFromName(stripExtension(baseName(rawPath))))
    const path = normalizeResourcePath(rawPath, 'references', 'md', title, index)
    assertUniqueResource(path, seen)
    const whenToRead = nonEmptyString(entry.whenToRead) ?? ''
    if (RESOURCE_PATH_MENTION.test(whenToRead)) {
      throw new TypeError(
        `The reference "${path}" whenToRead contains a bundle path; describe when to read it instead, because SKILL.md already renders the path.`,
      )
    }
    return {
      path,
      title,
      whenToRead,
      content: typeof entry.content === 'string' ? entry.content.trim() : '',
    }
  })
}

function normalizeScripts(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new TypeError('"scripts" must be an array of objects.')
  const seen = new Set()
  return value.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new TypeError('Each script must be an object such as {path, description, content}.')
    }
    const rawPath = firstString(entry.path, entry.file, entry.name)
    const path = normalizeResourcePath(rawPath, 'scripts', 'mjs', `script-${index + 1}`, index)
    assertUniqueResource(path, seen)
    return {
      path,
      description: nonEmptyString(entry.description) ?? '',
      content: typeof entry.content === 'string' ? entry.content.trim() : '',
    }
  })
}

function normalizeResourcePath(rawPath, folder, extension, fallback, index) {
  const raw = String(rawPath ?? '').trim().replace(/\\/g, '/')
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    throw new TypeError(`Resource path "${raw}" must be relative and stay inside the skill directory.`)
  }

  const fallbackName = `${slug(fallback) || `${folder.slice(0, -1)}-${index + 1}`}.${extension}`
  const segments = []
  for (const segment of raw.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      throw new TypeError(`Resource path "${raw}" must be relative and stay inside the skill directory.`)
    }
    if (WINDOWS_INVALID_PATH.test(segment)) {
      throw new TypeError(
        `Resource path "${raw}" contains a character Windows cannot store ("${segment}"); use letters, digits, spaces, dots, dashes, and underscores.`,
      )
    }
    if (/[ .]$/.test(segment)) {
      throw new TypeError(`Resource path "${raw}" has a segment with a trailing space or dot, which Windows trims.`)
    }
    if (WINDOWS_RESERVED_NAME.test(segment)) {
      throw new TypeError(`Resource path "${raw}" uses the Windows reserved name "${segment}".`)
    }
    segments.push(segment)
  }

  const tail = segments[0] === folder ? segments.slice(1) : segments
  if (tail.length === 0) tail.push(fallbackName)
  let path = [folder, ...tail].join('/')
  if (!/\.[A-Za-z0-9]+$/.test(path)) path = `${path}.${extension}`
  return path
}

function assertUniqueResource(path, seen) {
  if (seen.has(path)) throw new TypeError(`Two resources use the same path "${path}"; each file must be unique.`)
  seen.add(path)
}

function normalizeDescription(raw, name, language) {
  const collapsed = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (collapsed === '') throw new TypeError('A non-empty description is required.')

  let text = collapsed
  let adjusted = false
  if (WEAK_START.test(text)) {
    const rest = text.replace(WEAK_START, '')
    text = rest.charAt(0).toUpperCase() + rest.slice(1)
    adjusted = true
  } else if (WEAK_START_ZH.test(text)) {
    text = text.replace(WEAK_START_ZH, '')
    adjusted = true
  }

  if (!hasTrigger(text)) {
    const title = titleFromName(name)
    const sentence =
      language === 'zh'
        ? `当用户需要完成“${title}”这类任务或相关流程时使用。`
        : triggerSentence(name)
    text = `${text.replace(/[.。\s]+$/, '')}. ${sentence}`
    adjusted = true
  }

  if (text.length < LIMITS.descriptionMinLength) {
    throw new TypeError(
      `The description is only ${text.length} characters; use at least ${LIMITS.descriptionMinLength} so it can state both the outcome and the trigger.`,
    )
  }
  if (text.length > LIMITS.descriptionMaxLength) {
    throw new TypeError(
      `The description is ${text.length} characters, over the ${LIMITS.descriptionMaxLength}-character catalog cap; move detail into the body or references.`,
    )
  }
  assertLintCleanText(text, 'description')
  return { text, adjusted }
}

function normalizeLines(value, field) {
  if (value === undefined || value === null) return []
  const items = Array.isArray(value) ? value : [value]
  return items.map((entry) => {
    if (typeof entry !== 'string') throw new TypeError(`Each "${field}" entry must be a string.`)
    return entry
      .trim()
      .replace(/^(?:[-*]|\d+[.)])\s+/, '')
      .trim()
  })
}

function normalizeLanguage(value) {
  const text = String(value ?? 'en').trim().toLowerCase()
  if (text.startsWith('zh') || text === 'cn' || text === '中文' || text === 'chinese') return 'zh'
  if (text === 'en' || text === 'en-us' || text === 'english' || text === '') return 'en'
  throw new TypeError(`Unsupported language "${value}"; use "en" or "zh".`)
}

function assertLintCleanText(value, field) {
  const text = String(value ?? '')
  if (HAZARD_MARKERS.test(text)) {
    throw new TypeError(`The ${field} contains a placeholder marker (TODO/TBD/FIXME); replace it with real content first.`)
  }
  if (ABSOLUTE_PATH.test(text)) {
    throw new TypeError(`The ${field} contains an absolute local path, which breaks on another machine; use a workspace-relative path.`)
  }
}

function assertBalancedFences(text, path) {
  const fences = (String(text).match(/^\s*```/gm) ?? []).length
  if (fences % 2 !== 0) {
    throw new TypeError(`The generated ${path} opens a code fence without closing it; balance every \`\`\` block.`)
  }
}

function fileContent(files, path) {
  const file = files.find((entry) => entry.path === path)
  if (file === undefined) throw new Error(`Generated file set is missing ${path}.`)
  return file.content
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

function baseName(path) {
  const parts = String(path).replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] ?? ''
}

function stripExtension(name) {
  return String(name).replace(/\.[A-Za-z0-9]+$/, '')
}

function slug(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
}

function ensureTrailingNewline(text) {
  return String(text).endsWith('\n') ? String(text) : `${text}\n`
}

async function pathExists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

function isDirectoryConflict(error) {
  return error !== null && typeof error === 'object' && (error.code === 'EEXIST' || error.code === 'ENOTEMPTY' || error.code === 'EPERM')
}
