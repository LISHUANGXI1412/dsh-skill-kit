// Host tool definitions for dsh-skill-kit.
//
// Every tool returns a JSON string instead of throwing for user-input mistakes,
// so the model always gets a structured result and a next step. Unexpected
// filesystem failures still surface as tool errors.
//
// `skill_generate` is the primary tool: it is generation-first and lint-gated.
// Its default gate blocks only lint errors; `strict: true` also blocks warnings,
// and infos never block. `skill_scaffold` is kept for compatibility but is
// deprecated in favor of `skill_generate`; `skill_lint` remains the independent
// verifier.

import { readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { findProjectRoot, listBundleResources } from './discover.js'
import {
  GenerateExistsError,
  lintBlocksWrite,
  lintGateMessage,
  lintGeneratedPlan,
  lintGeneratedSkill,
  planSkillGeneration,
  resolveGenerateDirectoryInfo,
  writeGeneratedSkill,
} from './generate.js'
import { lintSkill, SKILL_NAME } from './lint.js'
import { buildReport } from './report.js'
import { planScaffold, ScaffoldExistsError, writeScaffold } from './scaffold.js'

const LINT_DESCRIPTION = [
  'Lint skill files/dirs or all: frontmatter, name, trigger + 500-char cap, structure, resources,',
  'duplicates. Returns errors/warnings/infos + hints; before publish/edit.',
].join(' ')

const GENERATE_DESCRIPTION = [
  'Generate a lint-clean skill: `<directory>/<name>/SKILL.md` + optional `references/` and `scripts/`.',
  'Dry run returns files/lint; `confirm` writes; existing dir needs `force`. Lint errors block;',
  '`strict` blocks warnings. Create/edit.',
].join(' ')

const SCAFFOLD_DESCRIPTION = [
  'Deprecated; use skill_generate. Lint-clean skeleton (`<directory>/<name>/SKILL.md`,',
  'optional `references/`/`scripts/`); refuses existing.',
].join(' ')

const TEXT_OUTPUT = Object.freeze({
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
})

/**
 * Build the host tools.
 *
 * @param {object} ctx - host plugin context.
 * @param {{
 *   cwd?: string,
 *   dshHome?: string,
 *   agentsHome?: string,
 *   skillRoots?: string[],
 *   maxSkills?: number,
 * }} settings - plugin configuration.
 * @returns {Array<Record<string, unknown>>}
 */
export function createTools(ctx, settings = {}) {
  return [
    {
      name: 'skill_lint',
      description: LINT_DESCRIPTION,
      parameters: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description:
              'SKILL.md, skill dir, or dir of skills; omit for all.',
          },
          cwd: {
            type: 'string',
            description:
              'Relative-path/.git base.',
          },
          maxSkills: {
            type: 'number',
            description: 'Max (1-500).',
          },
        },
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      timeoutMs: 30000,
      isConcurrencySafe: () => true,
      async execute(args = {}, exec) {
        const cwd = await resolveCwd(ctx, exec, args.cwd, settings)
        const report = await buildReport({
          target: typeof args.target === 'string' ? args.target : null,
          cwd,
          dshHome: settings.dshHome,
          agentsHome: settings.agentsHome,
          extraRoots: settings.skillRoots,
          maxSkills: args.maxSkills ?? settings.maxSkills,
        })
        return JSON.stringify(report, null, 2)
      },
    },
    {
      name: 'skill_generate',
      description: GENERATE_DESCRIPTION,
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Kebab-case.',
          },
          description: {
            type: 'string',
            description:
              'Output + trigger; weak trigger fixed.',
          },
          title: {
            type: 'string',
            description: 'Optional H1.',
          },
          whenToUse: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional; from description.',
          },
          procedure: {
            type: 'array',
            items: { type: 'string' },
            description: 'Required ordered steps.',
          },
          references: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: {
                  type: 'string',
                  description: 'Under references/; default title.',
                },
                title: { type: 'string', description: 'Heading.' },
                whenToRead: { type: 'string', description: '"Read it when ...".' },
                content: {
                  type: 'string',
                  description: 'Markdown; optional.',
                },
              },
              additionalProperties: false,
            },
            description: 'Optional.',
          },
          scripts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: {
                  type: 'string',
                  description: 'Under scripts/; default description.',
                },
                description: { type: 'string', description: 'Purpose + when to run.' },
                content: { type: 'string', description: 'Source; omit for stub.' },
              },
              additionalProperties: false,
            },
            description: 'Optional.',
          },
          language: {
            type: 'string',
            enum: ['en', 'zh'],
            description: 'Language "en"/"zh" (default "en").',
          },
          directory: {
            type: 'string',
            description:
              'Root; default <workspace>/.dsh/skills or $DSH_HOME/skills.',
          },
          cwd: {
            type: 'string',
            description: 'Relative-path base.',
          },
          confirm: {
            type: 'boolean',
            description: 'true writes; else dry run.',
          },
          force: {
            type: 'boolean',
            description: 'Replace existing.',
          },
          strict: {
            type: 'boolean',
            description:
              'true blocks warnings.',
          },
        },
        required: ['name', 'description', 'procedure'],
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      timeoutMs: 30000,
      isConcurrencySafe: () => false,
      async execute(args = {}, exec) {
        const name = String(args.name ?? '').trim()
        if (!SKILL_NAME.test(name)) {
          return errorResult(
            'INVALID_NAME',
            `"${name}" is not a valid skill name; use lowercase kebab-case such as "my-skill".`,
          )
        }

        const description = String(args.description ?? '').trim()
        if (description === '') {
          return errorResult('INVALID_DESCRIPTION', 'A non-empty description is required.')
        }

        const confirm = args.confirm === true
        const force = args.force === true
        const strict = args.strict === true

        let plan
        try {
          plan = planSkillGeneration({
            name,
            description,
            title: args.title,
            whenToUse: args.whenToUse,
            procedure: args.procedure,
            references: args.references,
            scripts: args.scripts,
            language: args.language,
          })
        } catch (error) {
          return errorResult('INVALID_SPEC', error instanceof Error ? error.message : String(error))
        }

        const cwd = await resolveCwd(ctx, exec, args.cwd, settings)
        const resolved = await resolveGenerateDirectoryInfo({
          directory: args.directory,
          cwd,
          dshHome: settings.dshHome,
        })
        const directory = resolved.directory
        const skillDir = join(directory, plan.name)
        const lint = lintGeneratedPlan(plan, skillDir)

        const blocked = lintBlocksWrite(lint, strict)
        const payload = {
          name: plan.name,
          title: plan.title,
          language: plan.language,
          description: plan.description,
          descriptionAdjusted: plan.descriptionAdjusted,
          directory,
          directorySource: resolved.source,
          skillDir,
          strict,
          blocked,
          warnings: plan.warnings,
          files: plan.files.map((file) => ({
            path: file.path,
            chars: file.content.length,
            content: file.content,
          })),
          lint: { summary: lint.summary, problems: lint.problems },
        }

        // Errors always block; warnings block only with strict: true; infos never
        // block. The complete lint report is returned either way, so the caller can
        // see exactly what is informational and what stopped the write.
        if (blocked) {
          return JSON.stringify(
            {
              ok: false,
              dryRun: !confirm,
              ...payload,
              error: {
                code: 'LINT_FAILED',
                message: lintGateMessage(lint, strict),
                blockedBy: {
                  errors: lint.summary.errors,
                  warnings: lint.summary.warnings,
                  infos: lint.summary.infos,
                },
              },
              next: 'Fix the blocking problems and call skill_generate again; warnings and infos alone do not block unless strict is true.',
            },
            null,
            2,
          )
        }

        if (!confirm) {
          return JSON.stringify(
            {
              ok: true,
              dryRun: true,
              ...payload,
              next: 'Review the preview, then call skill_generate again with confirm: true to write it (add force: true to replace an existing directory). The default root is <workspace>/.dsh/skills when a session workspace exists, otherwise $DSH_HOME/skills; pass directory to choose explicitly.',
            },
            null,
            2,
          )
        }

        let written
        try {
          written = await writeGeneratedSkill({ directory, plan, force })
        } catch (error) {
          if (error instanceof GenerateExistsError) {
            return errorResult('SKILL_EXISTS', error.message, { skillDir: error.skillDir })
          }
          return errorResult(
            'WRITE_FAILED',
            `The skill could not be written: ${error instanceof Error ? error.message : String(error)}`,
            { skillDir },
          )
        }

        let writtenLint
        try {
          writtenLint = await lintGeneratedSkill(written.skillDir)
        } catch (error) {
          return errorResult(
            'LINT_FAILED',
            `The skill was written but could not be re-linted: ${error instanceof Error ? error.message : String(error)}`,
            { skillDir: written.skillDir },
          )
        }
        return JSON.stringify(
          {
            ok: true,
            dryRun: false,
            ...payload,
            skillDir: written.skillDir,
            created: written.created.map((path) => relative(written.skillDir, path).split('\\').join('/')),
            replaced: written.replaced,
            lint: { summary: writtenLint.summary, problems: writtenLint.problems },
            next: 'Run skill_lint on the new directory and load-test it with a realistic request.',
          },
          null,
          2,
        )
      },
    },
    {
      name: 'skill_scaffold',
      description: SCAFFOLD_DESCRIPTION,
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Kebab-case.',
          },
          description: {
            type: 'string',
            description:
              'Purpose + trigger.',
          },
          directory: {
            type: 'string',
            description:
              'Root; default <project>/.dsh/skills.',
          },
          cwd: {
            type: 'string',
            description: 'Relative-path base.',
          },
          withReferences: {
            type: 'boolean',
            description: 'references/example.md (default true).',
          },
          withScripts: {
            type: 'boolean',
            description: 'scripts/example.mjs (default false).',
          },
        },
        required: ['name', 'description'],
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      timeoutMs: 20000,
      isConcurrencySafe: () => false,
      async execute(args = {}, exec) {
        const name = String(args.name ?? '').trim()
        if (!SKILL_NAME.test(name)) {
          return errorResult(
            'INVALID_NAME',
            `"${name}" is not a valid skill name; use lowercase kebab-case such as "my-skill".`,
          )
        }

        const description = String(args.description ?? '').trim()
        if (description === '') {
          return errorResult('INVALID_DESCRIPTION', 'A non-empty description is required.')
        }

        const cwd = await resolveCwd(ctx, exec, args.cwd, settings)
        const directory = await resolveSkillDirectory(args.directory, cwd)

        let plan
        try {
          plan = planScaffold({
            name,
            description,
            withReferences: args.withReferences !== false,
            withScripts: args.withScripts === true,
          })
        } catch (error) {
          return errorResult('INVALID_INPUT', error instanceof Error ? error.message : String(error))
        }

        let written
        try {
          written = await writeScaffold({ directory, plan })
        } catch (error) {
          if (error instanceof ScaffoldExistsError) {
            return errorResult('SKILL_EXISTS', error.message, { skillDir: error.skillDir })
          }
          throw error
        }

        const skillFile = join(written.skillDir, 'SKILL.md')
        const text = await readFile(skillFile, 'utf8')
        const existingResources = await listBundleResources(written.skillDir)
        const lint = lintSkill({
          text,
          path: skillFile,
          directory: written.skillDir,
          existingResources,
        })

        return JSON.stringify(
          {
            ok: true,
            skillDir: written.skillDir,
            created: written.created.map((path) => relative(written.skillDir, path).split('\\').join('/')),
            description: plan.description,
            descriptionAdjusted: plan.descriptionAdjusted,
            warnings: plan.warnings,
            lint: { summary: lint.summary, problems: lint.problems },
            next: 'Replace the placeholder text in SKILL.md, then run skill_lint on the new directory.',
          },
          null,
          2,
        )
      },
    },
  ]
}

async function resolveCwd(ctx, exec, explicit, settings) {
  if (typeof explicit === 'string' && explicit.trim() !== '') return resolve(explicit.trim())
  try {
    // New DSH (cordis 4.2) throws on `ctx.<service>` access unless the plugin
    // declared that service in `inject`; `ctx.get()` reads it without inject.
    // This plugin only injects `tools`, so the old `ctx.workingDirectory`
    // access threw here and was swallowed by the catch, silently ignoring the
    // session working directory.
    const workingDirectory = typeof ctx?.get === 'function' ? ctx.get('workingDirectory') : ctx?.workingDirectory
    if (exec?.agent !== undefined && workingDirectory !== undefined && workingDirectory !== null) {
      const cwd = await workingDirectory.ensure(exec.agent, exec.signal)
      if (typeof cwd === 'string' && cwd !== '') return resolve(cwd)
    }
  } catch {
    // Working-directory resolution is best-effort; fall back to configuration.
  }
  return resolve(settings.cwd || process.cwd())
}

async function resolveSkillDirectory(directory, cwd) {
  if (typeof directory === 'string' && directory.trim() !== '') return resolve(cwd, directory.trim())
  const projectRoot = await findProjectRoot(cwd)
  return join(projectRoot, '.dsh', 'skills')
}

function errorResult(code, message, extra = {}) {
  return JSON.stringify({ ok: false, error: { code, message }, ...extra }, null, 2)
}
