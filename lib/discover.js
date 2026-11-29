// Skill discovery for the host tools and the Web panel.
//
// This mirrors the contract of @deepseek-ai/dsh-skill-filesystem: a skill is
// either a directory bundle `<root>/<name>/SKILL.md` or a flat file
// `<root>/<name>.md`; discovery is one level deep; roots are scanned in rank
// order. The provider remains the authority at runtime — this module exists so
// the linter can explain *why* a skill will or will not appear, without mounting
// the provider.

import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'

/** Rank of each default root, matching the filesystem provider's priority. */
export const ROOT_RANKS = Object.freeze({
  projectDsh: 100,
  projectAgents: 200,
  custom: 300,
  userDsh: 400,
  userAgents: 500,
})

const RESOURCE_DIRECTORIES = ['references', 'scripts', 'assets']
const MAX_RESOURCE_DEPTH = 3

/**
 * Resolve the DSH home directory.
 *
 * @param {NodeJS.ProcessEnv} env - environment to read.
 * @returns {string}
 */
export function resolveDshHome(env = process.env) {
  return resolve(env.DSH_HOME || join(homedir(), '.dsh'))
}

/**
 * Resolve the shared agents home directory.
 *
 * @param {NodeJS.ProcessEnv} env - environment to read.
 * @returns {string}
 */
export function resolveAgentsHome(env = process.env) {
  return resolve(env.DSH_AGENTS_HOME || join(homedir(), '.agents'))
}

/**
 * Find the nearest ancestor that contains `.git`.
 *
 * @param {string} start - starting directory.
 * @returns {Promise<string>} the project root, or `start` when no marker exists.
 */
export async function findProjectRoot(start) {
  let current = resolve(start)
  while (true) {
    try {
      const info = await stat(join(current, '.git'))
      if (info.isDirectory() || info.isFile()) return current
    } catch {
      // No marker here; keep walking up.
    }
    const parent = dirname(current)
    if (parent === current) return resolve(start)
    current = parent
  }
}

/**
 * Build the ranked root list for a workspace.
 *
 * @param {{
 *   cwd?: string,
 *   projectRoot?: string,
 *   dshHome?: string,
 *   agentsHome?: string,
 *   extraRoots?: string[],
 * }} options - overrides for tests and for non-default profiles.
 * @returns {Promise<Array<{path: string, source: string, rank: number, skipSystem?: boolean}>>}
 */
export async function resolveRoots(options = {}) {
  const cwd = options.cwd === undefined ? undefined : resolve(options.cwd)
  const projectRoot =
    options.projectRoot !== undefined
      ? resolve(options.projectRoot)
      : cwd === undefined
        ? undefined
        : await findProjectRoot(cwd)

  const roots = []
  if (projectRoot !== undefined) {
    roots.push(
      { path: join(projectRoot, '.dsh', 'skills'), source: 'project-dsh', rank: ROOT_RANKS.projectDsh },
      { path: join(projectRoot, '.agents', 'skills'), source: 'project-agents', rank: ROOT_RANKS.projectAgents },
    )
  }
  for (const extra of options.extraRoots ?? []) {
    if (typeof extra !== 'string' || extra.trim() === '') continue
    roots.push({ path: resolve(cwd ?? projectRoot ?? process.cwd(), extra), source: 'custom', rank: ROOT_RANKS.custom })
  }
  roots.push(
    { path: join(options.dshHome ?? resolveDshHome(), 'skills'), source: 'user-dsh', rank: ROOT_RANKS.userDsh, skipSystem: true },
    { path: join(options.agentsHome ?? resolveAgentsHome(), 'skills'), source: 'user-agents', rank: ROOT_RANKS.userAgents },
  )
  return roots
}

/**
 * Discover the direct skill entries of one root.
 *
 * @param {{path: string, source: string, rank: number, skipSystem?: boolean}} root - root descriptor.
 * @param {{maxEntries?: number}} options - cap so a pathological directory cannot stall a report.
 * @returns {Promise<{exists: boolean, skills: Array<{
 *   name: string, path: string, directory: string, flat: boolean,
 *   rootPath: string, source: string, rank: number,
 * }>}>}
 */
export async function discoverRoot(root, options = {}) {
  const maxEntries = Number.isFinite(options.maxEntries) ? Math.max(1, Math.floor(options.maxEntries)) : 500
  let entries
  try {
    entries = await readdir(root.path, { withFileTypes: true })
  } catch (error) {
    if (isAbsent(error)) return { exists: false, skills: [] }
    throw error
  }

  const skills = []
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (skills.length >= maxEntries) break
    if (root.skipSystem === true && entry.name === '.system') continue
    if (entry.isDirectory()) {
      const bundleFile = join(root.path, entry.name, 'SKILL.md')
      try {
        if (!(await stat(bundleFile)).isFile()) continue
      } catch {
        continue
      }
      skills.push({
        name: entry.name,
        path: bundleFile,
        directory: join(root.path, entry.name),
        flat: false,
        rootPath: root.path,
        source: root.source,
        rank: root.rank,
      })
      continue
    }
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      skills.push({
        name: entry.name.replace(/\.md$/i, ''),
        path: join(root.path, entry.name),
        directory: root.path,
        flat: true,
        rootPath: root.path,
        source: root.source,
        rank: root.rank,
      })
    }
  }
  return { exists: true, skills }
}

/**
 * Resolve a user-supplied target path to its role.
 *
 * @param {string} target - absolute or cwd-relative path.
 * @param {string} cwd - base directory for relative paths.
 * @returns {Promise<
 *   | {kind: 'missing', path: string}
 *   | {kind: 'root', path: string, rootPath: string}
 *   | {kind: 'skill' | 'file', path: string, directory: string, rootPath: string, flat: boolean}
 * >}
 */
export async function resolveTarget(target, cwd) {
  const full = resolve(cwd, String(target))
  let info
  try {
    info = await stat(full)
  } catch {
    return { kind: 'missing', path: full }
  }

  if (info.isFile()) {
    const flat = basename(full) !== 'SKILL.md'
    return {
      kind: flat ? 'file' : 'skill',
      path: full,
      directory: dirname(full),
      rootPath: flat ? dirname(full) : dirname(dirname(full)),
      flat,
    }
  }

  if (info.isDirectory()) {
    const bundleFile = join(full, 'SKILL.md')
    try {
      if ((await stat(bundleFile)).isFile()) {
        return { kind: 'skill', path: bundleFile, directory: full, rootPath: dirname(full), flat: false }
      }
    } catch {
      // Not a single skill bundle, so treat the directory as a root.
    }
    return { kind: 'root', path: full, rootPath: full }
  }

  return { kind: 'missing', path: full }
}

/**
 * List bundle-relative resource paths under references/, scripts/, and assets/.
 *
 * @param {string | null} directory - skill directory, or null for a flat skill.
 * @param {boolean} flat - flat skills have no bundle resources of their own.
 * @returns {Promise<string[] | null>} relative POSIX paths, or null to skip checks.
 */
export async function listBundleResources(directory, flat = false) {
  if (directory === null || directory === undefined || flat === true) return null
  const resources = []
  for (const name of RESOURCE_DIRECTORIES) {
    await walkResources(join(directory, name), name, 0, resources)
  }
  return resources
}

async function walkResources(directory, prefix, depth, collected) {
  if (depth > MAX_RESOURCE_DEPTH) return
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const relativePath = `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      await walkResources(join(directory, entry.name), relativePath, depth + 1, collected)
    } else if (entry.isFile()) {
      collected.push(relativePath)
    }
  }
}

/**
 * Return a path relative to its skill root, using POSIX separators.
 *
 * @param {string} rootPath - scanned root.
 * @param {string} targetPath - file or directory below it.
 * @returns {string}
 */
export function relativeToRoot(rootPath, targetPath) {
  return relative(rootPath, targetPath).split('\\').join('/')
}

function isAbsent(error) {
  return error !== null && typeof error === 'object' && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}
