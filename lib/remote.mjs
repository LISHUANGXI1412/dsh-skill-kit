// Host side: the thin Cordis/Typert shell around the lint report and the
// structured skill generator.
//
// Client call shape (same as every DSH view):
//   ctx.connection.rpc.call('/api', 'skillLint/snapshot', { args: {} })
//
// `snapshot` takes no arguments on purpose: it re-discovers and re-lints on every
// call, so the panel can never show a stale catalog, and the typert gateway never
// has to validate a structured argument. `generatePreview` and `generateWrite`
// take one spec object because the panel's generator form is structured; both
// return readable `{ ok, error }` objects instead of throwing across the wire.
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { join, relative, resolve } from 'node:path'
import {
  GenerateExistsError,
  isHostInstallDirectory,
  lintBlocksWrite,
  lintGateMessage,
  lintGeneratedPlan,
  lintGeneratedSkill,
  planSkillGeneration,
  resolveGenerateDirectoryInfo,
  writeGeneratedSkill,
} from './generate.js'
import { resolveDshHome } from './discover.js'
import { buildReport } from './report.js'
import { listSkills } from './listing.js'

/**
 * `Remote(name)` is normally applied by TypeScript decoration; plain JavaScript
 * has no decorators, so it is applied by hand to a prototype instance.
 */
export function markRemoteMethod(serviceClass, method, exportName = method) {
  const instance = Object.create(serviceClass.prototype)
  const decorate = Remote(exportName)
  decorate(undefined, {
    kind: 'method',
    name: method,
    static: false,
    private: false,
    addInitializer(fn) {
      fn.call(instance)
    },
  })
}

/**
 * Resolve the workspace a no-session RPC should scan. A GUI host commonly runs
 * with its installation directory as `process.cwd()`, so that path must not be
 * treated as a project: fall back to `$DSH_HOME` and suppress project roots.
 *
 * @param {{cwd?: string, dshHome?: string}} config - plugin config.
 * @returns {{cwd: string, projectRoot: string | null | undefined}}
 */
export function resolveRemoteWorkspace(config = {}) {
  const configured = typeof config.cwd === 'string' && config.cwd.trim() !== '' ? config.cwd.trim() : null
  const raw = resolve(configured === null ? process.cwd() : configured)
  if (!isHostInstallDirectory(raw)) return { cwd: raw, projectRoot: undefined }
  const home = config.dshHome === undefined ? resolveDshHome() : resolve(config.dshHome)
  return { cwd: home, projectRoot: null }
}

function rawRemoteCwd(config = {}) {
  return typeof config.cwd === 'string' && config.cwd.trim() !== '' ? resolve(config.cwd.trim()) : process.cwd()
}

export class SkillLintRemoteService extends TypertRemoteService {
  static inject = []

  constructor(ctx, config = {}) {
    super(ctx, 'skillLint')
    this.ctx = ctx
    this.config = config
  }

  /** Everything the panel needs for one render. */
  async snapshot() {
    try {
      const workspace = resolveRemoteWorkspace(this.config)
      const report = await buildReport({
        cwd: workspace.cwd,
        projectRoot: workspace.projectRoot,
        dshHome: this.config.dshHome,
        agentsHome: this.config.agentsHome,
        extraRoots: this.config.skillRoots,
        maxSkills: this.config.maxSkills,
      })
      return {
        available: true,
        cwd: report.cwd,
        roots: report.roots.map((root) => ({
          path: root.path,
          source: root.source,
          exists: root.exists,
          count: root.count,
          ...(root.error === undefined ? {} : { error: root.error }),
        })),
        skills: report.skills.map((skill) => ({
          name: skill.name,
          path: skill.path,
          description: skill.description,
          bodyChars: skill.bodyChars,
          summary: skill.summary,
          problems: skill.problems,
        })),
        duplicates: report.duplicates,
        summary: report.summary,
        checked: report.checked,
        truncated: report.truncated,
        dropped: report.dropped || 0,
        skipped: report.skipped || 0,
        notices: report.notices || [],
      }
    } catch (error) {
      return {
        available: false,
        reason: error instanceof Error ? error.message : String(error),
      }
    }
  }

  /** Plan a skill and lint it without writing anything. */
  async generatePreview(spec) {
    try {
      const prepared = await this.prepare(spec)
      const strict = specStrict(spec)
      return {
        ok: true,
        dryRun: true,
        strict,
        blocked: lintBlocksWrite(prepared.lint, strict),
        ...serializePlan(prepared.plan),
        directory: prepared.directory,
        directorySource: prepared.directorySource,
        skillDir: prepared.skillDir,
        lint: serializeLint(prepared.lint),
      }
    } catch (error) {
      return generateError(error)
    }
  }

  /** Write a generated skill after the same lint gate the tool uses. */
  async generateWrite(spec) {
    try {
      // The panel only reaches this method after its own confirmation dialog; an
      // explicit confirm: true is still required so the RPC cannot be triggered by
      // accident from another client.
      if (!(spec !== null && typeof spec === 'object' && spec.confirm === true)) {
        return {
          ok: false,
          error: {
            code: 'CONFIRM_REQUIRED',
            message: 'Pass confirm: true to write the generated skill; preview first, then confirm.',
          },
        }
      }

      const prepared = await this.prepare(spec)
      const strict = specStrict(spec)
      if (lintBlocksWrite(prepared.lint, strict)) {
        return {
          ok: false,
          dryRun: true,
          strict,
          blocked: true,
          error: {
            code: 'LINT_FAILED',
            message: lintGateMessage(prepared.lint, strict),
            blockedBy: {
              errors: prepared.lint.summary.errors,
              warnings: prepared.lint.summary.warnings,
              infos: prepared.lint.summary.infos,
            },
          },
          lint: serializeLint(prepared.lint),
        }
      }

      const written = await writeGeneratedSkill({
        directory: prepared.directory,
        plan: prepared.plan,
        force: spec !== null && typeof spec === 'object' && spec.force === true,
      })
      const writtenLint = await lintGeneratedSkill(written.skillDir)
      return {
        ok: true,
        dryRun: false,
        strict,
        blocked: false,
        ...serializePlan(prepared.plan),
        directory: prepared.directory,
        directorySource: prepared.directorySource,
        skillDir: written.skillDir,
        created: written.created.map((path) => relative(written.skillDir, path).split('\\').join('/')),
        replaced: written.replaced,
        lint: serializeLint(writtenLint),
      }
    } catch (error) {
      return generateError(error)
    }
  }

  async prepare(spec) {
    const plan = planSkillGeneration(normalizeSpec(spec))
    const cwd = rawRemoteCwd(this.config)
    const resolved = await resolveGenerateDirectoryInfo({
      directory: planDirectory(spec),
      cwd,
      dshHome: this.config.dshHome,
    })
    const skillDir = join(resolved.directory, plan.name)
    return {
      plan,
      directory: resolved.directory,
      directorySource: resolved.source,
      skillDir,
      lint: lintGeneratedPlan(plan, skillDir),
    }
  }
}

function serializePlan(plan) {
  return {
    name: plan.name,
    title: plan.title,
    language: plan.language,
    description: plan.description,
    descriptionAdjusted: plan.descriptionAdjusted,
    warnings: plan.warnings,
    files: plan.files.map((file) => ({ path: file.path, chars: file.content.length, content: file.content })),
  }
}

function serializeLint(lint) {
  return { summary: lint.summary, problems: lint.problems }
}

function normalizeSpec(spec) {
  const value = spec !== null && typeof spec === 'object' ? spec : {}
  return {
    name: value.name,
    description: value.description,
    title: value.title,
    whenToUse: value.whenToUse,
    procedure: value.procedure,
    references: value.references,
    scripts: value.scripts,
    language: value.language,
  }
}

function planDirectory(spec) {
  return spec !== null && typeof spec === 'object' ? spec.directory : undefined
}

function specStrict(spec) {
  return spec !== null && typeof spec === 'object' && spec.strict === true
}

function generateError(error) {
  if (error instanceof GenerateExistsError) {
    return {
      ok: false,
      error: { code: 'SKILL_EXISTS', message: error.message },
      skillDir: error.skillDir,
    }
  }
  return {
    ok: false,
    error: {
      code: typeof error?.code === 'string' ? error.code : 'INVALID_SPEC',
      message: error instanceof Error ? error.message : String(error),
    },
  }
}

for (const method of ['snapshot', 'generatePreview', 'generateWrite']) markRemoteMethod(SkillLintRemoteService, method)

/**
 * Namespace `skillKit` — the picker data source for the new-session skill loader.
 * `listSkills` returns a grouped, presentation-ready list and never throws for a
 * discovery problem: an unreadable root becomes an error entry and an empty result
 * carries a readable `reason`.
 */
export class SkillKitRemoteService extends TypertRemoteService {
  static inject = []

  constructor(ctx, config = {}) {
    super(ctx, 'skillKit')
    this.ctx = ctx
    this.config = config
  }

  async listSkills() {
    const workspace = resolveRemoteWorkspace(this.config)
    const cwd = workspace.cwd
    try {
      return await listSkills({
        cwd,
        projectRoot: workspace.projectRoot,
        dshHome: this.config.dshHome,
        agentsHome: this.config.agentsHome,
        extraRoots: this.config.skillRoots,
        maxSkills: this.config.maxSkills,
      })
    } catch (error) {
      return {
        ok: false,
        cwd,
        skills: [],
        groups: [],
        roots: [],
        errors: [],
        truncated: false,
        dropped: 0,
        reason: `Skill discovery failed: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }
}

for (const method of ['listSkills']) markRemoteMethod(SkillKitRemoteService, method)
