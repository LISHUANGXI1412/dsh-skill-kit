// Host tool definitions for dsh-skill-kit.
//
// Both tools return a JSON string instead of throwing for user-input mistakes,
// so the model always gets a structured result and a next step. Unexpected
// filesystem failures still surface as tool errors.

import { readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { findProjectRoot, listBundleResources } from './discover.js'
import { lintSkill, SKILL_NAME } from './lint.js'
import { buildReport } from './report.js'
import { planScaffold, ScaffoldExistsError, writeScaffold } from './scaffold.js'

const LINT_DESCRIPTION = [
  'Lint one skill file, one skill directory, a directory of skills, or every discovered skill.',
  'A DSH skill is a directory bundle `<root>/<name>/SKILL.md` or a flat `<root>/<name>.md`;',
  'default roots are `<project>/.dsh/skills`, `<project>/.agents/skills`, `$DSH_HOME/skills`,',
  'and `~/.agents/skills`.',
  'Checks the frontmatter contract (name, description, invocation keys), the kebab-case name rule,',
  'description trigger quality and the 500-character catalog cap, body length and structure,',
  'referenced bundles resources, and duplicate names across skills.',
  'Returns errors, warnings, and infos with a concrete hint for each problem.',
  'Use before publishing a skill or after editing a SKILL.md.',
].join(' ')

const SCAFFOLD_DESCRIPTION = [
  'Create a new skill skeleton that follows the DSH skill layout:',
  '`<directory>/<name>/SKILL.md` plus optional `references/` and `scripts/` files.',
  'The generated frontmatter, trigger-focused description, procedure, and self-check sections are',
  'lint-clean, and the result includes a lint summary.',
  'Refuses to overwrite an existing skill directory.',
  'Use when the user wants to start a new skill and needs the correct structure in place.',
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
              'Optional path to a SKILL.md, a skill directory, or a directory whose direct children are skills. Omit to lint every skill under the default roots.',
          },
          cwd: {
            type: 'string',
            description:
              'Base directory for relative paths and for resolving the nearest .git project root. Defaults to the agent working directory.',
          },
          maxSkills: {
            type: 'number',
            description: 'Maximum number of discovered skills to inspect (1-500, default from plugin config).',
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
      name: 'skill_scaffold',
      description: SCAFFOLD_DESCRIPTION,
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Kebab-case skill name, for example "release-notes". Lowercase letters, digits, and single hyphens only.',
          },
          description: {
            type: 'string',
            description:
              'One or two sentences: what the skill does and when to use it. If the trigger sentence is missing, the scaffold appends one.',
          },
          directory: {
            type: 'string',
            description:
              'Parent skills root; the skill is created at <directory>/<name>. Defaults to <project>/.dsh/skills, the highest-priority local project root.',
          },
          cwd: {
            type: 'string',
            description: 'Base directory for relative paths. Defaults to the agent working directory.',
          },
          withReferences: {
            type: 'boolean',
            description: 'Create a references/example.md for progressive disclosure (default true).',
          },
          withScripts: {
            type: 'boolean',
            description: 'Create a scripts/example.mjs helper stub (default false).',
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
    if (exec?.agent !== undefined && ctx?.workingDirectory !== undefined) {
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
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
