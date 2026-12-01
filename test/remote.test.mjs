import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveRemoteWorkspace } from '../lib/remote.mjs'

test('a no-session RPC falls back to $DSH_HOME when cwd is an installation directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-remote-install-'))
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-skill-kit-remote-home-'))
  try {
    const installCwd = join(root, 'DSH NEXT', 'resources', 'app.asar')
    assert.deepEqual(resolveRemoteWorkspace({ cwd: installCwd, dshHome }), {
      cwd: dshHome,
      projectRoot: null,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  }
})

test('a real workspace keeps its project roots', () => {
  const workspace = join(tmpdir(), 'dsh-skill-kit-remote-workspace')
  assert.deepEqual(resolveRemoteWorkspace({ cwd: workspace }), {
    cwd: workspace,
    projectRoot: undefined,
  })
})
