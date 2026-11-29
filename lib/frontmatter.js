// Pure YAML-frontmatter reader for skill files.
//
// The real DSH skill provider parses frontmatter with the `yaml` package. This
// module implements only the YAML subset that SKILL.md frontmatter uses —
// top-level mappings, one or more nested mappings, block scalars (`|` / `>`),
// flow mappings/sequences, quoted strings, and plain scalars — so the linter
// stays dependency-free and works before any npm install. Anything outside that
// subset is reported as a parse problem instead of being silently accepted.
//
// No filesystem access and no global state: every function is a pure mapping
// from text to data plus a list of problems.

/** Keys the DSH skill provider reads from frontmatter. */
export const KNOWN_FRONTMATTER_KEYS = Object.freeze([
  'name',
  'description',
  'whenToUse',
  'metadata',
  'disable-model-invocation',
  'user-invocable',
])

const BLOCK_SCALAR = /^[|>][+-]?$/
const INTEGER = /^-?\d+$/
const DECIMAL = /^-?\d+\.\d+$/
const BOOLEAN_TRUE = new Set(['true', 'yes', 'on'])
const BOOLEAN_FALSE = new Set(['false', 'no', 'off'])

/**
 * Split a skill file into frontmatter and body, then parse the frontmatter.
 *
 * A document has frontmatter only when the first line is exactly `---`. A
 * missing closing delimiter is returned as `closed: false` with a problem, which
 * matches the provider's behavior of ignoring the whole file.
 *
 * @param {string} raw - full file text, including a leading BOM if present.
 * @returns {{
 *   hasFrontmatter: boolean,
 *   closed: boolean,
 *   data: Record<string, unknown>,
 *   body: string,
 *   bodyLine: number,
 *   errors: Array<{code: string, line: number, message: string}>,
 * }}
 */
export function parseDocument(raw) {
  const text = stripBom(String(raw ?? ''))
  const lines = splitLines(text)
  const errors = []

  if (lines.length === 0 || lines[0] !== '---') {
    return {
      hasFrontmatter: false,
      closed: false,
      data: {},
      body: text,
      bodyLine: 1,
      errors,
    }
  }

  let closing = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === '---') {
      closing = index
      break
    }
  }

  if (closing < 0) {
    errors.push({
      code: 'FRONTMATTER_UNCLOSED',
      line: 1,
      message: 'The frontmatter starts with "---" but never closes; add a closing "---" line before the body.',
    })
    return {
      hasFrontmatter: true,
      closed: false,
      data: {},
      body: '',
      bodyLine: lines.length + 1,
      errors,
    }
  }

  const frontmatterSource = lines.slice(1, closing).join('\n')
  const parsed = parseYamlSubset(frontmatterSource, 2)
  errors.push(...parsed.errors)

  return {
    hasFrontmatter: true,
    closed: true,
    data: parsed.data,
    body: lines.slice(closing + 1).join('\n'),
    bodyLine: closing + 2,
    errors,
  }
}

/**
 * Parse the small YAML subset used by skill frontmatter.
 *
 * @param {string} source - frontmatter source without the `---` delimiter lines.
 * @param {number} lineOffset - 1-based line number of the first source line.
 * @returns {{data: Record<string, unknown>, errors: Array<{code: string, line: number, message: string}>}}
 */
export function parseYamlSubset(source, lineOffset = 1) {
  const tokens = tokenize(source, lineOffset)
  const errors = []
  const state = { index: 0 }
  const data = parseMapping(tokens, state, tokens.length > 0 ? tokens[0].indent : 0, errors)
  // Tokens left after the top-level mapping mean the indentation is broken.
  while (state.index < tokens.length) {
    const token = tokens[state.index]
    errors.push({
      code: 'FRONTMATTER_PARSE',
      line: token.line,
      message: 'Unexpected indentation in frontmatter; check that nested keys are indented under their parent.',
    })
    state.index += 1
  }
  return { data: data ?? {}, errors }
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function splitLines(text) {
  return text.split(/\r\n|\n|\r/)
}

function tokenize(source, lineOffset) {
  const contentLines = splitLines(source)
  const tokens = []
  for (let index = 0; index < contentLines.length; index += 1) {
    const raw = contentLines[index]
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indentText = raw.slice(0, raw.length - raw.trimStart().length)
    if (indentText.includes('\t')) {
      tokens.push({ indent: indentText.length, text: trimmed, line: lineOffset + index, tab: true })
      continue
    }
    tokens.push({ indent: indentText.length, text: trimmed, line: lineOffset + index })
  }
  return tokens
}

function isSequenceItem(text) {
  return text === '-' || text.startsWith('- ')
}

function parseMapping(tokens, state, indent, errors) {
  const data = {}
  while (state.index < tokens.length) {
    const token = tokens[state.index]
    if (token.indent < indent) break
    if (token.indent > indent) break
    if (isSequenceItem(token.text)) break
    if (token.tab) {
      errors.push({
        code: 'FRONTMATTER_PARSE',
        line: token.line,
        message: 'Tabs are not valid YAML indentation; use spaces.',
      })
      state.index += 1
      continue
    }
    const match = /^([^:]+):(?:[ \t]*(.*))?$/.exec(token.text)
    if (match === null) {
      errors.push({
        code: 'FRONTMATTER_PARSE',
        line: token.line,
        message: `Expected "key: value" but found ${JSON.stringify(token.text)}; quote values that contain colons.`,
      })
      state.index += 1
      continue
    }
    const key = unquoteKey(match[1].trim())
    state.index += 1
    const value = readValue(tokens, state, indent, match[2] ?? '', token.line, errors)
    if (Object.hasOwn(data, key)) {
      errors.push({
        code: 'FRONTMATTER_DUPLICATE_KEY',
        line: token.line,
        message: `Duplicate frontmatter key "${key}"; the last value wins in YAML.`,
      })
    }
    data[key] = value
  }
  return data
}

function parseSequence(tokens, state, indent, errors) {
  const items = []
  while (state.index < tokens.length) {
    const token = tokens[state.index]
    if (token.indent !== indent || !isSequenceItem(token.text)) break
    const rest = token.text === '-' ? '' : token.text.slice(2).trim()
    state.index += 1
    if (rest === '') {
      if (state.index < tokens.length && tokens[state.index].indent > indent) {
        items.push(parseNode(tokens, state, tokens[state.index].indent, errors))
      } else {
        items.push(null)
      }
      continue
    }
    const pair = /^([^:]+):(?:[ \t]*(.*))?$/.exec(rest)
    if (pair !== null) {
      const map = {}
      const key = unquoteKey(pair[1].trim())
      map[key] = readValue(tokens, state, indent, pair[2] ?? '', token.line, errors)
      if (state.index < tokens.length && tokens[state.index].indent > indent) {
        const child = parseMapping(tokens, state, tokens[state.index].indent, errors)
        Object.assign(map, child)
      }
      items.push(map)
      continue
    }
    items.push(parseScalar(rest, token.line, errors))
  }
  return items
}

function parseNode(tokens, state, indent, errors) {
  const token = tokens[state.index]
  if (isSequenceItem(token.text)) return parseSequence(tokens, state, indent, errors)
  return parseMapping(tokens, state, indent, errors)
}

function readValue(tokens, state, indent, rawValue, line, errors) {
  const value = rawValue.trim()
  const next = tokens[state.index]
  const hasChild = next !== undefined && next.indent > indent

  if (BLOCK_SCALAR.test(value)) {
    return readBlockScalar(tokens, state, indent, value)
  }
  if (value === '' || value.startsWith('#')) {
    if (hasChild) return parseNode(tokens, state, next.indent, errors)
    return null
  }
  return parseScalar(value, line, errors)
}

function readBlockScalar(tokens, state, parentIndent, style) {
  const collected = []
  let blockIndent = null
  while (state.index < tokens.length) {
    const token = tokens[state.index]
    if (token.indent <= parentIndent) break
    if (blockIndent === null) blockIndent = token.indent
    if (token.indent < blockIndent) break
    collected.push(' '.repeat(token.indent - blockIndent) + token.text)
    state.index += 1
  }
  return style.startsWith('>') ? collected.join(' ') : collected.join('\n')
}

/**
 * Convert one scalar token to a JavaScript value.
 *
 * @param {string} raw - the scalar text as written after `key:`.
 * @param {number} line - source line for diagnostics.
 * @param {Array<{code: string, line: number, message: string}>} errors - collector.
 * @returns {unknown}
 */
export function parseScalar(raw, line = 1, errors = []) {
  const text = raw.trim()
  if (text === '' || text === '~' || /^(null|Null|NULL)$/.test(text)) return null

  if (text.startsWith('"')) {
    if (text.length < 2 || !text.endsWith('"')) {
      errors.push({
        code: 'FRONTMATTER_PARSE',
        line,
        message: 'Unterminated double-quoted value; add the closing quote.',
      })
      return text.slice(1)
    }
    const inner = text.slice(1, -1)
    try {
      return JSON.parse(`"${inner}"`)
    } catch {
      errors.push({
        code: 'FRONTMATTER_PARSE',
        line,
        message: 'Invalid escape sequence in a double-quoted value; prefer a plain or single-quoted string.',
      })
      return inner
    }
  }

  if (text.startsWith("'")) {
    if (text.length < 2 || !text.endsWith("'")) {
      errors.push({
        code: 'FRONTMATTER_PARSE',
        line,
        message: 'Unterminated single-quoted value; add the closing quote.',
      })
      return text.slice(1)
    }
    return text.slice(1, -1).replace(/''/g, "'")
  }

  if (text.startsWith('{') && text.endsWith('}')) return parseFlowMapping(text, line, errors)
  if (text.startsWith('[') && text.endsWith(']')) return parseFlowSequence(text, line, errors)

  const withoutComment = text.replace(/\s+#.*$/, '').trim()
  if (/:\s/.test(withoutComment)) {
    errors.push({
      code: 'FRONTMATTER_PARSE',
      line,
      message: 'Unquoted value contains ": "; YAML reads that as a nested mapping. Wrap the whole value in double quotes.',
    })
  }

  const lower = withoutComment.toLowerCase()
  if (BOOLEAN_TRUE.has(lower)) return true
  if (BOOLEAN_FALSE.has(lower)) return false
  if (INTEGER.test(withoutComment)) return Number(withoutComment)
  if (DECIMAL.test(withoutComment)) return Number(withoutComment)
  return withoutComment
}

function parseFlowMapping(text, line, errors) {
  const inner = text.slice(1, -1).trim()
  const map = {}
  if (inner === '') return map
  for (const entry of splitFlow(inner)) {
    const match = /^([^:]+):(?:[ \t]*(.*))?$/.exec(entry.trim())
    if (match === null) {
      errors.push({
        code: 'FRONTMATTER_PARSE',
        line,
        message: `Invalid flow mapping entry ${JSON.stringify(entry)}; expected "key: value".`,
      })
      continue
    }
    map[unquoteKey(match[1].trim())] = parseScalar(match[2] ?? '', line, errors)
  }
  return map
}

function parseFlowSequence(text, line, errors) {
  const inner = text.slice(1, -1).trim()
  if (inner === '') return []
  return splitFlow(inner).map((entry) => parseScalar(entry.trim(), line, errors))
}

function splitFlow(text) {
  const parts = []
  let current = ''
  let quote = ''
  for (const char of text) {
    if (quote !== '') {
      current += char
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === ',') {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

function unquoteKey(key) {
  if (key.length >= 2 && key.startsWith('"') && key.endsWith('"')) {
    try {
      return JSON.parse(key)
    } catch {
      return key.slice(1, -1)
    }
  }
  if (key.length >= 2 && key.startsWith("'") && key.endsWith("'")) {
    return key.slice(1, -1).replace(/''/g, "'")
  }
  return key
}
