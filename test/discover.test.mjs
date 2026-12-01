import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  discoverRoot,
  listBundleResources,
  resolveRoots,
  resolveTarget,
} from '../lib/discover.js'
import { buildReport } from '../lib/report.js'

const DESCRIPTION =
  'Review a pull request for behavior changes. Use when the user asks for a focused code review or a risk summary.'

const BODY = [
  '# Review a pull request',
  '',
  'Read the diff, list behavior changes, and separate confirmed defects from style preferences.',
  '',
  '## When to use',
  '',
  '- The user asks for a review of a pull request.',
  '',
  '## Procedure',
  '',
  '1. Read the diff and the tests.',
  '2. Report defects with file and line evidence.',
  '3. State residual risks that were not verified.',
  '',
].join('\n')

async function makeSkill(root, name) {
  const directory = join(root, name)
  await mkdir(join(directory, 'references'), { recursive: true })
  await writeFile(
    join(directory, 'SKILL.md'),
    ['---', `name: ${name}`, `description: ${JSON.stringify(DESCRIPTION)}`, '---', '', BODY].join('\n'),
    'utf8',
  )
  await writeFile(join(directory, 'references', 'checklist.md'), '# Checklist\n', 'utf8')
  return directory
}

async function makeWorkspace() {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-report-'))
  await mkdir(join(root, '.git'), { recursive: true })
  await mkdir(join(root, '.dsh', 'skills'), { recursive: true })
  await mkdir(join(root, '.agents', 'skills'), { recursive: true })
  const home = join(root, 'home')
  const agents = join(root, 'agents')
  await mkdir(join(home, 'skills'), { recursive: true })
  await mkdir(join(agents, 'skills'), { recursive: true })
  return { root, home, agents }
}

test('discoverRoot finds directory bundles and flat files, one level deep', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-discover-'))
  try {
    await makeSkill(root, 'bundle-skill')
    await writeFile(join(root, 'flat-skill.md'), '---\nname: flat-skill\ndescription: x\n---\n', 'utf8')
    await mkdir(join(root, 'not-a-skill'), { recursive: true })
    await mkdir(join(root, 'bundle-skill', 'nested'), { recursive: true })
    await writeFile(join(root, 'bundle-skill', 'nested', 'SKILL.md'), 'not discovered', 'utf8')

    const discovered = await discoverRoot({ path: root, source: 'test', rank: 1 })
    assert.equal(discovered.exists, true)
    assert.deepEqual(
      discovered.skills.map((skill) => skill.name).sort(),
      ['bundle-skill', 'flat-skill'],
    )
    const bundle = discovered.skills.find((skill) => skill.name === 'bundle-skill')
    assert.equal(bundle.flat, false)
    assert.ok(bundle.path.endsWith('SKILL.md'))
    const flat = discovered.skills.find((skill) => skill.name === 'flat-skill')
    assert.equal(flat.flat, true)
    assert.equal(flat.directory, root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('discoverRoot reports a missing root instead of throwing', async () => {
  const discovered = await discoverRoot({ path: join(tmpdir(), 'definitely-missing-' + Date.now()), source: 'test', rank: 1 })
  assert.deepEqual(discovered, { exists: false, skills: [] })
})

test('resolveRoots ranks project roots before user roots and honors extra roots', async () => {
  const { root, home, agents } = await makeWorkspace()
  try {
    const roots = await resolveRoots({ cwd: root, dshHome: home, agentsHome: agents, extraRoots: ['custom-skills'] })
    assert.deepEqual(
      roots.map((entry) => entry.source),
      ['project-dsh', 'project-agents', 'custom', 'user-dsh', 'user-agents'],
    )
    assert.deepEqual(
      roots.map((entry) => entry.rank),
      [100, 200, 300, 400, 500],
    )
    assert.equal(roots[0].path, join(root, '.dsh', 'skills'))
    assert.equal(roots[4].path, join(agents, 'skills'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('resolveTarget classifies files, bundles, roots, and missing paths', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-target-'))
  try {
    const skillDir = await makeSkill(project, 'target-skill')
    await mkdir(join(project, 'plain-root'), { recursive: true })

    const bundle = await resolveTarget(skillDir, project)
    assert.equal(bundle.kind, 'skill')
    assert.equal(bundle.directory, skillDir)

    const file = await resolveTarget(join(skillDir, 'SKILL.md'), project)
    assert.equal(file.kind, 'skill')

    const root = await resolveTarget(join(project, 'plain-root'), project)
    assert.equal(root.kind, 'root')

    const missing = await resolveTarget('does-not-exist', project)
    assert.equal(missing.kind, 'missing')
  } finally {
    await rm(project, { recursive: true, force: true })
  }
})

test('listBundleResources returns bundle-relative paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-resources-'))
  try {
    const skillDir = await makeSkill(root, 'res-skill')
    await mkdir(join(skillDir, 'scripts'), { recursive: true })
    await writeFile(join(skillDir, 'scripts', 'run.mjs'), 'console.log(1)\n', 'utf8')
    const resources = await listBundleResources(skillDir)
    assert.deepEqual(resources.sort(), ['references/checklist.md', 'scripts/run.mjs'])
    assert.equal(await listBundleResources(skillDir, true), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('buildReport scans project roots and flags duplicate names across roots', async () => {
  const { root, home, agents } = await makeWorkspace()
  try {
    await makeSkill(join(root, '.dsh', 'skills'), 'alpha-skill')
    await makeSkill(join(root, '.dsh', 'skills'), 'dupe-skill')
    await makeSkill(join(root, '.agents', 'skills'), 'dupe-skill')

    const report = await buildReport({ cwd: root, dshHome: home, agentsHome: agents })
    assert.equal(report.ok, true)
    assert.equal(report.checked, 3)
    assert.equal(report.skills.length, 3)
    assert.equal(report.duplicates.length, 1)
    assert.equal(report.duplicates[0].name, 'dupe-skill')
    assert.ok(report.summary.errors >= 1)
    const dupe = report.skills.find((skill) => skill.name === 'dupe-skill')
    assert.ok(dupe.problems.some((problem) => problem.code === 'NAME_DUPLICATE'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('buildReport filters a single-file target and reports missing targets', async () => {
  const { root, home, agents } = await makeWorkspace()
  try {
    const skillDir = await makeSkill(join(root, '.dsh', 'skills'), 'alpha-skill')
    await makeSkill(join(root, '.dsh', 'skills'), 'beta-skill')

    const report = await buildReport({
      cwd: root,
      dshHome: home,
      agentsHome: agents,
      target: join(skillDir, 'SKILL.md'),
    })
    assert.equal(report.ok, true)
    assert.equal(report.skills.length, 1)
    assert.equal(report.skills[0].name, 'alpha-skill')
    assert.equal(report.target.kind, 'skill')

    const missing = await buildReport({ cwd: root, dshHome: home, agentsHome: agents, target: 'nope' })
    assert.equal(missing.ok, false)
    assert.equal(missing.error.code, 'TARGET_NOT_FOUND')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('buildReport on an ordinary directory lints only */SKILL.md bundles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-ordinary-'))
  try {
    await makeSkill(root, 'real-skill')
    await mkdir(join(root, 'not-a-skill'), { recursive: true })
    const report = await buildReport({ target: root })
    assert.equal(report.ok, true)
    assert.equal(report.checked, 1)
    assert.deepEqual(
      report.skills.map((skill) => skill.name),
      ['real-skill'],
    )
    assert.equal(report.summary.total, 0)
    assert.equal(report.skipped, 0)
    assert.deepEqual(report.notices, [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('buildReport on a skill root treats loose Markdown files as skills', async () => {
  const base = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-skillroot-'))
  const skillsRoot = join(base, 'skills')
  try {
    await mkdir(skillsRoot, { recursive: true })
    await makeSkill(skillsRoot, 'bundled-skill')
    await writeFile(
      join(skillsRoot, 'loose-skill.md'),
      ['---', 'name: loose-skill', `description: ${JSON.stringify(DESCRIPTION)}`, '---', '', BODY].join('\n'),
      'utf8',
    )
    const report = await buildReport({ target: skillsRoot })
    assert.equal(report.ok, true)
    assert.equal(report.checked, 2)
    assert.deepEqual(
      report.skills.map((skill) => skill.name).sort(),
      ['bundled-skill', 'loose-skill'],
    )
    assert.equal(report.summary.errors, 0)
    assert.equal(report.skipped, 0)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('buildReport on a mixed directory skips non-skill Markdown without errors', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-mixed-'))
  try {
    await makeSkill(root, 'real-skill')
    await writeFile(join(root, 'AGENTS.md'), '# Agent notes\n\nNot a skill.\n', 'utf8')
    await writeFile(join(root, 'HANDOFF.md'), '# Handoff\n\nStill not a skill.\n', 'utf8')
    await writeFile(join(root, 'some-plan.md'), '# Plan\n', 'utf8')

    const report = await buildReport({ target: root })
    assert.equal(report.ok, true)
    assert.equal(report.checked, 1)
    assert.equal(report.skills.length, 1)
    assert.equal(report.summary.errors, 0)
    assert.equal(report.summary.total, 0)
    assert.equal(report.skipped, 3)
    assert.equal(report.notices.length, 1)
    assert.equal(report.notices[0].level, 'info')
    assert.equal(report.notices[0].code, 'SKIPPED_NON_SKILL_MARKDOWN')
    assert.match(report.notices[0].message, /Skipped 3 non-skill Markdown/)
    assert.ok(!report.skills.some((skill) => skill.problems.some((problem) => problem.code === 'FRONTMATTER_MISSING')))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('discoverRoot ignores generator staging and backup leftovers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-transient-'))
  try {
    await makeSkill(root, 'real-skill')
    await makeSkill(root, '.real-skill.tmp-abc')
    await makeSkill(root, '.real-skill.old-def')
    const discovered = await discoverRoot({ path: root, source: 'test', rank: 1 })
    assert.deepEqual(
      discovered.skills.map((skill) => skill.name),
      ['real-skill'],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('buildReport skips a direct non-skill Markdown target with an info notice', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-direct-md-'))
  try {
    const notes = join(root, 'AGENTS.md')
    await writeFile(notes, '# Agent notes\n\nNot a skill.\n', 'utf8')
    const report = await buildReport({ target: notes })
    assert.equal(report.ok, true)
    assert.equal(report.checked, 0)
    assert.deepEqual(report.skills, [])
    assert.equal(report.summary.errors, 0)
    assert.equal(report.skipped, 1)
    assert.equal(report.target.kind, 'non-skill')
    assert.equal(report.notices[0].code, 'SKIPPED_NON_SKILL_MARKDOWN')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
