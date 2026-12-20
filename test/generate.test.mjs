import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  GenerateExistsError,
  lintBlocksWrite,
  lintGateMessage,
  lintGeneratedPlan,
  planSkillGeneration,
  resolveGenerateDirectory,
  resolveGenerateDirectoryInfo,
  writeGeneratedSkill,
} from '../lib/generate.js'
import { createTools } from '../lib/tools.js'

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

const EN_SPEC = {
  name: 'release-notes',
  description:
    'Draft release notes from merged pull requests. Use when the user asks for release notes or a changelog.',
  title: 'Release Notes',
  whenToUse: ['The user asks for a changelog or a release announcement.'],
  procedure: [
    'Collect the merged pull requests since the last release tag.',
    'Group the changes by type and drop internal-only entries.',
    'Write the note and verify every entry links to a real pull request.',
  ],
  references: [
    {
      path: 'references/policy.md',
      title: 'Release note policy',
      whenToRead: 'the repository defines its own changelog categories',
      content: '# Release note policy\n\nUse the repository categories in this order: features, fixes, maintenance.\n',
    },
  ],
  scripts: [
    {
      path: 'scripts/collect.mjs',
      description: 'List merged pull requests since a tag.',
      content: '#!/usr/bin/env node\nconsole.log("collect")\n',
    },
  ],
  language: 'en',
}

const ZH_SPEC = {
  name: 'release-notes-zh',
  description:
    '根据已合并的 PR 生成发布说明，并按类别整理变更。当用户要求发布说明或变更日志时使用。',
  procedure: ['收集上一个发布标签之后的合并 PR。', '按变更类型分组，删掉仅内部可见的条目。', '写出说明，并核对每个条目都链接到真实 PR。'],
  references: [{ path: 'references/policy.md', title: '发布说明规范', whenToRead: '仓库自定义了变更类别' }],
  language: 'zh',
}

function lintPlanFiles(plan) {
  return lintGeneratedPlan(plan, join(PACKAGE_ROOT, 'skills', plan.name))
}

function codes(result) {
  return result.problems.map((problem) => problem.code)
}

function makeTools(settings = {}) {
  const ctx = { workingDirectory: { ensure: async () => PACKAGE_ROOT } }
  return Object.fromEntries(
    createTools(ctx, { cwd: PACKAGE_ROOT, maxSkills: 50, ...settings }).map((tool) => [tool.name, tool]),
  )
}

test('planSkillGeneration renders a complete, lint-clean English bundle', () => {
  const plan = planSkillGeneration(EN_SPEC)
  assert.equal(plan.name, 'release-notes')
  assert.equal(plan.title, 'Release Notes')
  assert.equal(plan.language, 'en')
  assert.equal(plan.descriptionAdjusted, false)
  assert.deepEqual(
    plan.files.map((file) => file.path),
    ['SKILL.md', 'references/policy.md', 'scripts/collect.mjs'],
  )

  const skill = plan.files[0].content
  assert.match(skill, /^---\nname: release-notes\n/)
  assert.match(skill, /This skill produces Release Notes and proves it with the procedure below\./)
  assert.doesNotMatch(skill, /catalog request/i)
  assert.match(skill, /## When to use/)
  assert.match(skill, /## Procedure/)
  assert.match(skill, /## References/)
  assert.match(skill, /## Scripts/)
  assert.match(skill, /## Self-check/)
  assert.match(skill, /`references\/policy\.md`/)
  assert.match(skill, /`scripts\/collect\.mjs`/)

  const lint = lintPlanFiles(plan)
  assert.equal(lint.summary.errors, 0)
  assert.equal(lint.summary.warnings, 0)
  assert.equal(lint.summary.total, 0)
  assert.equal(lint.name, 'release-notes')
})

test('planSkillGeneration renders Chinese section labels and stays lint-clean', () => {
  const plan = planSkillGeneration(ZH_SPEC)
  assert.equal(plan.language, 'zh')
  const skill = plan.files[0].content
  assert.match(skill, /本技能产出/)
  assert.doesNotMatch(skill, /目录里的那句描述/)
  assert.doesNotMatch(skill, /catalog/i)
  assert.match(skill, /## 何时使用/)
  assert.match(skill, /## 步骤/)
  assert.match(skill, /## 参考资料/)
  assert.match(skill, /## 自检/)
  assert.equal(lintPlanFiles(plan).summary.total, 0)
})

test('the generator appends a missing trigger and rewrites a weak opening', () => {
  const appended = planSkillGeneration({
    name: 'release-notes',
    description: 'Drafts release notes from merged pull requests.',
    procedure: ['Collect the merged pull requests.', 'Write and verify the note.'],
  })
  assert.equal(appended.descriptionAdjusted, true)
  assert.match(appended.description, /Use when the user asks about Release Notes/i)
  assert.equal(lintPlanFiles(appended).summary.total, 0)

  const rewritten = planSkillGeneration({
    name: 'release-notes',
    description: 'This skill drafts release notes from merged pull requests. Use when the user asks for a changelog.',
    procedure: ['Collect the merged pull requests.', 'Write and verify the note.'],
  })
  assert.equal(rewritten.descriptionAdjusted, true)
  assert.doesNotMatch(rewritten.description, /^This skill/i)
  assert.equal(lintPlanFiles(rewritten).summary.total, 0)
})

test('the description trigger is derived from the spec content, not a placeholder', () => {
  const plan = planSkillGeneration({ ...EN_SPEC, description: 'Draft release notes from merged pull requests.' })
  assert.equal(lintPlanFiles(plan).summary.total, 0)
  const planZh = planSkillGeneration({ ...ZH_SPEC, description: '根据已合并的 PR 生成发布说明。' })
  assert.equal(planZh.descriptionAdjusted, true)
  assert.match(planZh.description, /当用户/)
  assert.equal(lintPlanFiles(planZh).summary.total, 0)
})

test('the generator rejects specs that would produce a lint problem', () => {
  assert.throws(() => planSkillGeneration({ ...EN_SPEC, name: 'Bad Name' }), /Invalid skill name/)
  assert.throws(() => planSkillGeneration({ ...EN_SPEC, description: '  ' }), /non-empty description/)
  assert.throws(() => planSkillGeneration({ ...EN_SPEC, description: 'Use when x.' }), /at least/)
  assert.throws(() => planSkillGeneration({ ...EN_SPEC, procedure: [] }), /procedure/)
  assert.throws(
    () => planSkillGeneration({ ...EN_SPEC, procedure: ['Do the work TODO.'] }),
    /placeholder marker/,
  )
  assert.throws(
    () => planSkillGeneration({ ...EN_SPEC, procedure: ['Open C:\\Users\\me\\input.txt'] }),
    /absolute local path/,
  )
  assert.throws(
    () => planSkillGeneration({ ...EN_SPEC, procedure: ['Run the suite:\n```bash\nnpm test'] }),
    /code fence/,
  )
  assert.throws(
    () =>
      planSkillGeneration({
        ...EN_SPEC,
        references: [{ path: '../outside.md', title: 'Escape' }],
      }),
    /inside the skill directory/,
  )
  assert.throws(() => planSkillGeneration({ ...EN_SPEC, language: 'fr' }), /Unsupported language/)
})

test('a long body without references is automatically split into references/', () => {
  const step = 'Inspect one generated artifact, compare it with the expected output, and record the difference for the reviewer.'
  const procedure = Array.from({ length: 45 }, (_, index) => `${index + 1}. ${step}`)
  const plan = planSkillGeneration({ ...EN_SPEC, procedure, references: [], scripts: [] })
  assert.deepEqual(
    plan.files.map((file) => file.path),
    ['SKILL.md', 'references/detail.md'],
  )
  assert.equal(plan.warnings[0].code, 'REFERENCES_AUTO_SPLIT')
  const lint = lintPlanFiles(plan)
  assert.equal(lint.summary.total, 0)
  assert.ok(!codes(lint).includes('PROGRESSIVE_DISCLOSURE'))
})

test('minimal specs, quoted descriptions, and shorthand resources stay lint-clean', () => {
  const minimal = planSkillGeneration({
    name: 'quote-skill',
    description: 'Explain "quoted" values in YAML. Use when a value contains quotes.',
    procedure: ['Quote the value.', 'Parse it back and compare.'],
  })
  assert.deepEqual(
    minimal.files.map((file) => file.path),
    ['SKILL.md'],
  )
  assert.match(minimal.files[0].content, /description: "Explain \\"quoted\\" values/)
  assert.equal(lintPlanFiles(minimal).summary.total, 0)

  const resources = planSkillGeneration({
    ...EN_SPEC,
    references: ['Release note policy'],
    scripts: [{ name: 'collect', description: 'Collect merged pull requests.' }],
  })
  assert.deepEqual(
    resources.files.map((file) => file.path),
    ['SKILL.md', 'references/release-note-policy.md', 'scripts/collect.mjs'],
  )
  assert.equal(lintPlanFiles(resources).summary.total, 0)
})

test('the lint gate blocks errors always, warnings only in strict mode, and infos never', () => {
  const infosOnly = { summary: { errors: 0, warnings: 0, infos: 3 } }
  assert.equal(lintBlocksWrite(infosOnly, false), false)
  assert.equal(lintBlocksWrite(infosOnly, true), false)
  assert.match(lintGateMessage(infosOnly, false), /No blocking lint problems/)

  const warnings = { summary: { errors: 0, warnings: 2, infos: 1 } }
  assert.equal(lintBlocksWrite(warnings, false), false)
  assert.equal(lintBlocksWrite(warnings, true), true)
  assert.match(lintGateMessage(warnings, true), /2 lint warning/)

  const errors = { summary: { errors: 1, warnings: 2, infos: 3 } }
  assert.equal(lintBlocksWrite(errors, false), true)
  assert.equal(lintBlocksWrite(errors, true), true)
  assert.match(lintGateMessage(errors, false), /1 lint error/)
})

test('warnings do not block writing by default but strict mode blocks them', async () => {
  const tools = makeTools()
  const defaultRoot = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-gate-default-'))
  const strictRoot = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-gate-strict-'))
  // 70 characters: passes the kebab-case grammar but trips NAME_TOO_LONG.
  const longName = 'skill-' + 'x'.repeat(64)
  try {
    const preview = JSON.parse(
      await tools.skill_generate.execute({ ...EN_SPEC, name: longName, directory: defaultRoot }, {}),
    )
    assert.equal(preview.ok, true)
    assert.equal(preview.blocked, false)
    assert.equal(preview.strict, false)
    assert.ok(preview.lint.summary.warnings >= 1)
    assert.ok(preview.lint.problems.some((problem) => problem.code === 'NAME_TOO_LONG'))

    const written = JSON.parse(
      await tools.skill_generate.execute({ ...EN_SPEC, name: longName, directory: defaultRoot, confirm: true }, {}),
    )
    assert.equal(written.ok, true)
    assert.equal(written.blocked, false)
    await stat(join(defaultRoot, longName, 'SKILL.md'))

    const strict = JSON.parse(
      await tools.skill_generate.execute(
        { ...EN_SPEC, name: longName, directory: strictRoot, confirm: true, strict: true },
        {},
      ),
    )
    assert.equal(strict.ok, false)
    assert.equal(strict.error.code, 'LINT_FAILED')
    assert.match(strict.error.message, /strict mode/)
    assert.ok(strict.error.blockedBy.warnings >= 1)
    await assert.rejects(() => stat(join(strictRoot, longName)))
  } finally {
    await rm(defaultRoot, { recursive: true, force: true })
    await rm(strictRoot, { recursive: true, force: true })
  }
})

test('writeGeneratedSkill publishes atomically and honors force', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-generate-'))
  try {
    const plan = planSkillGeneration(EN_SPEC)
    const first = await writeGeneratedSkill({ directory: root, plan })
    assert.equal(first.replaced, false)
    assert.equal(first.created.length, 3)
    const skillFile = join(root, 'release-notes', 'SKILL.md')
    assert.match(await readFile(skillFile, 'utf8'), /Collect the merged pull requests/)

    await assert.rejects(
      () => writeGeneratedSkill({ directory: root, plan }),
      (error) => error instanceof GenerateExistsError && error.code === 'SKILL_EXISTS',
    )

    const changed = planSkillGeneration({
      ...EN_SPEC,
      procedure: ['Read the release branch.', 'Write the note and verify it.'],
    })
    const replaced = await writeGeneratedSkill({ directory: root, plan: changed, force: true })
    assert.equal(replaced.replaced, true)
    const text = await readFile(skillFile, 'utf8')
    assert.match(text, /Read the release branch/)
    assert.doesNotMatch(text, /Collect the merged pull requests/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('resource paths are canonicalized and Windows-ambiguous names are rejected', () => {
  const canonical = planSkillGeneration({
    ...EN_SPEC,
    scripts: [],
    references: [{ path: 'references//notes/./my policy.md', title: 'Policy' }],
  })
  assert.deepEqual(
    canonical.files.map((file) => file.path),
    ['SKILL.md', 'references/notes/my policy.md'],
  )
  assert.ok(!codes(lintPlanFiles(canonical)).includes('RESOURCE_MISSING'))

  for (const bad of [
    ['references/a:b.md', /Windows cannot store/],
    ['references/a?.md', /Windows cannot store/],
    ['references/.. /x.md', /trailing space or dot/],
    ['references/./../x.md', /inside the skill directory/],
    ['references/CON/x.md', /reserved name/],
  ]) {
    assert.throws(
      () => planSkillGeneration({ ...EN_SPEC, references: [{ path: bad[0], title: 'Bad' }] }),
      bad[1],
    )
  }
})

test('writeGeneratedSkill verifies the on-disk lint and rolls back a broken write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-verify-'))
  try {
    const good = planSkillGeneration(EN_SPEC)
    await writeGeneratedSkill({ directory: root, plan: good })
    const original = await readFile(join(root, 'release-notes', 'SKILL.md'), 'utf8')

    const broken = planSkillGeneration(EN_SPEC)
    broken.files = broken.files.map((file) =>
      file.path === 'SKILL.md'
        ? { ...file, content: file.content + '\nSee `references/missing.md` for details.\n' }
        : file,
    )
    await assert.rejects(
      () => writeGeneratedSkill({ directory: root, plan: broken, force: true }),
      (error) => error instanceof Error && error.code === 'GENERATED_SKILL_INVALID',
    )
    assert.equal(await readFile(join(root, 'release-notes', 'SKILL.md'), 'utf8'), original)

    const freshRoot = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-verify-new-'))
    try {
      await assert.rejects(
        () => writeGeneratedSkill({ directory: freshRoot, plan: broken }),
        (error) => error instanceof Error && error.code === 'GENERATED_SKILL_INVALID',
      )
      await assert.rejects(() => stat(join(freshRoot, 'release-notes')))
    } finally {
      await rm(freshRoot, { recursive: true, force: true })
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('staging and backups stay outside the scanned skills root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-scratch-'))
  try {
    const plan = planSkillGeneration(EN_SPEC)
    await writeGeneratedSkill({ directory: root, plan })
    assert.deepEqual(await readdir(root), ['release-notes'])
    const parent = await readdir(dirname(root))
    assert.ok(!parent.some((name) => name.startsWith(`.${root.split(/[\\/]/).pop()}.tmp-`)))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an installation-directory cwd falls back to the user-global root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-install-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-install-home-'))
  try {
    const installCwd = join(root, 'DSH NEXT', 'resources', 'app.asar')
    const info = await resolveGenerateDirectoryInfo({ cwd: installCwd, dshHome })
    assert.deepEqual(info, { directory: join(dshHome, 'skills'), source: 'default-global' })

    // A bare app root has no resources/app segment; the bundle marker on disk
    // must still identify it as an installation directory.
    const bareRoot = join(root, 'DSH NEXT')
    await mkdir(join(bareRoot, 'resources'), { recursive: true })
    await writeFile(join(bareRoot, 'resources', 'app.asar'), '', 'utf8')
    const bare = await resolveGenerateDirectoryInfo({ cwd: bareRoot, dshHome })
    assert.deepEqual(bare, { directory: join(dshHome, 'skills'), source: 'default-global' })

    // Official npm/CLI installation path: cwd inside node_modules/@deepseek-ai/dsh.
    const officialInstall = join(root, 'node_modules', '@deepseek-ai', 'dsh', 'lib')
    await mkdir(officialInstall, { recursive: true })
    const official = await resolveGenerateDirectoryInfo({ cwd: officialInstall, dshHome })
    assert.deepEqual(official, { directory: join(dshHome, 'skills'), source: 'default-global' })
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  }
})

test('hazard checks cover title, whenToRead, reference title, and script content', () => {
  assert.throws(() => planSkillGeneration({ ...EN_SPEC, title: 'TODO Notes' }), /placeholder marker/)
  assert.throws(
    () => planSkillGeneration({ ...EN_SPEC, title: 'C:\\Users\\me\\notes' }),
    /absolute local path/,
  )
  assert.throws(
    () =>
      planSkillGeneration({
        ...EN_SPEC,
        references: [{ ...EN_SPEC.references[0], whenToRead: 'read references/checklist.md first' }],
      }),
    /bundle path/,
  )
  assert.throws(
    () =>
      planSkillGeneration({
        ...EN_SPEC,
        references: [{ ...EN_SPEC.references[0], title: 'TODO reference' }],
      }),
    /placeholder marker/,
  )
  assert.throws(
    () =>
      planSkillGeneration({
        ...EN_SPEC,
        scripts: [{ ...EN_SPEC.scripts[0], content: '#!/usr/bin/env node\n// TODO implement\n' }],
      }),
    /placeholder marker/,
  )
})

test('resolveGenerateDirectory reports workspace, profile fallback, and explicit sources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-resolve-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-resolve-home-'))
  try {
    const workspace = await resolveGenerateDirectoryInfo({ cwd: root, dshHome })
    assert.deepEqual(workspace, { directory: join(root, '.dsh', 'skills'), source: 'cwd' })
    assert.equal(await resolveGenerateDirectory({ cwd: root, dshHome }), workspace.directory)

    const explicit = await resolveGenerateDirectoryInfo({ cwd: root, directory: 'custom-skills', dshHome })
    assert.deepEqual(explicit, { directory: join(root, 'custom-skills'), source: 'explicit' })

    // The normal Host-tool path only knows the running profile, so the default is
    // the user-global root and must never nest a skill inside the profile.
    const profileCwd = join(root, '.dsh', 'profiles', 'clean')
    await mkdir(profileCwd, { recursive: true })
    const profileDefault = await resolveGenerateDirectoryInfo({ cwd: profileCwd, dshHome })
    assert.deepEqual(profileDefault, { directory: join(dshHome, 'skills'), source: 'default-global' })
    assert.doesNotMatch(profileDefault.directory.replace(/\\/g, '/'), /\.dsh\/profiles\//)

    const profileExplicit = await resolveGenerateDirectoryInfo({
      cwd: profileCwd,
      directory: 'E:/explicit-skills',
      dshHome,
    })
    assert.deepEqual(profileExplicit, { directory: 'E:\\explicit-skills', source: 'explicit' })
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  }
})

test('skill_generate uses the session workspace when the host provides it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-tool-default-'))
  try {
    const ctx = { workingDirectory: { ensure: async () => root } }
    const tools = Object.fromEntries(
      createTools(ctx, { cwd: PACKAGE_ROOT, maxSkills: 50 }).map((tool) => [tool.name, tool]),
    )
    const result = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC }, { agent: 'test-agent' }))
    assert.equal(result.ok, true)
    assert.equal(result.dryRun, true)
    assert.equal(result.directory, join(root, '.dsh', 'skills'))
    assert.equal(result.directorySource, 'cwd')
    assert.equal(result.skillDir, join(root, '.dsh', 'skills', 'release-notes'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('skill_generate defaults to the user-global root when no session workspace is available', async () => {
  const profileRoot = join(tmpdir(), `dsh-skill-kit-profile-${Date.now()}`)
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-global-home-'))
  try {
    await mkdir(join(profileRoot, '.dsh', 'profiles', 'clean'), { recursive: true })
    const profileCwd = join(profileRoot, '.dsh', 'profiles', 'clean')
    const tools = Object.fromEntries(
      createTools({}, { cwd: profileCwd, dshHome, maxSkills: 50 }).map((tool) => [tool.name, tool]),
    )
    const result = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC }, {}))
    assert.equal(result.ok, true)
    assert.equal(result.dryRun, true)
    assert.equal(result.directory, join(dshHome, 'skills'))
    assert.equal(result.directorySource, 'default-global')
    assert.equal(result.skillDir, join(dshHome, 'skills', 'release-notes'))
    assert.doesNotMatch(result.skillDir.replace(/\\/g, '/'), /\.dsh\/profiles\//)
  } finally {
    await rm(profileRoot, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  }
})

test('skill_generate defaults to a dry run that writes nothing', async () => {
  const tools = makeTools()
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-tool-generate-'))
  try {
    const result = JSON.parse(
      await tools.skill_generate.execute({ ...EN_SPEC, directory: root, confirm: false }, {}),
    )
    assert.equal(result.ok, true)
    assert.equal(result.dryRun, true)
    assert.equal(result.directory, root)
    assert.equal(result.directorySource, 'explicit')
    assert.equal(result.files.length, 3)
    assert.equal(result.lint.summary.total, 0)
    assert.match(result.files[0].content, /## Procedure/)
    await assert.rejects(() => stat(join(root, 'release-notes')))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('skill_generate writes on confirm, refuses an existing skill, then force replaces it', async () => {
  const tools = makeTools()
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-tool-generate-'))
  try {
    const first = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC, directory: root, confirm: true }, {}))
    assert.equal(first.ok, true)
    assert.equal(first.dryRun, false)
    assert.equal(first.replaced, false)
    assert.deepEqual(first.created, ['SKILL.md', 'references/policy.md', 'scripts/collect.mjs'])
    const written = await readFile(join(root, 'release-notes', 'SKILL.md'), 'utf8')
    assert.match(written, /name: release-notes/)

    const second = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC, directory: root, confirm: true }, {}))
    assert.equal(second.ok, false)
    assert.equal(second.error.code, 'SKILL_EXISTS')

    const forced = JSON.parse(
      await tools.skill_generate.execute(
        {
          ...EN_SPEC,
          procedure: ['Read the release branch.', 'Write the note and verify it.'],
          directory: root,
          confirm: true,
          force: true,
        },
        {},
      ),
    )
    assert.equal(forced.ok, true)
    assert.equal(forced.replaced, true)
    assert.match(await readFile(join(root, 'release-notes', 'SKILL.md'), 'utf8'), /Read the release branch/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('skill_generate returns readable errors instead of throwing', async () => {
  const tools = makeTools()
  const badName = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC, name: 'Bad Name' }, {}))
  assert.equal(badName.ok, false)
  assert.equal(badName.error.code, 'INVALID_NAME')

  const badDescription = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC, description: ' ' }, {}))
  assert.equal(badDescription.error.code, 'INVALID_DESCRIPTION')

  const badProcedure = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC, procedure: [] }, {}))
  assert.equal(badProcedure.error.code, 'INVALID_SPEC')
  assert.match(badProcedure.error.message, /procedure/)

  const hazardous = JSON.parse(await tools.skill_generate.execute({ ...EN_SPEC, procedure: ['Do the work TODO.'] }, {}))
  assert.equal(hazardous.error.code, 'INVALID_SPEC')
  assert.match(hazardous.error.message, /placeholder marker/)
})
