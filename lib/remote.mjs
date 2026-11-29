// Host side: the thin Cordis/Typert shell around the lint report.
//
// Client call shape (same as every DSH view):
//   ctx.connection.rpc.call('/api', 'skillLint/snapshot', { args: {} })
//
// `snapshot` takes no arguments on purpose: it re-discovers and re-lints on every
// call, so the panel can never show a stale catalog, and the typert gateway never
// has to validate a structured argument.
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { buildReport } from './report.js'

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
      const report = await buildReport({
        cwd: this.config.cwd || process.cwd(),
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
      }
    } catch (error) {
      return {
        available: false,
        reason: error instanceof Error ? error.message : String(error),
      }
    }
  }
}

for (const method of ['snapshot']) markRemoteMethod(SkillLintRemoteService, method)
