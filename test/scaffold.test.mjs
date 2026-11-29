import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { lintSkill } from '../lib/lint.js'
import {
  ScaffoldExistsError,
  planScaffold,
  titleFromName,
  writeScaffold,
} from '../lib/scaffold.js'

const DESCRIPTION = 'Create a release note from merged pull requests. Use when the user asks to draft or update release notes.'

function lintPlan(plan) {
  const skillFile = plan.files.find((file) => file.path === 'SKILL.md')
  const resources = plan.files.map((file) => file.path)
  return lintSkill({
    text: skillFile.content,
    path: '/tmp/skills/' + plan.name + '/SKILL.md',
    directory: '/tmp/skills/' + plan.name,
    existingResources: resources,
  })
}

test('planScaffold produces a lint-clean skill file set', () => {
  const plan = planScaffold({ name: 'release-notes', description: DESCRIPTION })
  assert.equal(plan.name, 'release-notes')
  assert.equal(plan.descriptionAdjusted, false)
  assert.deepEqual(
    plan.files.map((file) => file.path),
    ['SKILL.md', 'references/example.md'],
  )
  const result = lintPlan(plan)
  assert.equal(result.summary.errors, 0)
  assert.equal(result.summary.warnings, 0)
})

test('planScaffold appends a trigger when the description lacks one', () => {
  const plan = planScaffold({ name: 'release-notes', description: 'Writes release notes from merged pull requests.' })
  assert.equal(plan.descriptionAdjusted, true)
  assert.match(plan.description, /Use when the user asks about Release Notes/i)
  assert.equal(lintPlan(plan).summary.errors, 0)
})

test('planScaffold honors withReferences=false and withScripts=true', () => {
  const plan = planScaffold({ name: 'release-notes', description: DESCRIPTION, withReferences: false, withScripts: true })
  assert.deepEqual(
    plan.files.map((file) => file.path),
    ['SKILL.md', 'scripts/example.mjs'],
  )
  assert.doesNotMatch(plan.files[0].content, /references\//)
  assert.match(plan.files[1].content, /console\.log/)
  assert.equal(lintPlan(plan).summary.errors, 0)
})

test('planScaffold rejects invalid names and empty descriptions', () => {
  assert.throws(() => planScaffold({ name: 'Bad Name', description: DESCRIPTION }), /Invalid skill name/)
  assert.throws(() => planScaffold({ name: 'ok-name', description: '   ' }), /non-empty description/)
})

test('planScaffold escapes quotes in the description', () => {
  const plan = planScaffold({ name: 'quote-skill', description: 'Explain "quoted" values. Use when a YAML value contains quotes.' })
  assert.match(plan.files[0].content, /description: "Explain \\"quoted\\" values\./ )
  assert.equal(lintPlan(plan).summary.errors, 0)
})

test('titleFromName builds a readable title', () => {
  assert.equal(titleFromName('release-notes'), 'Release Notes')
  assert.equal(titleFromName('a'), 'A')
})

test('writeScaffold creates files and refuses to overwrite the skill', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-scaffold-'))
  try {
    const plan = planScaffold({ name: 'demo-skill', description: DESCRIPTION })
    const written = await writeScaffold({ directory: root, plan })
    assert.equal(written.created.length, 2)
    const skillDir = join(root, 'demo-skill')
    assert.ok((await stat(join(skillDir, 'SKILL.md'))).isFile())
    const text = await readFile(join(skillDir, 'SKILL.md'), 'utf8')
    assert.match(text, /^---\nname: demo-skill\n/)

    await assert.rejects(
      () => writeScaffold({ directory: root, plan }),
      (error) => error instanceof ScaffoldExistsError && error.code === 'SKILL_EXISTS',
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
