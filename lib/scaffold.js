// Skill scaffold generation.
//
// `planScaffold` is pure: it turns a name, a description, and two options into
// the exact file set that will be written. `writeScaffold` does the filesystem
// work and refuses to touch an existing skill directory. Keeping the plan pure
// makes the template testable and makes a dry-run cheap for callers.

import { access, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { hasTrigger, SKILL_NAME, triggerSentence } from './lint.js'

/** Error thrown when the target skill directory already exists. */
export class ScaffoldExistsError extends Error {
  constructor(skillDir) {
    super(`A skill already exists at ${skillDir}; scaffolding never overwrites an existing skill.`)
    this.name = 'ScaffoldExistsError'
    this.code = 'SKILL_EXISTS'
    this.skillDir = skillDir
  }
}

/**
 * Plan a skill skeleton without touching the filesystem.
 *
 * @param {{
 *   name: string,
 *   description: string,
 *   withReferences?: boolean,
 *   withScripts?: boolean,
 * }} options - name and description are required; resources default to
 *   references on and scripts off.
 * @returns {{
 *   name: string,
 *   title: string,
 *   description: string,
 *   descriptionAdjusted: boolean,
 *   warnings: Array<{code: string, message: string}>,
 *   files: Array<{path: string, content: string}>,
 * }}
 */
export function planScaffold(options = {}) {
  const name = String(options.name ?? '').trim()
  if (!SKILL_NAME.test(name)) {
    throw new TypeError(`Invalid skill name "${name}": use lowercase kebab-case such as "my-skill".`)
  }

  const rawDescription = String(options.description ?? '').trim()
  if (rawDescription === '') {
    throw new TypeError('A non-empty description is required.')
  }

  const withReferences = options.withReferences !== false
  const withScripts = options.withScripts === true
  const warnings = []

  const adjusted = ensureDescription(rawDescription, name)
  if (adjusted.description.length > 500) {
    warnings.push({
      code: 'DESCRIPTION_TOO_LONG',
      message: 'The generated description is longer than 500 characters and will be truncated in the tool catalog.',
    })
  }

  const title = titleFromName(name)
  const files = [
    { path: 'SKILL.md', content: renderSkillFile({ name, title, description: adjusted.description, withReferences, withScripts }) },
  ]
  if (withReferences) {
    files.push({ path: 'references/example.md', content: renderReference(title) })
  }
  if (withScripts) {
    files.push({ path: 'scripts/example.mjs', content: renderScript() })
  }

  return {
    name,
    title,
    description: adjusted.description,
    descriptionAdjusted: adjusted.adjusted,
    warnings,
    files,
  }
}

/**
 * Write a planned scaffold into `<directory>/<name>`.
 *
 * @param {{directory: string, plan: ReturnType<typeof planScaffold>}} options - parent
 *   skills root plus the plan to write.
 * @returns {Promise<{skillDir: string, created: string[]}>}
 */
export async function writeScaffold(options) {
  const root = resolve(options.directory)
  const plan = options.plan
  const skillDir = join(root, plan.name)

  try {
    await access(skillDir)
    throw new ScaffoldExistsError(skillDir)
  } catch (error) {
    if (error instanceof ScaffoldExistsError) throw error
    if (error?.code !== 'ENOENT') throw error
  }

  await mkdir(root, { recursive: true })
  try {
    await mkdir(skillDir)
  } catch (error) {
    if (error?.code === 'EEXIST') throw new ScaffoldExistsError(skillDir)
    throw error
  }

  const created = []
  for (const file of plan.files) {
    const target = join(skillDir, file.path)
    await mkdir(dirname(target), { recursive: true })
    try {
      await writeFile(target, file.content, { encoding: 'utf8', flag: 'wx' })
    } catch (error) {
      if (error?.code === 'EEXIST') throw new ScaffoldExistsError(skillDir)
      throw error
    }
    created.push(target)
  }
  return { skillDir, created }
}

/**
 * Turn a kebab-case name into a human title.
 *
 * @param {string} name - kebab-case skill name.
 * @returns {string}
 */
export function titleFromName(name) {
  return String(name ?? '')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function ensureDescription(description, name) {
  if (hasTrigger(description)) return { description, adjusted: false }
  const sentence = triggerSentence(name)
  const combined = `${description.replace(/\.\s*$/, '')}. ${sentence}`
  if (combined.length > 500) return { description, adjusted: false }
  return { description: combined, adjusted: true }
}

function renderSkillFile({ name, title, description, withReferences, withScripts }) {
  const sections = [
    '---',
    `name: ${name}`,
    `description: ${JSON.stringify(description)}`,
    '---',
    '',
    `# ${title}`,
    '',
    'Replace this paragraph with one or two concrete sentences: what this skill produces, what it does not do, and what evidence proves it worked.',
    '',
    '## When to use',
    '',
    '- The user asks for the exact task this skill covers; name the request here.',
    '- The task touches the systems or files listed under Inputs.',
    '- Skip this skill when a simpler built-in tool or another skill already covers the request.',
    '',
    '## Inputs',
    '',
    '- `<path or value>` — what it is, where it comes from, and what shape is expected.',
    '- Constraints worth stating up front: permissions, environment, time budget, irreversible effects.',
    '',
    '## Procedure',
    '',
    '1. Confirm the goal and the success criteria before changing anything.',
    '2. Read only the context the task needs; open a reference file when the task needs deep detail.',
    '3. Do the work in small steps and verify each step instead of batching every change.',
    '4. Report what changed, what was verified, and what remains uncertain.',
    '',
  ]

  if (withReferences) {
    sections.push(
      '## References',
      '',
      '- `references/example.md` — replace with a one-line description of the deep detail stored there. Read it only when that detail is needed.',
      '',
    )
  }
  if (withScripts) {
    sections.push(
      '## Scripts',
      '',
      '- `scripts/example.mjs` — replace with a short description of what the script does and its arguments.',
      '',
    )
  }

  sections.push(
    '## Self-check',
    '',
    '- [ ] The description states both what the skill does and when to use it.',
    '- [ ] Every referenced file exists and is described in one line.',
    '- [ ] The body names the decision points and the verification step, not just the happy path.',
    '',
  )

  return sections.join('\n')
}

function renderReference(title) {
  return [
    `# ${title} reference`,
    '',
    'Replace this file with deep detail that should be loaded only on demand: long tables,',
    'edge cases, full examples, or domain notes. Keep the SKILL.md body as a decision map and',
    'point here with one line explaining when to read it.',
    '',
    '## Example',
    '',
    '```text',
    'A concrete input and the expected output, including the failure mode worth recognizing.',
    '```',
    '',
  ].join('\n')
}

function renderScript() {
  return [
    '#!/usr/bin/env node',
    '// Replace this stub with a deterministic helper the skill can run.',
    '// Keep scripts small, argument-driven, and safe to run twice.',
    '',
    "console.log('replace this script with the real helper')",
    '',
  ].join('\n')
}
