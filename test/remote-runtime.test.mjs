/**
 * DSH 0.3.0-rc.1（cordis 4.2.0）兼容性回归。
 *
 * 旧依赖 dsh-typert-protocol 0.2.1-rc.2 访问 `ctx.root`，在新 cordis 4.2.0 上
 * 抛 `cannot get property "root" without inject`，两个 Remote 服务都无法构造。
 * 这里用安装后的真实 cordis 4.2.0 起 Context，断言两个命名空间都注册成功。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { SkillKitRemoteService, SkillLintRemoteService } from '../lib/remote.mjs'

test('运行期依赖：typert-protocol 0.3 + cordis 4.2', () => {
  const read = (pkg) => JSON.parse(readFileSync(new URL(`../node_modules/${pkg}/package.json`, import.meta.url), 'utf8')).version
  assert.equal(read('@deepseek-ai/dsh-typert-protocol'), '0.3.0-rc.1')
  assert.match(read('@deepseek-ai/cordis'), /^4\.2\./)
})

test('SkillLintRemoteService / SkillKitRemoteService 在 cordis 4.2.0 上注册成功', async () => {
  const ctx = new Context()
  const config = { maxSkills: 5, skillRoots: [] }
  await ctx.plugin(SkillLintRemoteService, config)
  await ctx.plugin(SkillKitRemoteService, config)

  const lint = ctx.get('skillLint')
  const kit = ctx.get('skillKit')
  assert.ok(lint, 'ctx.get("skillLint") 必须拿到已注册的服务')
  assert.ok(kit, 'ctx.get("skillKit") 必须拿到已注册的服务')
  assert.equal(lint.typertRemote.namespace, 'skillLint')
  assert.equal(kit.typertRemote.namespace, 'skillKit')
  assert.deepEqual(
    remoteMethods(lint).map((marker) => marker.exportName ?? marker.method).sort(),
    ['generatePreview', 'generateWrite', 'snapshot'],
  )
  assert.deepEqual(
    remoteMethods(kit).map((marker) => marker.exportName ?? marker.method),
    ['listSkills'],
  )
})
