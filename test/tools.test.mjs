import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTools } from '../lib/tools.js'

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

function makeTools(settings = {}) {
  const ctx = {
    workingDirectory: { ensure: async () => PACKAGE_ROOT },
  }
  const tools = createTools(ctx, { cwd: PACKAGE_ROOT, maxSkills: 50, ...settings })
  return Object.fromEntries(tools.map((tool) => [tool.name, tool]))
}

test('createTools registers skill_lint, skill_scaffold, and skill_generate with required inputs', () => {
  const tools = makeTools()
  assert.deepEqual(Object.keys(tools).sort(), ['skill_generate', 'skill_lint', 'skill_scaffold'])
  assert.deepEqual(tools.skill_scaffold.parameters.required, ['name', 'description'])
  assert.deepEqual(tools.skill_generate.parameters.required, ['name', 'description', 'procedure'])
  assert.equal(typeof tools.skill_lint.execute, 'function')
  assert.equal(tools.skill_scaffold.isConcurrencySafe(), false)
  assert.equal(tools.skill_generate.isConcurrencySafe(), false)
  assert.equal(tools.skill_lint.isConcurrencySafe(), true)
})

test('skill_lint returns a JSON report for the bundled skill root', async () => {
  const tools = makeTools()
  const result = JSON.parse(await tools.skill_lint.execute({ target: './skills' }, {}))
  assert.equal(result.ok, true)
  assert.equal(result.checked, 1)
  assert.equal(result.skills[0].name, 'skill-authoring')
  assert.equal(result.skills[0].summary.errors, 0)
  assert.equal(result.skills[0].summary.total, 0)
})

test('skill_lint reports a missing target instead of throwing', async () => {
  const tools = makeTools()
  const result = JSON.parse(await tools.skill_lint.execute({ target: 'definitely-not-here' }, {}))
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'TARGET_NOT_FOUND')
})

test('skill_scaffold writes a skill, then refuses to overwrite it', async () => {
  const tools = makeTools()
  const directory = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-tool-'))
  try {
    const first = JSON.parse(
      await tools.skill_scaffold.execute(
        {
          name: 'tool-skill',
          description: 'Exercise the scaffold tool end to end. Use when testing tool wiring.',
          directory,
          withScripts: true,
        },
        {},
      ),
    )
    assert.equal(first.ok, true)
    assert.deepEqual(first.created, ['SKILL.md', 'references/example.md', 'scripts/example.mjs'])
    assert.equal(first.lint.summary.errors, 0)

    const second = JSON.parse(
      await tools.skill_scaffold.execute(
        {
          name: 'tool-skill',
          description: 'Exercise the scaffold tool end to end. Use when testing tool wiring.',
          directory,
        },
        {},
      ),
    )
    assert.equal(second.ok, false)
    assert.equal(second.error.code, 'SKILL_EXISTS')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('skill_scaffold validates the name and description in-band', async () => {
  const tools = makeTools()
  const badName = JSON.parse(await tools.skill_scaffold.execute({ name: 'Bad Name', description: 'Use when x.' }, {}))
  assert.equal(badName.error.code, 'INVALID_NAME')
  const badDescription = JSON.parse(await tools.skill_scaffold.execute({ name: 'ok-name', description: '  ' }, {}))
  assert.equal(badDescription.error.code, 'INVALID_DESCRIPTION')
})

test('skill_lint resolves the session cwd through ctx.get("workingDirectory") (no inject required)', async () => {
  // New DSH (cordis 4.2) throws on `ctx.workingDirectory` unless the plugin
  // declared that service in `inject`. This plugin injects only `tools`, so it
  // must read the service with `ctx.get()`. A fake ctx exposing only `get`
  // fails with the old property access (falls back to settings.cwd/process.cwd).
  const workingDirectory = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-cwd-'))
  try {
    const ctx = {
      get(name) {
        if (name !== 'workingDirectory') return undefined
        return {
          ensure: async (agent, signal) => {
            assert.equal(agent.id, 'agent-1')
            assert.equal(signal, undefined)
            return workingDirectory
          },
        }
      },
    }
    const tools = createTools(ctx, { cwd: PACKAGE_ROOT, maxSkills: 5 })
    const lint = tools.find((tool) => tool.name === 'skill_lint')
    const result = JSON.parse(await lint.execute({}, { agent: { id: 'agent-1' } }))
    assert.equal(result.ok, true)
    assert.equal(result.cwd, workingDirectory)
  } finally {
    await rm(workingDirectory, { recursive: true, force: true })
  }
})
