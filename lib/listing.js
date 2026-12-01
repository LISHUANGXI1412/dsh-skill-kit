// Skill listing for the new-session loader.
//
// This is the read side of the loader: reuse the same discovery contract as the
// linter, then add the presentation fields a picker needs (title, first
// description line, root group, body size). The function never throws for a
// discovery problem: a root that cannot be read is recorded in `errors`, and a
// report with no usable skills returns `{ ok: false, skills: [], reason }` so the
// client can show one readable empty state instead of a crashed picker.

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { discoverRoot, resolveAgentsHome, resolveDshHome, resolveRoots } from './discover.js'
import { parseDocument } from './frontmatter.js'
import { titleFromName } from './scaffold.js'

/** Maximum characters kept from the first description line. */
export const FIRST_LINE_LIMIT = 180

/**
 * List every discoverable skill for a workspace.
 *
 * @param {{
 *   cwd?: string,
 *   projectRoot?: string | null,
 *   dshHome?: string,
 *   agentsHome?: string,
 *   extraRoots?: string[],
 *   maxSkills?: number,
 * }} options - same root overrides as the lint report.
 * @returns {Promise<{
 *   ok: boolean,
 *   cwd: string,
 *   skills: Array<{
 *     name: string, title: string, description: string, descriptionFirstLine: string,
 *     dir: string, path: string, root: string, source: string, rank: number,
 *     bodyChars: number, flat: boolean,
 *   }>,
 *   groups: Array<{source: string, path: string, rank: number, exists: boolean, count: number, skills: Array<object>, error?: string}>,
 *   roots: Array<{source: string, path: string, rank: number, exists: boolean, count: number, error?: string}>,
 *   errors: Array<{source: string, path: string, message: string}>,
 *   truncated: boolean,
 *   dropped: number,
 *   reason?: string,
 * }>}
 */
export async function listSkills(options = {}) {
  const cwd = resolve(options.cwd || process.cwd())
  const maxSkills = clampMaxSkills(options.maxSkills)

  let descriptors
  try {
    descriptors = await resolveRoots({
      cwd,
      projectRoot: options.projectRoot,
      dshHome: options.dshHome ?? resolveDshHome(),
      agentsHome: options.agentsHome ?? resolveAgentsHome(),
      extraRoots: options.extraRoots,
    })
  } catch (error) {
    return failureResult(cwd, error)
  }

  return collectSkills({ cwd, descriptors, maxSkills })
}

/**
 * Collect a skill list from resolved roots. Filesystem functions are injectable
 * so degradation and grouping can be tested without a real broken directory.
 *
 * @param {{
 *   cwd: string,
 *   descriptors: Array<{source: string, path: string, rank: number}>,
 *   maxSkills?: number,
 *   discover?: (descriptor: object) => Promise<{exists: boolean, skills: Array<object>}>,
 *   readText?: (path: string, encoding: string) => Promise<string>,
 * }} options - roots plus optional injected discover/read functions.
 * @returns {Promise<object>} the same shape as listSkills.
 */
export async function collectSkills(options) {
  const cwd = resolve(options.cwd || process.cwd())
  const maxSkills = clampMaxSkills(options.maxSkills)
  const discover = typeof options.discover === 'function' ? options.discover : discoverRoot
  const readText = typeof options.readText === 'function' ? options.readText : readFile
  const descriptors = Array.isArray(options.descriptors) ? options.descriptors : []

  const roots = []
  const skills = []
  const errors = []
  let truncated = false
  let dropped = 0

  for (const descriptor of descriptors) {
    let discovered
    try {
      discovered = await discover(descriptor)
    } catch (error) {
      const message = errorMessage(error)
      roots.push({
        source: descriptor.source,
        path: descriptor.path,
        rank: descriptor.rank,
        exists: true,
        count: 0,
        error: message,
      })
      errors.push({ source: descriptor.source, path: descriptor.path, message })
      continue
    }

    const root = {
      source: descriptor.source,
      path: descriptor.path,
      rank: descriptor.rank,
      exists: discovered !== null && typeof discovered === 'object' && discovered.exists !== false,
      count: 0,
    }

    const discoveredEntries = Array.isArray(discovered.skills) ? discovered.skills : []
    for (let index = 0; index < discoveredEntries.length; index += 1) {
      const entry = discoveredEntries[index]
      if (skills.length >= maxSkills) {
        truncated = true
        dropped += discoveredEntries.length - index
        break
      }

      let text
      try {
        text = await readText(entry.path, 'utf8')
      } catch (error) {
        errors.push({
          source: descriptor.source,
          path: entry.path,
          message: `Could not read the skill file: ${errorMessage(error)}`,
        })
        continue
      }

      const parsed = parseDocument(text)
      const name = stringField(parsed.data.name) ?? entry.name
      const description = stringField(parsed.data.description) ?? ''
      const body = typeof parsed.body === 'string' ? parsed.body : ''

      skills.push({
        name,
        title: extractTitle(body) ?? titleFromName(name),
        description,
        descriptionFirstLine: firstLine(description),
        dir: entry.directory,
        path: entry.path,
        root: descriptor.path,
        source: descriptor.source,
        rank: descriptor.rank,
        bodyChars: body.trim().length,
        flat: entry.flat === true,
      })
      root.count += 1
    }

    roots.push(root)
  }

  const groups = roots.map((root) => ({
    source: root.source,
    path: root.path,
    rank: root.rank,
    exists: root.exists,
    count: root.count,
    ...(root.error === undefined ? {} : { error: root.error }),
    skills: skills.filter((skill) => skill.root === root.path && skill.source === root.source),
  }))

  const ok = skills.length > 0 || errors.length === 0
  const result = { ok, cwd, skills, groups, roots, errors, truncated, dropped }
  if (!ok) result.reason = errors[0] === undefined ? 'No skills were discovered.' : errors[0].message
  return result
}

function failureResult(cwd, error) {
  return {
    ok: false,
    cwd,
    skills: [],
    groups: [],
    roots: [],
    errors: [],
    truncated: false,
    dropped: 0,
    reason: `Skill discovery failed: ${errorMessage(error)}`,
  }
}

/**
 * First non-empty line of a description, capped for a picker row.
 *
 * @param {string} description - full catalog description.
 * @returns {string}
 */
export function firstLine(description) {
  const line = String(description ?? '')
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry !== '')
  if (line === undefined) return ''
  return line.length > FIRST_LINE_LIMIT ? `${line.slice(0, FIRST_LINE_LIMIT - 1)}…` : line
}

/**
 * Pull the first level-1 heading from a skill body, if it has one.
 *
 * @param {string} body - Markdown body without frontmatter.
 * @returns {string | null}
 */
export function extractTitle(body) {
  const match = /^#\s+(.+?)\s*$/m.exec(String(body ?? ''))
  if (match === null) return null
  const title = match[1].replace(/[`*_~]/g, '').trim()
  return title === '' ? null : title
}

function clampMaxSkills(value) {
  if (value === null || value === undefined || value === '') return 200
  const number = Math.floor(Number(value))
  if (!Number.isFinite(number)) return 200
  return Math.max(1, Math.min(number, 500))
}

function stringField(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
