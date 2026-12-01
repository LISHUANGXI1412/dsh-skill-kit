import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument, parseYamlSubset } from '../lib/frontmatter.js'
import {
  LIMITS,
  coerceInvocationBoolean,
  hasTrigger,
  lintCollection,
  lintSkill,
  suggestName,
  summarize,
} from '../lib/lint.js'

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

const GOOD_DESCRIPTION =
  'Lint and repair a DSH SKILL.md. Use when the user asks to create, review, or fix a skill, or when a skill is not discovered.'

const GOOD_BODY = [
  '# Good skill',
  '',
  'This skill keeps a fixed input shape so the linter can assert both the positive and the negative path without guessing.',
  '',
  '## When to use',
  '',
  '- The user asks to lint a skill file.',
  '- A skill fails discovery and needs a structured diagnosis.',
  '',
  '## Procedure',
  '',
  '1. Read the skill file and parse its frontmatter.',
  '2. Check the name, description, and invocation keys against the provider contract.',
  '3. Verify every referenced resource exists next to the skill body.',
  '',
  '## Self-check',
  '',
  '- [ ] Frontmatter parses.',
  '- [ ] The description states a trigger.',
].join('\n')

function skill(overrides = {}) {
  return {
    name: 'good-skill',
    description: GOOD_DESCRIPTION,
    body: GOOD_BODY,
    ...overrides,
  }
}

function textFor({ name = 'good-skill', description = GOOD_DESCRIPTION, body = GOOD_BODY, extraFrontmatter = '' }) {
  const lines = ['---']
  if (name !== null) lines.push(`name: ${name}`)
  if (description !== null) lines.push(`description: ${JSON.stringify(description)}`)
  if (extraFrontmatter !== '') lines.push(extraFrontmatter)
  lines.push('---', '', body)
  return lines.join('\n')
}

function codes(result) {
  return result.problems.map((problem) => problem.code)
}

function levels(result, level) {
  return result.problems.filter((problem) => problem.level === level)
}

function lint(overrides = {}) {
  const value = skill(overrides)
  const directoryName = value.name ?? 'good-skill'
  return lintSkill({
    text: textFor(value),
    path: join(PACKAGE_ROOT, 'skills', directoryName, 'SKILL.md'),
    directory: join(PACKAGE_ROOT, 'skills', directoryName),
    existingResources: [],
  })
}

test('a well-formed skill passes with no errors or warnings', () => {
  const result = lint()
  assert.equal(result.name, 'good-skill')
  assert.equal(result.summary.errors, 0)
  assert.equal(result.summary.warnings, 0)
  assert.deepEqual(levels(result, 'error'), [])
})

test('a file without frontmatter reports FRONTMATTER_MISSING', () => {
  const result = lintSkill({ text: '# Just a body\n\nNo frontmatter here.', path: null, directory: null })
  assert.ok(codes(result).includes('FRONTMATTER_MISSING'))
  assert.equal(result.summary.errors, 1)
})

test('an unclosed frontmatter block reports FRONTMATTER_UNCLOSED', () => {
  const result = lintSkill({ text: '---\nname: broken\ndescription: "no close"', path: null, directory: null })
  assert.ok(codes(result).includes('FRONTMATTER_UNCLOSED'))
})

test('a missing name reports NAME_MISSING', () => {
  const result = lint({ name: null })
  assert.ok(codes(result).includes('NAME_MISSING'))
})

test('an invalid name reports NAME_INVALID with a concrete rename hint', () => {
  const result = lint({ name: 'Bad_Name' })
  const problem = result.problems.find((entry) => entry.code === 'NAME_INVALID')
  assert.ok(problem)
  assert.match(problem.hint, /bad-name/)
})

test('a missing description reports DESCRIPTION_MISSING', () => {
  const result = lint({ description: null })
  assert.ok(codes(result).includes('DESCRIPTION_MISSING'))
  assert.equal(result.description, null)
})

test('a description without a trigger reports DESCRIPTION_NO_TRIGGER and an example', () => {
  const result = lint({ description: 'A skill about skill files and their frontmatter.' })
  const problem = result.problems.find((entry) => entry.code === 'DESCRIPTION_NO_TRIGGER')
  assert.ok(problem)
  assert.match(problem.hint, /Use when the user asks about/i)
})

test('a description over the catalog cap warns DESCRIPTION_TOO_LONG', () => {
  const result = lint({ description: `Use when the user asks. ${'x'.repeat(LIMITS.descriptionMaxLength)}` })
  assert.ok(codes(result).includes('DESCRIPTION_TOO_LONG'))
})

test('legacy invocation keys are an error because the provider drops the skill', () => {
  const result = lint({ extraFrontmatter: 'disableModelInvocation: true' })
  assert.ok(codes(result).includes('INVOCATION_LEGACY_KEY'))
  assert.ok(codes(result).includes('FRONTMATTER_UNKNOWN_KEY'))
})

test('invalid invocation boolean values are an error', () => {
  const result = lint({ extraFrontmatter: 'disable-model-invocation: maybe' })
  assert.ok(codes(result).includes('INVOCATION_INVALID_BOOLEAN'))
})

test('an empty body reports BODY_EMPTY', () => {
  const result = lint({ body: '' })
  assert.ok(codes(result).includes('BODY_EMPTY'))
  assert.equal(result.bodyChars, 0)
})

test('a short body without headings reports BODY_TOO_SHORT and BODY_NO_HEADING', () => {
  const result = lint({ body: 'Do the thing.' })
  assert.ok(codes(result).includes('BODY_TOO_SHORT'))
  assert.ok(codes(result).includes('BODY_NO_HEADING'))
})

test('a referenced but missing resource warns RESOURCE_MISSING', () => {
  const body = GOOD_BODY.replace('## Self-check', 'See `references/missing.md` for detail.\n\n## Self-check')
  const missing = lintSkill({
    text: textFor({ body }),
    path: join(PACKAGE_ROOT, 'skills', 'good-skill', 'SKILL.md'),
    directory: join(PACKAGE_ROOT, 'skills', 'good-skill'),
    existingResources: [],
  })
  assert.ok(codes(missing).includes('RESOURCE_MISSING'))

  const present = lintSkill({
    text: textFor({ body }),
    path: join(PACKAGE_ROOT, 'skills', 'good-skill', 'SKILL.md'),
    directory: join(PACKAGE_ROOT, 'skills', 'good-skill'),
    existingResources: ['references/missing.md'],
  })
  assert.ok(!codes(present).includes('RESOURCE_MISSING'))
})

test('resource references keep spaces, non-ASCII characters, and explicit paths', () => {
  const body = GOOD_BODY.replace(
    '## Self-check',
    [
      'See `references/my policy.md`, `references/规范.md`, and "references/a:b.md".',
      '',
      '## Self-check',
    ].join('\n'),
  )
  const base = {
    text: textFor({ body }),
    path: join(PACKAGE_ROOT, 'skills', 'good-skill', 'SKILL.md'),
    directory: join(PACKAGE_ROOT, 'skills', 'good-skill'),
  }

  const present = lintSkill({
    ...base,
    existingResources: ['references/my policy.md', 'references/规范.md', 'references/a:b.md'],
  })
  assert.ok(!codes(present).includes('RESOURCE_MISSING'))

  const missing = lintSkill({ ...base, existingResources: [] })
  const paths = missing.problems
    .filter((problem) => problem.code === 'RESOURCE_MISSING')
    .map((problem) => problem.message)
  assert.equal(paths.length, 3)
  assert.ok(paths.some((message) => message.includes('references/my policy.md')))
  assert.ok(paths.some((message) => message.includes('references/规范.md')))
  assert.ok(paths.some((message) => message.includes('references/a:b.md')))
})

test('a directory/name mismatch warns but stays a valid skill', () => {
  const result = lintSkill({
    text: textFor({}),
    path: join(PACKAGE_ROOT, 'skills', 'other-dir', 'SKILL.md'),
    directory: join(PACKAGE_ROOT, 'skills', 'other-dir'),
    existingResources: [],
  })
  assert.ok(codes(result).includes('NAME_FILE_MISMATCH'))
  assert.equal(result.summary.errors, 0)
})

test('duplicate skill names are errors on every affected result', () => {
  const first = lintSkill({ text: textFor({}), path: '/a/dupe/SKILL.md', directory: '/a/dupe', existingResources: [] })
  const second = lintSkill({ text: textFor({}), path: '/b/dupe/SKILL.md', directory: '/b/dupe', existingResources: [] })
  const collection = lintCollection([first, second])
  assert.equal(collection.duplicates.length, 1)
  assert.equal(collection.duplicates[0].name, 'good-skill')
  for (const result of collection.skills) {
    assert.ok(result.problems.some((problem) => problem.code === 'NAME_DUPLICATE' && problem.level === 'error'))
  }
})

test('quoted descriptions keep colons, unquoted ones report a YAML parse error', () => {
  const quoted = parseDocument(
    '---\nname: quoted\ndescription: "Repair a skill. Use when: the user asks."\n---\n\n# Body',
  )
  assert.equal(quoted.errors.length, 0)
  assert.match(quoted.data.description, /Use when: the user asks/)

  const unquoted = parseDocument(
    '---\nname: unquoted\ndescription: Repair a skill. Use when: the user asks.\n---\n\n# Body',
  )
  assert.ok(unquoted.errors.some((error) => error.code === 'FRONTMATTER_PARSE'))
})

test('folded descriptions and nested metadata parse', () => {
  const parsed = parseYamlSubset(
    ['name: folded-skill', 'description: >-', '  Repair a skill.', '  Use when the user asks to fix one.', 'metadata:', '  author: me', '  tags:', '    - a', '    - b'].join('\n'),
  )
  assert.equal(parsed.errors.length, 0)
  assert.equal(parsed.data.description, 'Repair a skill. Use when the user asks to fix one.')
  assert.deepEqual(parsed.data.metadata, { author: 'me', tags: ['a', 'b'] })
})

test('invocation boolean spellings follow the provider grammar', () => {
  for (const value of [true, 1, '1', 'true', 'yes', 'on', 'YES']) {
    assert.deepEqual(coerceInvocationBoolean(value), { ok: true, value: true })
  }
  for (const value of [false, 0, '0', 'false', 'no', 'off', 'No']) {
    assert.deepEqual(coerceInvocationBoolean(value), { ok: true, value: false })
  }
  assert.equal(coerceInvocationBoolean('maybe').ok, false)
})

test('trigger detection accepts English and Chinese phrasings and rejects generic prose', () => {
  assert.equal(hasTrigger('Use when the user asks to fix a skill.'), true)
  assert.equal(hasTrigger('适用于修复技能文件。'), true)
  assert.equal(hasTrigger('当用户要求检查技能时使用。'), true)
  assert.equal(hasTrigger('A skill about frontmatter.'), false)
})

test('name suggestions produce kebab-case', () => {
  assert.equal(suggestName('My Skill_Name'), 'my-skill-name')
  assert.equal(suggestName('  ...  '), 'my-skill')
})

test('summarize counts by level', () => {
  assert.deepEqual(
    summarize([{ level: 'error' }, { level: 'warn' }, { level: 'warn' }, { level: 'info' }]),
    { errors: 1, warnings: 2, infos: 1, total: 4 },
  )
})

test('the shipped skill-authoring SKILL.md passes lint', async () => {
  const skillDir = join(PACKAGE_ROOT, 'skills', 'skill-authoring')
  const text = await readFile(join(skillDir, 'SKILL.md'), 'utf8')
  const result = lintSkill({
    text,
    path: join(skillDir, 'SKILL.md'),
    directory: skillDir,
    existingResources: ['references/checklist.md', 'references/examples.md'],
  })
  assert.equal(result.summary.errors, 0)
  assert.equal(result.summary.warnings, 0)
  assert.equal(result.summary.total, 0)
  assert.equal(result.name, 'skill-authoring')
})
