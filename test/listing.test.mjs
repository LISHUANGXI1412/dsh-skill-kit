import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectSkills,
  extractTitle,
  firstLine,
  listSkills,
} from '../lib/listing.js'

const ALPHA = [
  '---',
  'name: alpha',
  'description: "Alpha produces a release note from merged pull requests. Use when the user asks for release notes."',
  '---',
  '',
  '# Alpha Notes',
  '',
  'Alpha keeps the release workflow in one place so the model can follow it.',
  '',
  '## Procedure',
  '',
  '1. Collect the merged pull requests.',
  '2. Write the note and verify it.',
].join('\n')

const BETA = [
  '---',
  'name: beta',
  'description: "Beta repairs a broken SKILL.md. Use when the user asks to fix a skill."',
  '---',
  '',
  'Beta body starts here and is long enough for the picker body-size field.',
].join('\n')

function descriptor(source, path, rank) {
  return { source, path, rank }
}

function discoverFrom(map) {
  return async (root) => ({ exists: true, skills: map[root.source] ?? [] })
}

function skillEntry(directory, name, flat = false) {
  return {
    name,
    path: join(directory, flat ? `${name}.md` : 'SKILL.md'),
    directory,
    flat,
    rootPath: directory,
    source: 'test',
    rank: 100,
  }
}

test('collectSkills formats title, first description line, body size, and root groups', async () => {
  const entries = [skillEntry('/skills/project', 'alpha'), skillEntry('/skills/user', 'beta', true)]
  const readText = async (path) => {
    if (path.endsWith('SKILL.md')) return ALPHA
    return BETA
  }
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [
      descriptor('project-dsh', '/skills/project', 100),
      descriptor('project-agents', '/skills/agents', 200),
      descriptor('user-dsh', '/skills/user', 400),
    ],
    discover: discoverFrom({
      'project-dsh': [entries[0]],
      'project-agents': [],
      'user-dsh': [entries[1]],
    }),
    readText,
  })

  assert.equal(result.ok, true)
  assert.equal(result.skills.length, 2)
  const alpha = result.skills.find((skill) => skill.name === 'alpha')
  assert.equal(alpha.title, 'Alpha Notes')
  assert.equal(alpha.descriptionFirstLine, 'Alpha produces a release note from merged pull requests. Use when the user asks for release notes.')
  assert.equal(alpha.dir, '/skills/project')
  assert.equal(alpha.root, '/skills/project')
  assert.equal(alpha.source, 'project-dsh')
  assert.equal(alpha.rank, 100)
  assert.equal(alpha.flat, false)
  assert.ok(alpha.bodyChars > 100)

  assert.equal(result.groups.length, 3)
  assert.deepEqual(result.groups.map((group) => group.count), [1, 0, 1])
  assert.deepEqual(result.groups.map((group) => group.source), ['project-dsh', 'project-agents', 'user-dsh'])
  assert.equal(result.groups[0].skills[0].name, 'alpha')
  assert.equal(result.groups[2].skills[0].name, 'beta')
})

test('collectSkills returns a clean empty state when no skill is discovered', async () => {
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [descriptor('project-dsh', '/skills/project', 100)],
    discover: async () => ({ exists: false, skills: [] }),
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.skills, [])
  assert.deepEqual(result.errors, [])
  assert.equal(result.truncated, false)
  assert.equal(result.groups[0].exists, false)
  assert.equal(result.groups[0].count, 0)
  assert.equal(result.reason, undefined)
})

test('collectSkills degrades a discovery failure to an empty result with a reason', async () => {
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [descriptor('project-dsh', '/skills/project', 100)],
    discover: async () => {
      throw new Error('root disappeared')
    },
  })
  assert.equal(result.ok, false)
  assert.deepEqual(result.skills, [])
  assert.equal(result.errors.length, 1)
  assert.match(result.reason, /root disappeared/)
  assert.equal(result.groups[0].error, 'root disappeared')
})

test('collectSkills keeps working skills when only one root fails', async () => {
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [descriptor('project-dsh', '/skills/broken', 100), descriptor('user-dsh', '/skills/user', 400)],
    discover: async (root) => {
      if (root.source === 'project-dsh') throw new Error('permission denied')
      return { exists: true, skills: [skillEntry('/skills/user', 'beta', true)] }
    },
    readText: async () => BETA,
  })
  assert.equal(result.ok, true)
  assert.equal(result.skills.length, 1)
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0].message, /permission denied/)
  assert.equal(result.groups[0].error, 'permission denied')
  assert.equal(result.groups[1].count, 1)
})

test('collectSkills skips unreadable skill files and records them as errors', async () => {
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [descriptor('project-dsh', '/skills/project', 100)],
    discover: async () => ({
      exists: true,
      skills: [skillEntry('/skills/project/gone', 'gone'), skillEntry('/skills/project/kept', 'kept')],
    }),
    readText: async (path) => {
      if (path.includes('gone')) throw new Error('EACCES')
      return ALPHA
    },
  })
  assert.equal(result.skills.length, 1)
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0].message, /EACCES/)
  assert.equal(result.ok, true)
})

test('collectSkills caps the list and reports truncation', async () => {
  const entries = [skillEntry('/skills/a', 'a'), skillEntry('/skills/a', 'b'), skillEntry('/skills/a', 'c')]
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [descriptor('project-dsh', '/skills/a', 100)],
    maxSkills: 2,
    discover: async () => ({ exists: true, skills: entries }),
    readText: async () => ALPHA,
  })
  assert.equal(result.skills.length, 2)
  assert.equal(result.truncated, true)
  assert.equal(result.dropped, 1)
})

test('collectSkills treats a null maxSkills as the default, not as one skill', async () => {
  const entries = [skillEntry('/skills/a', 'a'), skillEntry('/skills/a', 'b'), skillEntry('/skills/a', 'c')]
  const result = await collectSkills({
    cwd: '/workspace',
    descriptors: [descriptor('project-dsh', '/skills/a', 100)],
    maxSkills: null,
    discover: async () => ({ exists: true, skills: entries }),
    readText: async () => ALPHA,
  })
  assert.equal(result.skills.length, 3)
  assert.equal(result.truncated, false)
  assert.equal(result.dropped, 0)
})

test('firstLine keeps one trimmed line and caps very long text', () => {
  assert.equal(firstLine('First line.\nSecond line.'), 'First line.')
  assert.equal(firstLine('  padded  \n\nmore'), 'padded')
  assert.equal(firstLine(''), '')
  const long = firstLine('x'.repeat(400))
  assert.equal(long.length, 180)
  assert.ok(long.endsWith('…'))
})

test('extractTitle reads the first H1 and ignores inline emphasis', () => {
  assert.equal(extractTitle('\n# **Release** Notes\n\nBody'), 'Release Notes')
  assert.equal(extractTitle('## Subheading only'), null)
  assert.equal(extractTitle('No heading'), null)
})

test('listSkills discovers real project, flat, and user skills and groups them by root', async () => {
  const project = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-list-project-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-list-dsh-'))
  const agentsHome = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-list-agents-'))
  try {
    await mkdir(join(project, '.git'))
    await mkdir(join(project, '.dsh', 'skills', 'alpha'), { recursive: true })
    await writeFile(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md'), ALPHA, 'utf8')
    await mkdir(join(agentsHome, 'skills'), { recursive: true })
    await writeFile(join(agentsHome, 'skills', 'beta.md'), BETA, 'utf8')

    const result = await listSkills({ cwd: project, dshHome, agentsHome })
    assert.equal(result.ok, true)
    assert.deepEqual(
      result.skills.map((skill) => skill.name),
      ['alpha', 'beta'],
    )
    const alpha = result.skills[0]
    assert.equal(alpha.source, 'project-dsh')
    assert.equal(alpha.title, 'Alpha Notes')
    assert.equal(alpha.bodyChars > 0, true)
    assert.ok(alpha.dir.endsWith(join('.dsh', 'skills', 'alpha')))

    const beta = result.skills[1]
    assert.equal(beta.source, 'user-agents')
    assert.equal(beta.flat, true)

    const nonEmpty = result.groups.filter((group) => group.count > 0)
    assert.deepEqual(
      nonEmpty.map((group) => group.source),
      ['project-dsh', 'user-agents'],
    )
    assert.equal(result.errors.length, 0)
  } finally {
    await rm(project, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
    await rm(agentsHome, { recursive: true, force: true })
  }
})
