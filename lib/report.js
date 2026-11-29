// Build one lint report for a target path or for every discovered skill.
//
// The report is the single data source behind both `skill_lint` and the Web
// panel, so it carries the resolved roots, per-skill problems, and a roll-up
// summary. Discovery is best-effort: an unreadable root is reported, not fatal.

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  discoverRoot,
  listBundleResources,
  resolveAgentsHome,
  resolveDshHome,
  resolveRoots,
  resolveTarget,
} from './discover.js'
import { lintCollection, lintSkill, summarize } from './lint.js'

/**
 * Build a complete lint report.
 *
 * @param {{
 *   target?: string | null,
 *   cwd?: string | null,
 *   dshHome?: string,
 *   agentsHome?: string,
 *   extraRoots?: string[],
 *   maxSkills?: number,
 * }} options - target plus root overrides. Omit `target` to scan all roots.
 * @returns {Promise<{
 *   ok: boolean,
 *   cwd: string,
 *   target: {kind: string, path: string} | null,
 *   roots: Array<{path: string, source: string, rank: number, exists: boolean, count: number}>,
 *   skills: Array<ReturnType<typeof lintSkill>>,
 *   duplicates: Array<{name: string, paths: string[]}>,
 *   truncated: boolean,
 *   summary: {errors: number, warnings: number, infos: number, total: number},
 *   checked: number,
 *   error?: {code: string, message: string},
 * }>}
 */
export async function buildReport(options = {}) {
  const cwd = resolve(options.cwd || process.cwd())
  const maxSkills = clampMaxSkills(options.maxSkills)
  const rootDescriptors = []
  let targetInfo = null

  if (typeof options.target === 'string' && options.target.trim() !== '') {
    targetInfo = await resolveTarget(options.target.trim(), cwd)
    if (targetInfo.kind === 'missing') {
      return {
        ok: false,
        cwd,
        target: { kind: 'missing', path: targetInfo.path },
        roots: [],
        skills: [],
        duplicates: [],
        truncated: false,
        summary: summarize([]),
        checked: 0,
        error: {
          code: 'TARGET_NOT_FOUND',
          message: `No file or directory exists at ${targetInfo.path}.`,
        },
      }
    }
    rootDescriptors.push({ path: targetInfo.rootPath, source: 'target', rank: 0 })
  } else {
    rootDescriptors.push(
      ...(await resolveRoots({
        cwd,
        dshHome: options.dshHome ?? resolveDshHome(),
        agentsHome: options.agentsHome ?? resolveAgentsHome(),
        extraRoots: options.extraRoots,
      })),
    )
  }

  const entries = []
  const seen = new Set()
  const roots = []
  for (const descriptor of rootDescriptors) {
    let discovered
    try {
      discovered = await discoverRoot(descriptor)
    } catch (error) {
      roots.push({ ...descriptor, exists: true, count: 0, error: errorMessage(error) })
      continue
    }
    roots.push({
      path: descriptor.path,
      source: descriptor.source,
      rank: descriptor.rank,
      exists: discovered.exists,
      count: discovered.skills.length,
    })
    for (const skill of discovered.skills) {
      const key = normalizeKey(skill.path)
      if (seen.has(key)) continue
      seen.add(key)
      entries.push(skill)
    }
  }

  const truncated = entries.length > maxSkills
  const selected = truncated ? entries.slice(0, maxSkills) : entries

  const results = []
  for (const entry of selected) {
    results.push(await lintEntry(entry))
  }

  const collection = lintCollection(results)

  const visible =
    targetInfo === null
      ? collection.skills
      : filterToTarget(collection.skills, entries, options.target, cwd)

  const visibleSummary = summarize(visible.flatMap((skill) => skill.problems))

  return {
    ok: true,
    cwd,
    target: targetInfo === null ? null : { kind: targetInfo.kind, path: targetInfo.path },
    roots,
    skills: visible,
    duplicates: collection.duplicates,
    truncated,
    summary: visibleSummary,
    checked: results.length,
  }
}

async function lintEntry(entry) {
  let text
  try {
    text = await readFile(entry.path, 'utf8')
  } catch (error) {
    return {
      path: entry.path,
      directory: entry.directory,
      name: entry.name,
      description: null,
      bodyChars: 0,
      problems: [
        {
          level: 'error',
          code: 'FILE_UNREADABLE',
          message: `Could not read the skill file: ${errorMessage(error)}`,
          hint: 'Check the path and file permissions.',
        },
      ],
      summary: summarize([{ level: 'error' }]),
    }
  }
  const existingResources = await listBundleResources(entry.directory, entry.flat === true)
  return lintSkill({
    text,
    path: entry.path,
    directory: entry.directory,
    existingResources,
    siblings: [],
  })
}

function filterToTarget(skills, entries, target, cwd) {
  const full = resolve(cwd, target)
  const providerPaths = entries
    .filter((entry) => entry.path === full || entry.directory === full || entry.rootPath === full)
    .map((entry) => entry.path)
  const allowed = new Set(providerPaths.length > 0 ? providerPaths : [full])
  const filtered = skills.filter((skill) => allowed.has(skill.path))
  return filtered.length > 0 ? filtered : skills
}

function clampMaxSkills(value) {
  const number = Math.floor(Number(value))
  if (!Number.isFinite(number)) return 200
  return Math.max(1, Math.min(number, 500))
}

function normalizeKey(path) {
  return String(path ?? '').replace(/\\/g, '/').toLowerCase()
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
