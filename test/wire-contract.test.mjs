// Wire-contract guard for the two skill RPC namespaces.
//
// These plain-JavaScript methods carry no generated Typert metadata, so the
// gateway builds their descriptor from the function source and uses each
// parameter NAME as the wire field; `assertExactArguments` then rejects any args
// object whose keys differ, with `gateway/arguments-invalid`. A mismatch fails at
// call time and looks like a broken panel, not a typo. These tests pin the
// client's argument fields to the host signature so the halves cannot drift.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const remoteSource = readFileSync(join(root, 'lib', 'remote.mjs'), 'utf8')
const panelSource = readFileSync(join(root, 'client', 'panel.js'), 'utf8')

/** Parameter names of a Host method, i.e. the wire fields the gateway expects. */
function hostParams(method) {
  const pattern = new RegExp(`^\\s*async ${method}\\(([^)]*)\\)\\s*\\{`, 'm')
  const match = remoteSource.match(pattern)
  assert.ok(match, `${method}() must be declared as an async method in lib/remote.mjs`)
  const body = match[1].trim()
  return body === '' ? [] : body.split(',').map((part) => part.trim())
}

/** Argument field names the panel sends for one namespace/method pair. */
function clientFields(namespace, method) {
  const pattern = new RegExp(
    `call\\(\\s*'${namespace}'\\s*,\\s*'${method}'\\s*,\\s*\\{([\\s\\S]*?)\\}\\s*\\)`,
  )
  const match = panelSource.match(pattern)
  assert.ok(match, `client/panel.js must call ${namespace}/${method} with an explicit args object`)
  const body = match[1].trim()
  if (body === '') return []
  const fields = []
  for (const field of body.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g)) fields.push(field[1])
  return fields
}

const METHODS = [
  ['skillLint', 'snapshot'],
  ['skillLint', 'generatePreview'],
  ['skillLint', 'generateWrite'],
  ['skillKit', 'listSkills'],
]

for (const [namespace, method] of METHODS) {
  test(`${namespace}/${method}: panel argument fields equal the host wire fields`, () => {
    assert.deepEqual(clientFields(namespace, method).sort(), hostParams(method).sort())
  })
}

test('the generator methods still take the spec under the wire name the panel sends', () => {
  assert.deepEqual(hostParams('generatePreview'), ['spec'])
  assert.deepEqual(hostParams('generateWrite'), ['spec'])
})

test('every remote method is registered with markRemoteMethod', () => {
  const registered = [...remoteSource.matchAll(/for \(const method of \[([^\]]*)\]\)/g)]
  assert.equal(registered.length, 2, 'both namespaces must register through one explicit list')
  const names = registered
    .flatMap((match) => match[1].split(','))
    .map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
  assert.deepEqual(names.sort(), METHODS.map(([, method]) => method).sort())
})
