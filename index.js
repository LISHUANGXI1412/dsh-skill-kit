// dsh-skill-kit — generate, lint, and review DeepSeek Harness skills.
//
// The Host half registers the `skill_generate`, `skill_lint`, and
// `skill_scaffold` tools plus two RPC namespaces: `skillLint` (panel snapshot and
// generation) and `skillKit` (the new-session skill loader's list). The panel is
// mounted by package.json `dsh.client`; registration is lazy and failure is
// contained: a profile without the typert protocol still loads the tools, it just
// has no view.
//
// Note: `lib/remote.mjs` imports `@deepseek-ai/dsh-typert-protocol`, which must be
// installed next to this package (the Host resolves it from the package real
// path, not from the profile). `npm install --no-save` in the package directory
// is enough when installing from a local checkout.
import { createTools } from './lib/tools.js'

export const name = 'dsh-skill-kit'
export const inject = ['tools']

export function apply(ctx, config = {}) {
  const settings = {
    cwd: typeof config.cwd === 'string' ? config.cwd : undefined,
    dshHome: typeof config.dshHome === 'string' ? config.dshHome : undefined,
    agentsHome: typeof config.agentsHome === 'string' ? config.agentsHome : undefined,
    skillRoots: Array.isArray(config.skillRoots) ? config.skillRoots.filter((root) => typeof root === 'string') : [],
    maxSkills: Number.isFinite(config.maxSkills) ? Number(config.maxSkills) : 200,
  }

  for (const tool of createTools(ctx, settings)) {
    ctx.tools.register(tool)
  }

  if (typeof ctx.plugin !== 'function') {
    console.error('[dsh-skill-kit] ctx.plugin is unavailable; the skill panel and loader are disabled')
    return
  }

  import('./lib/remote.mjs')
    .then(async (module) => {
      for (const className of ['SkillLintRemoteService', 'SkillKitRemoteService']) {
        const ServiceClass = module[className]
        if (typeof ServiceClass !== 'function') {
          console.error(`[dsh-skill-kit] remote service ${className} is missing`)
          continue
        }
        try {
          // Await the fiber so a construction/init failure is logged here.
          await ctx.plugin(ServiceClass, settings)
        } catch (error) {
          console.error(`[dsh-skill-kit] remote service ${className} failed to register:`, error)
        }
      }
    })
    .catch((error) => {
      console.error('[dsh-skill-kit] remote services failed to load:', error)
    })
}
