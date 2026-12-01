// Pure lint rules for DSH skills.
//
// A skill is either a directory bundle `<root>/<name>/SKILL.md` or a flat
// `<root>/<name>.md`. The provider requires a valid `name` (kebab-case) and a
// non-empty `description`; everything else here is quality guidance that keeps a
// skill discoverable, cheap in context, and honest about when it applies.
//
// Rules are pure functions over text plus optional metadata. Filesystem work
// (discovery, resource existence) belongs to lib/discover.js and is injected, so
// every rule is directly unit-testable.

import { basename } from 'node:path'
import { KNOWN_FRONTMATTER_KEYS, parseDocument } from './frontmatter.js'

/** The provider's public skill-name grammar. */
export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Thresholds chosen from the provider contract and catalog behavior. */
export const LIMITS = Object.freeze({
  nameMaxLength: 64,
  descriptionMinLength: 20,
  descriptionMaxLength: 500,
  bodyMinLength: 200,
  bodyMaxLength: 20000,
  bodyMaxSections: 10,
  bodyProgressiveDisclosureLength: 4000,
})

/** Legacy invocation keys the provider rejects outright. */
export const LEGACY_INVOCATION_KEYS = Object.freeze({
  disableModelInvocation: 'disable-model-invocation',
  modelInvocable: 'disable-model-invocation',
  userInvocable: 'user-invocable',
})

/** Canonical invocation keys. */
export const INVOCATION_KEYS = Object.freeze(['disable-model-invocation', 'user-invocable'])

export const LEVELS = Object.freeze(['error', 'warn', 'info'])

// Descriptions must say both what the skill does and when to reach for it. These
// patterns accept the phrasings good catalogs converge on, in English and
// Chinese, and deliberately reject generic "about X" prose.
const TRIGGER_PATTERNS = [
  /\buse (?:this skill |this |it )?when\b/i,
  /\buse (?:this skill |it )?(?:for|before|to)\b/i,
  /\bwhen (?:the user|you|a task|working|writing|reviewing|debugging|installing|creating|asked)\b/i,
  /\bwhenever\b/i,
  /\bbefore (?:you|starting|editing|publishing|running)\b/i,
  /\bif the user\b/i,
  /\btrigger(?:s|ed)?\b/i,
  /适用于/,
  /当(?:用户|你|任务|需要|遇到|要)/,
  /在.{0,24}时(?:使用|调用|阅读)/,
]

const WEAK_DESCRIPTION_STARTS = [
  /^this skill\b/i,
  /^a skill\b/i,
  /^the skill\b/i,
  /^skill (?:for|about|that)\b/i,
  /^用于/,
]

const RESOURCE_PREFIX = /^(?:references|scripts|assets)\//
const RESOURCE_BARE = /(?:^|[\s`"'([{])((?:references|scripts|assets)\/[^\s`"'<>()[\]{}|]+)/gu
const RESOURCE_CODE_SPAN = /`([^`\n]+)`/g
const RESOURCE_QUOTED = /"([^"\n]+)"|'([^'\n]+)'/g
const RESOURCE_LINK = /\]\(([^)\s]+)\)/g
const TRAILING_PUNCTUATION = /[.,);:!?]+$/

/**
 * Return whether a description states when the skill should be used.
 *
 * @param {string} description - the catalog description.
 * @returns {boolean}
 */
export function hasTrigger(description) {
  const text = String(description ?? '')
  return TRIGGER_PATTERNS.some((pattern) => pattern.test(text))
}

/**
 * Suggest a kebab-case name from arbitrary user text.
 *
 * @param {string} value - candidate name.
 * @returns {string}
 */
export function suggestName(value) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  return normalized || 'my-skill'
}

/**
 * Build a concrete trigger sentence for a skill name. Used by lint hints and by
 * the scaffold when the caller's description omits a trigger.
 *
 * @param {string} name - kebab-case skill name.
 * @returns {string}
 */
export function triggerSentence(name) {
  const title = String(name ?? 'this skill')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
  return `Use when the user asks about ${title} or needs this workflow.`
}

/**
 * Coerce an invocation value the same way the provider does.
 *
 * @param {unknown} value - raw frontmatter value.
 * @returns {{ok: boolean, value?: boolean}}
 */
export function coerceInvocationBoolean(value) {
  if (typeof value === 'boolean') return { ok: true, value }
  if (typeof value === 'number' && (value === 1 || value === 0)) return { ok: true, value: value === 1 }
  if (typeof value === 'string') {
    const lower = value.toLowerCase()
    if (['true', 'yes', 'on', '1'].includes(lower)) return { ok: true, value: true }
    if (['false', 'no', 'off', '0'].includes(lower)) return { ok: true, value: false }
  }
  return { ok: false }
}

/**
 * Lint one skill file.
 *
 * @param {{
 *   text: string,
 *   path?: string | null,
 *   directory?: string | null,
 *   existingResources?: Iterable<string> | null,
 *   siblings?: Array<{name: string, path: string}>,
 * }} input - file text plus optional discovery metadata. `existingResources`
 *   lists bundle-relative resource paths (for example `references/x.md`); pass
 *   null/undefined for flat skills to skip resource checks. `siblings` lists
 *   other discovered skills for same-name conflict detection.
 * @returns {{
 *   path: string | null,
 *   directory: string | null,
 *   name: string | null,
 *   description: string | null,
 *   bodyChars: number,
 *   problems: Array<{level: 'error'|'warn'|'info', code: string, message: string, hint?: string}>,
 *   summary: {errors: number, warnings: number, infos: number, total: number},
 * }}
 */
export function lintSkill(input) {
  const text = String(input?.text ?? '')
  const path = input?.path ?? null
  const directory = input?.directory ?? null
  const siblings = Array.isArray(input?.siblings) ? input.siblings : []
  const problems = []
  const doc = parseDocument(text)

  let name = null
  let description = null

  if (!doc.hasFrontmatter) {
    problems.push(
      problem(
        'error',
        'FRONTMATTER_MISSING',
        'The file does not start with a "---" frontmatter block, so the skill provider ignores it.',
        'Start the file with:\n---\nname: my-skill\ndescription: "What it does. Use when ..."\n---',
      ),
    )
  } else {
    for (const error of doc.errors) {
      const code = error.code === 'FRONTMATTER_UNCLOSED' ? 'FRONTMATTER_UNCLOSED' : 'FRONTMATTER_PARSE'
      problems.push(problem('error', code, error.message, `Frontmatter line ${error.line}.`))
    }

    name = stringField(doc.data.name)
    description = stringField(doc.data.description)

    checkName(name, path, directory, problems)
    checkDescription(name, description, doc.data, problems)
    checkInvocation(doc.data, problems)
    checkMetadata(doc.data, problems)
    checkUnknownKeys(doc.data, problems)
  }

  const body = doc.body
  checkBody(body, problems)
  if (doc.hasFrontmatter && doc.closed) checkResources(body, input?.existingResources, problems)

  for (const sibling of siblings) {
    if (name !== null && sibling?.name === name && normalizePath(sibling.path) !== normalizePath(path)) {
      problems.push(
        problem(
          'error',
          'NAME_DUPLICATE',
          `Another discovered skill is also named "${name}" (${sibling.path}).`,
          'Skill names are unique keys in the catalog; rename one of them so a lookup cannot load the wrong body.',
        ),
      )
    }
  }

  const sorted = sortProblems(problems)
  return {
    path,
    directory,
    name,
    description,
    bodyChars: body.trim().length,
    problems: sorted,
    summary: summarize(sorted),
  }
}

/**
 * Add cross-skill conflict problems to a list of lint results.
 *
 * @param {Array<ReturnType<typeof lintSkill>>} results - one result per discovered skill.
 * @returns {{skills: Array<ReturnType<typeof lintSkill>>, duplicates: Array<{name: string, paths: string[]}>}}
 */
export function lintCollection(results) {
  const list = Array.isArray(results) ? results : []
  const byName = new Map()
  for (const result of list) {
    if (typeof result?.name !== 'string' || result.name === '') continue
    const paths = byName.get(result.name) ?? []
    paths.push(result.path)
    byName.set(result.name, paths)
  }

  const duplicates = []
  const next = list.map((result) => {
    const paths = byName.get(result?.name)
    if (paths === undefined || paths.length < 2) return result
    const others = paths.filter((other) => normalizePath(other) !== normalizePath(result.path))
    if (others.length === 0) return result
    if (!duplicates.some((entry) => entry.name === result.name)) {
      duplicates.push({ name: result.name, paths })
    }
    const extra = others.map((other, index) =>
      problem(
        index === 0 ? 'error' : 'info',
        'NAME_DUPLICATE',
        `Skill name "${result.name}" is also used by ${other}.`,
        'The provider resolves one candidate per rank; a duplicate name hides the lower-ranked skill and makes `skill` loads ambiguous.',
      ),
    )
    const problems = sortProblems([...result.problems, ...extra])
    return { ...result, problems, summary: summarize(problems) }
  })

  return { skills: next, duplicates }
}

/**
 * Count problems by level.
 *
 * @param {Array<{level: string}>} problems - collected problems.
 * @returns {{errors: number, warnings: number, infos: number, total: number}}
 */
export function summarize(problems) {
  const list = Array.isArray(problems) ? problems : []
  const errors = list.filter((entry) => entry.level === 'error').length
  const warnings = list.filter((entry) => entry.level === 'warn').length
  const infos = list.filter((entry) => entry.level === 'info').length
  return { errors, warnings, infos, total: list.length }
}

function checkName(name, path, directory, problems) {
  if (name === null) {
    problems.push(
      problem(
        'error',
        'NAME_MISSING',
        'Frontmatter is missing a non-empty "name".',
        'Add `name: my-skill`; the provider drops any skill without it.',
      ),
    )
    return
  }

  if (!SKILL_NAME.test(name)) {
    problems.push(
      problem(
        'error',
        'NAME_INVALID',
        `"${name}" is not a valid skill name; the provider requires lowercase kebab-case.`,
        `Rename it to "${suggestName(name)}": lowercase letters, digits, and single hyphens only.`,
      ),
    )
  }

  if (name.length > LIMITS.nameMaxLength) {
    problems.push(
      problem(
        'warn',
        'NAME_TOO_LONG',
        `The skill name is ${name.length} characters; names over ${LIMITS.nameMaxLength} are hard to type and to reference.`,
        'Shorten it to two or three meaningful words.',
      ),
    )
  }

  if (directory !== null && path !== null) {
    const expected = basename(path) === 'SKILL.md' ? basename(directory) : basename(path).replace(/\.md$/i, '')
    if (expected !== name) {
      problems.push(
        problem(
          'warn',
          'NAME_FILE_MISMATCH',
          `The file or directory is named "${expected}" but the frontmatter name is "${name}".`,
          'Keep them equal so humans can find the skill on disk; the provider keys the catalog by the frontmatter name.',
        ),
      )
    }
  }
}

function checkDescription(name, description, data, problems) {
  if (description === null) {
    problems.push(
      problem(
        'error',
        'DESCRIPTION_MISSING',
        'Frontmatter is missing a non-empty "description".',
        'The description is the only text the model sees before deciding to load the skill; write "what it does" plus "use when ...".',
      ),
    )
    return
  }

  if (description.length < LIMITS.descriptionMinLength) {
    problems.push(
      problem(
        'warn',
        'DESCRIPTION_TOO_SHORT',
        `The description is only ${description.length} characters; it cannot explain both purpose and trigger.`,
        `Aim for one or two sentences: what the skill produces and when to load it.`,
      ),
    )
  }

  if (description.length > LIMITS.descriptionMaxLength) {
    problems.push(
      problem(
        'warn',
        'DESCRIPTION_TOO_LONG',
        `The description is ${description.length} characters; the tool catalog truncates descriptions at ${LIMITS.descriptionMaxLength}.`,
        'Keep the trigger in the first sentence and move detail, lists, and examples into the body.',
      ),
    )
  }

  if (!hasTrigger(description)) {
    problems.push(
      problem(
        'warn',
        'DESCRIPTION_NO_TRIGGER',
        'The description says what the skill is about but not when to use it, so the model has no reliable trigger.',
        `Append a trigger sentence, for example: "${triggerSentence(name ?? 'my-skill')}"`,
      ),
    )
  } else if (typeof data.whenToUse === 'string' && data.whenToUse.trim() !== '' && hasTrigger(data.whenToUse)) {
    problems.push(
      problem(
        'info',
        'WHEN_TO_USE_REDUNDANT',
        'Both `description` and `whenToUse` contain trigger wording; the catalog only reads `description`.',
        'Keep the trigger in `description` and use `whenToUse` only for extra human-facing context.',
      ),
    )
  }

  if (WEAK_DESCRIPTION_STARTS.some((pattern) => pattern.test(description))) {
    problems.push(
      problem(
        'info',
        'DESCRIPTION_WEAK_START',
        'The description opens with "this skill"/"a skill"/"用于", which hides the actual task.',
        'Lead with the task or outcome the skill produces, then state when to use it.',
      ),
    )
  }

  if (/[\r\n]/.test(description)) {
    problems.push(
      problem(
        'info',
        'DESCRIPTION_MULTILINE',
        'The description spans multiple lines; that renders poorly in a one-line catalog.',
        'Use a YAML folded scalar (`description: >-`) or one long line, and keep it under one screen.',
      ),
    )
  }
}

function checkInvocation(data, problems) {
  for (const [legacy, canonical] of Object.entries(LEGACY_INVOCATION_KEYS)) {
    if (Object.hasOwn(data, legacy)) {
      problems.push(
        problem(
          'error',
          'INVOCATION_LEGACY_KEY',
          `Frontmatter uses the unsupported key "${legacy}"; the provider rejects the entire skill.`,
          `Replace it with "${canonical}".`,
        ),
      )
    }
  }

  if (Object.hasOwn(data, 'disable-model-invocation') && Object.hasOwn(data, 'user-invocable')) {
    problems.push(
      problem(
        'info',
        'INVOCATION_BOTH_KEYS',
        'Both invocation keys are set; make sure the intent is deliberate.',
        '`disable-model-invocation: true` hides the skill from the model catalog; `user-invocable: false` hides it from slash commands.',
      ),
    )
  }

  for (const key of INVOCATION_KEYS) {
    if (!Object.hasOwn(data, key)) continue
    const coerced = coerceInvocationBoolean(data[key])
    if (!coerced.ok) {
      problems.push(
        problem(
          'error',
          'INVOCATION_INVALID_BOOLEAN',
          `"${key}" has value ${JSON.stringify(data[key])}; the provider only accepts a boolean, 1/0, or true/false/yes/no/on/off.`,
          `Write \`${key}: true\` or \`${key}: false\`.`,
        ),
      )
    }
  }

  if (coerceInvocationBoolean(data['disable-model-invocation']).value === true) {
    problems.push(
      problem(
        'info',
        'INVOCATION_MODEL_HIDDEN',
        'This skill is hidden from the model catalog; the model can never discover or load it.',
        'Only keep this for human-only commands. Otherwise remove the key or set it to false.',
      ),
    )
  }
}

function checkMetadata(data, problems) {
  if (!Object.hasOwn(data, 'metadata')) return
  const metadata = data.metadata
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    problems.push(
      problem(
        'warn',
        'METADATA_INVALID',
        '`metadata` must be a mapping; this value is not an object, so the provider drops it.',
        'Indent nested keys under `metadata:` or remove the field.',
      ),
    )
  }
}

function checkUnknownKeys(data, problems) {
  for (const key of Object.keys(data)) {
    if (!KNOWN_FRONTMATTER_KEYS.includes(key)) {
      problems.push(
        problem(
          'info',
          'FRONTMATTER_UNKNOWN_KEY',
          `Frontmatter key "${key}" is not read by the skill provider and is silently ignored.`,
          `Known keys: ${KNOWN_FRONTMATTER_KEYS.join(', ')}.`,
        ),
      )
    }
  }
}

function checkBody(body, problems) {
  const text = String(body ?? '')
  const trimmed = text.trim()

  if (trimmed === '') {
    problems.push(
      problem(
        'error',
        'BODY_EMPTY',
        'The skill body is empty, so loading the skill teaches the model nothing.',
        'Add a short procedure: when to use, the steps, and how to verify the result.',
      ),
    )
    return
  }

  if (trimmed.length < LIMITS.bodyMinLength) {
    problems.push(
      problem(
        'warn',
        'BODY_TOO_SHORT',
        `The body is only ${trimmed.length} characters; it probably cannot guide a real task.`,
        'Add the concrete procedure, decision points, and a self-check section.',
      ),
    )
  }

  if (trimmed.length > LIMITS.bodyMaxLength) {
    problems.push(
      problem(
        'warn',
        'BODY_TOO_LONG',
        `The body is ${trimmed.length} characters; loading it consumes a large part of the context budget.`,
        'Keep the body as a decision map and move long references, tables, and examples into `references/` files.',
      ),
    )
  }

  if (!/^#{1,6}\s+\S/m.test(text)) {
    problems.push(
      problem(
        'warn',
        'BODY_NO_HEADING',
        'The body has no Markdown heading, so it reads as an undifferentiated wall of text.',
        'Add a `#` title and `##` sections such as "When to use", "Procedure", and "Self-check".',
      ),
    )
  }

  const sections = (text.match(/^##\s+\S/gm) ?? []).length
  if (sections > LIMITS.bodyMaxSections) {
    problems.push(
      problem(
        'info',
        'BODY_MANY_SECTIONS',
        `The body has ${sections} level-2 sections; a skill is easier to follow when it has one primary path.`,
        'Group related sections or move variant paths into `references/`.',
      ),
    )
  }

  const fences = (text.match(/^\s*```/gm) ?? []).length
  if (fences % 2 !== 0) {
    problems.push(
      problem(
        'warn',
        'BODY_UNBALANCED_FENCE',
        'A code fence is opened but never closed, so the rest of the skill renders as code.',
        'Close every ``` block.',
      ),
    )
  }

  if (/\b(?:TODO|TBD|FIXME)\b/.test(text)) {
    problems.push(
      problem(
        'info',
        'BODY_TODO',
        'The body contains TODO/TBD/FIXME markers.',
        'Replace placeholders with instructions or remove the section before publishing.',
      ),
    )
  }

  if (/(?:^|[\s(`])(?:[A-Za-z]:\\|\/(?:home|Users|root)\/)/m.test(text)) {
    problems.push(
      problem(
        'info',
        'BODY_ABSOLUTE_PATH',
        'The body contains an absolute local path, which will not exist on another machine.',
        'Use workspace-relative paths or `$DSH_HOME`-relative paths.',
      ),
    )
  }

  if (trimmed.length > LIMITS.bodyProgressiveDisclosureLength && !/\breferences\//.test(text)) {
    problems.push(
      problem(
        'info',
        'PROGRESSIVE_DISCLOSURE',
        `The body is ${trimmed.length} characters with no reference files; the whole payload is always loaded.`,
        'Move deep detail into `references/*.md` and point to it with a one-line description so it is loaded only when needed.',
      ),
    )
  }
}

function checkResources(body, existingResources, problems) {
  if (existingResources === null || existingResources === undefined) return
  const known = new Set(Array.from(existingResources, (entry) => normalizeResource(entry)))
  const seen = new Set()
  for (const candidate of resourceReferences(body, known)) {
    const reference = normalizeResource(candidate)
    if (reference === '' || seen.has(reference)) continue
    seen.add(reference)
    if (!known.has(reference)) {
      problems.push(
        problem(
          'warn',
          'RESOURCE_MISSING',
          `The body references "${reference}", but no such file exists in the skill bundle.`,
          'Create the file or fix the relative path; skill resources resolve from the skill directory.',
        ),
      )
    }
  }
}

/**
 * Collect every bundle path the body mentions. Code spans, quotes, and Markdown
 * links keep the full path (including spaces and non-ASCII characters); a bare
 * token is also accepted, and every path that exists verbatim is counted so a
 * prose mention of `references/my policy.md` is not a false positive.
 *
 * @param {string} body - Markdown body text.
 * @param {Set<string>} known - normalized existing resource paths.
 * @returns {string[]}
 */
function resourceReferences(body, known) {
  const text = String(body ?? '')
  const found = []
  const push = (candidate) => {
    const value = String(candidate ?? '')
      .trim()
      .replace(/\\/g, '/')
      .replace(TRAILING_PUNCTUATION, '')
    // A bare folder mention (`references/`) and a glob (`references/*.md`) are
    // not concrete files and must not be reported as missing.
    if (value.endsWith('/') || /[*?[\]{}<>]/.test(value)) return
    if (RESOURCE_PREFIX.test(value)) found.push(value)
  }
  for (const match of text.matchAll(RESOURCE_CODE_SPAN)) push(match[1])
  for (const match of text.matchAll(RESOURCE_QUOTED)) push(match[1] ?? match[2])
  for (const match of text.matchAll(RESOURCE_LINK)) push(match[1])
  for (const match of text.matchAll(RESOURCE_BARE)) push(match[1])
  for (const entry of known) {
    if (text.includes(entry)) found.push(entry)
  }
  // A bare-token match stops at the first space inside a path. Drop that prefix
  // when the real path after it is known, so `references/my policy.md` does not
  // also report the truncated `references/my`.
  return found.filter((candidate) => {
    if (found.some((other) => other !== candidate && other.startsWith(`${candidate} `))) return false
    for (const entry of known) {
      if (entry !== candidate && (entry.startsWith(`${candidate} `) || entry.startsWith(`${candidate}/`))) {
        return false
      }
    }
    return true
  })
}

function normalizeResource(value) {
  return String(value ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .trim()
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.')
    .join('/')
}

function normalizePath(value) {
  return String(value ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/g, '')
    .toLowerCase()
}

function stringField(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function problem(level, code, message, hint) {
  const entry = { level, code, message }
  if (typeof hint === 'string' && hint !== '') entry.hint = hint
  return entry
}

function sortProblems(problems) {
  const order = { error: 0, warn: 1, info: 2 }
  return [...problems].sort((left, right) => {
    const byLevel = order[left.level] - order[right.level]
    if (byLevel !== 0) return byLevel
    return left.code.localeCompare(right.code)
  })
}
