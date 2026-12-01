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

const GENERATE_DESCRIPTION = [
  'Generate a complete, ready-to-use DSH skill bundle from a structured spec:',
  '`<directory>/<name>/SKILL.md` plus any requested `references/` and `scripts/` files.',
  'The generated skill is lint-clean by construction: the description gets a concrete trigger,',
  'the body has a purpose, a when-to-use section, numbered procedure steps, guardrails,',
  'reference/script pointers, and a self-check list, and every referenced file is written.',
  'Defaults to a dry run that returns the planned file list and its lint report without touching disk;',
  'pass confirm: true to write atomically. An existing skill directory is refused unless force: true.',
  'The default root follows the caller: with a session workspace it is `<workspace>/.dsh/skills`;',
  'when the host only exposes its profile or installation directory it falls back to',
  '`$DSH_HOME/skills`. Pass `directory` (for example `<project>/.dsh/skills`) to choose explicitly.',
  'The result echoes `directory` and `directorySource` ("explicit", "default-global", or "cwd").',
  'The lint gate blocks lint errors by default; warnings and infos are returned but do not block.',
  'Pass strict: true to also block on warnings.',
  'Use when the user wants to create a skill from their own description, or wants a high-quality skill body to edit.',
].join(' ')

const SCAFFOLD_DESCRIPTION = [
  'Deprecated: use skill_generate instead, which produces a complete, lint-clean skill from a spec.',
  'This tool is kept for compatibility with callers that only want an empty skeleton.',
  'Create a new skill skeleton that follows the DSH skill layout:',
  '`<directory>/<name>/SKILL.md` plus optional `references/` and `scripts/` files.',
  'The generated frontmatter, trigger-focused description, procedure, and self-check sections are',
  'lint-clean, and the result includes a lint summary.',
  'Refuses to overwrite an existing skill directory.',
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
      name: 'skill_generate',
      description: GENERATE_DESCRIPTION,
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
              'One or two sentences: what the skill produces plus when to use it. A missing trigger is appended; weak openings such as "This skill ..." are rewritten.',
          },
          title: {
            type: 'string',
            description: 'Optional human title for the H1. Defaults to the name in Title Case.',
          },
          whenToUse: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional bullet entries for the "When to use" section. Defaults to trigger lines derived from the description.',
          },
          procedure: {
            type: 'array',
            items: { type: 'string' },
            description: 'Required ordered steps. Each entry is one concrete action; multiline entries are indented under their number.',
          },
          references: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: {
                  type: 'string',
                  description: 'Bundle-relative path under references/, for example "references/policy.md". Defaults from the title.',
                },
                title: { type: 'string', description: 'Heading of the reference file.' },
                whenToRead: { type: 'string', description: 'One clause completing "Read it when ...".' },
                content: {
                  type: 'string',
                  description: 'Full Markdown content. Omit to generate a detailed walkthrough derived from the procedure.',
                },
              },
              additionalProperties: false,
            },
            description: 'Optional deep-detail files for progressive disclosure. Referenced and written only when provided.',
          },
          scripts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: {
                  type: 'string',
                  description: 'Bundle-relative path under scripts/, for example "scripts/collect.mjs". Defaults from the description or index.',
                },
                description: { type: 'string', description: 'One line explaining what the script does and when to run it.' },
                content: { type: 'string', description: 'Full script source. Omit to generate a safe stub.' },
              },
              additionalProperties: false,
            },
            description: 'Optional helper scripts. Referenced and written only when provided.',
          },
          language: {
            type: 'string',
            enum: ['en', 'zh'],
            description: 'Language of the generated body sections and self-check (default "en"). The description you pass is used verbatim.',
          },
          directory: {
            type: 'string',
            description:
              'Parent skills root; the skill is created at <directory>/<name>. Defaults to <workspace>/.dsh/skills when a session workspace exists, otherwise $DSH_HOME/skills; pass an explicit root to choose. The result echoes directorySource ("explicit", "default-global", or "cwd").',
          },
          cwd: {
            type: 'string',
            description: 'Base directory for relative paths. Defaults to the agent working directory.',
          },
          confirm: {
            type: 'boolean',
            description: 'Write the planned files. Default false = dry run that only returns the file list and lint report.',
          },
          force: {
            type: 'boolean',
            description: 'Replace an existing skill directory. Only meaningful with confirm: true; the swap is atomic.',
          },
          strict: {
            type: 'boolean',
            description:
              'Lint gate mode. Default false: only lint errors block writing, warnings and infos are reported but do not block. true: warnings also block.',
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

async function resolveCwd(ctx, exec, explicit, settings) {  if (typeof explicit === 'string' && explicit.trim() !== '') return resolve(explicit.trim())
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
