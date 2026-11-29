// dsh-skill-kit — Web client half.
// Lives in the conversation View tab row, next to "Chat / Trace / Stats".
// Data: skillLint/snapshot (re-discovered and re-linted on every call).
window.__ModuleLoader__.load({
  id: 'dsh-skill-kit',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const EN = {
      label: 'Skills',
      title: 'Skill quality',
      subtitle:
        'Every skill the provider can discover, with the lint problems that decide whether a model finds it and loads the right body. Errors hide or break a skill; warnings cost discoverability; infos are polish.',
      refresh: 'Lint again',
      scanning: 'Scanning…',
      updated: 'updated',
      checked: 'checked',
      errors: 'errors',
      warnings: 'warnings',
      infos: 'infos',
      clean: 'clean',
      noSkills: 'No skills found under the scanned roots.',
      noSkillsHint: 'Create one in <project>/.dsh/skills/<name>/SKILL.md, or run skill_scaffold.',
      unavailable: 'Skill discovery is unavailable in this profile.',
      error: 'Error',
      hostPending:
        'The Host half is not loaded yet. Restart DSH once after installing this plugin; this page already has the panel, but the RPC service behind it is not registered.',
      colSkill: 'Skill',
      colSource: 'Source',
      colIssues: 'Issues',
      colDescription: 'Description',
      roots: 'Roots',
      show: 'show details',
      hide: 'hide details',
      truncated: 'The skill list was capped; raise maxSkills in the plugin config to inspect more.',
      duplicate: 'Duplicate name',
      body: 'body',
      chars: 'chars',
      noProblems: 'No problems.',
      hint: 'Fix:',
    }

    const ZH = {
      label: '技能',
      title: '技能质量',
      subtitle:
        '列出提供方能发现的所有技能，以及决定模型能否找到它、能否加载到正确正文的 lint 结果。error 会让技能不可用或直接被丢弃；warning 削弱可发现性；info 是可打磨项。',
      refresh: '重新检查',
      scanning: '检查中…',
      updated: '更新于',
      checked: '已检查',
      errors: '错误',
      warnings: '警告',
      infos: '信息',
      clean: '无问题',
      noSkills: '扫描的根目录下没有发现技能。',
      noSkillsHint: '在 <项目>/.dsh/skills/<name>/SKILL.md 新建一个，或运行 skill_scaffold。',
      unavailable: '当前 profile 无法进行技能发现。',
      error: '出错',
      hostPending: '宿主侧尚未加载。安装本插件后需要重启一次 DSH：这个页面已经有面板了，但它背后的 RPC 服务还没注册。',
      colSkill: '技能',
      colSource: '来源',
      colIssues: '问题',
      colDescription: '描述',
      roots: '扫描根目录',
      show: '展开详情',
      hide: '收起详情',
      truncated: '技能数量已截断；调大插件配置里的 maxSkills 可检查更多。',
      duplicate: '重名',
      body: '正文',
      chars: '字符',
      noProblems: '没有问题。',
      hint: '修复建议：',
    }

    const CSS = [
      '.sk_view { display: flex; flex-direction: column; gap: 12px; padding: 18px 22px 40px; max-width: 1180px; box-sizing: border-box; color: inherit; }',
      '.sk_head h2 { margin: 0 0 4px; font-size: 16px; font-weight: 600; }',
      '.sk_head p { margin: 0; opacity: .7; font-size: 12px; line-height: 1.55; max-width: 780px; }',
      '.sk_bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.sk_btn { font: inherit; font-size: 12px; padding: 3px 10px; border-radius: 6px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; cursor: pointer; }',
      '.sk_btn:hover { background: rgba(127,127,127,.14); }',
      '.sk_btn:disabled { opacity: .45; cursor: default; }',
      '.sk_meta { font-size: 12px; opacity: .6; }',
      '.sk_chip { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid rgba(127,127,127,.35); white-space: nowrap; }',
      '.sk_chip.error { border-color: rgba(239,68,68,.6); color: #ef4444; }',
      '.sk_chip.warn { border-color: rgba(249,115,22,.6); color: #f97316; }',
      '.sk_chip.info { border-color: rgba(56,189,248,.55); color: #38bdf8; }',
      '.sk_chip.ok { border-color: rgba(34,197,94,.55); color: #22c55e; }',
      '.sk_roots { font-size: 11.5px; opacity: .62; line-height: 1.6; }',
      '.sk_roots code { font-size: 11px; }',
      '.sk_table { width: 100%; border-collapse: collapse; font-size: 12.5px; }',
      '.sk_table th { text-align: left; font-weight: 600; opacity: .6; padding: 6px 8px; border-bottom: 1px solid rgba(127,127,127,.25); white-space: nowrap; }',
      '.sk_table td { padding: 8px; border-bottom: 1px solid rgba(127,127,127,.13); vertical-align: top; }',
      '.sk_row { cursor: pointer; }',
      '.sk_row:hover td { background: rgba(127,127,127,.07); }',
      '.sk_row.has-errors td { background: rgba(239,68,68,.06); }',
      '.sk_name { font-weight: 600; }',
      '.sk_path { display: block; margin-top: 2px; font-size: 11px; opacity: .5; word-break: break-all; }',
      '.sk_desc { opacity: .8; line-height: 1.5; }',
      '.sk_desc.missing { opacity: .5; font-style: italic; }',
      '.sk_issues { display: flex; gap: 4px; flex-wrap: wrap; }',
      '.sk_details td { background: rgba(127,127,127,.05); padding: 4px 8px 12px; }',
      '.sk_problem { display: flex; gap: 8px; padding: 7px 0; border-bottom: 1px dashed rgba(127,127,127,.2); font-size: 12px; line-height: 1.5; }',
      '.sk_problem:last-child { border-bottom: 0; }',
      '.sk_level { flex: 0 0 52px; font-size: 10.5px; font-weight: 700; text-transform: uppercase; padding-top: 1px; }',
      '.sk_level.error { color: #ef4444; }',
      '.sk_level.warn { color: #f97316; }',
      '.sk_level.info { color: #38bdf8; }',
      '.sk_code { font-size: 10.5px; opacity: .5; margin-left: 6px; }',
      '.sk_hint { display: block; margin-top: 3px; opacity: .7; }',
      '.sk_hint b { opacity: .9; }',
      '.sk_empty { padding: 22px 4px; font-size: 13px; opacity: .75; }',
      '.sk_empty small { display: block; margin-top: 6px; opacity: .8; }',
      '.sk_err { padding: 10px 12px; border-radius: 8px; background: rgba(239,68,68,.12); color: #ef4444; font-size: 12.5px; }',
      '.sk_note { font-size: 11.5px; opacity: .55; line-height: 1.5; }',
    ].join('\n')

    function makeT(ctx) {
      return function t(key, fallback) {
        let id = 'en'
        try {
          // LocaleSnapshot has `active` (not `id`); the old `.id` read was always
          // undefined, which pinned every panel to English.
          const snap = typeof ctx.locale.getLocale === 'function' ? ctx.locale.getLocale() : ctx.locale.getSnapshot()
          id = String((snap && (snap.active || snap.id || snap.locale)) || id)
        } catch {}
        const dict = String(id).toLowerCase().startsWith('zh') ? ZH : EN
        return dict[key] || fallback || key
      }
    }

    function makeApi(ctx) {
      function call(method, args) {
        return ctx.connection.rpc.call('/api', 'skillLint/' + method, { args: args || {} }).then(
          function (response) {
            if (response && response.ok) return response.value
            const message = response && response.error ? response.error.message : 'skill lint remote call failed'
            const error = new Error(message)
            error.code = response && response.error ? response.error.code : 'REMOTE_FAILED'
            throw error
          },
          function (failure) {
            // A 404 means the Host half never registered the namespace — usually the
            // package was installed but the process still runs the previous module
            // generation. Say that instead of showing a raw transport error.
            const text = String((failure && failure.message) || failure || '')
            if (/404/.test(text)) {
              const error = new Error(text)
              error.code = 'HOST_NOT_LOADED'
              throw error
            }
            throw failure
          },
        )
      }
      return {
        snapshot: function () {
          return call('snapshot', {})
        },
      }
    }

    function Chip(props) {
      return h('span', { className: 'sk_chip ' + props.tone }, props.children)
    }

    function Issues(props) {
      const summary = props.summary || { errors: 0, warnings: 0, infos: 0 }
      if (summary.errors === 0 && summary.warnings === 0 && summary.infos === 0) {
        return h(Chip, { tone: 'ok' }, props.t('clean'))
      }
      return h(
        'span',
        { className: 'sk_issues' },
        summary.errors > 0 ? h(Chip, { tone: 'error' }, summary.errors + ' ' + props.t('errors')) : null,
        summary.warnings > 0 ? h(Chip, { tone: 'warn' }, summary.warnings + ' ' + props.t('warnings')) : null,
        summary.infos > 0 ? h(Chip, { tone: 'info' }, summary.infos + ' ' + props.t('infos')) : null,
      )
    }

    function Problems(props) {
      const problems = Array.isArray(props.problems) ? props.problems : []
      const t = props.t
      if (problems.length === 0) return h('div', { className: 'sk_problem' }, h('span', { className: 'sk_meta' }, t('noProblems')))
      return h(
        'div',
        null,
        problems.map(function (problem, index) {
          return h(
            'div',
            { className: 'sk_problem', key: problem.code + ':' + index },
            h('span', { className: 'sk_level ' + problem.level }, problem.level),
            h(
              'span',
              null,
              problem.message,
              h('span', { className: 'sk_code' }, problem.code),
              problem.hint
                ? h('span', { className: 'sk_hint' }, h('b', null, t('hint') + ' '), problem.hint)
                : null,
            ),
          )
        }),
      )
    }

    function SkillRow(props) {
      const skill = props.skill
      const t = props.t
      const [open, setOpen] = React.useState(false)
      const summary = skill.summary || { errors: 0, warnings: 0, infos: 0 }
      const hasErrors = summary.errors > 0
      return h(
        React.Fragment,
        null,
        h(
          'tr',
          {
            className: 'sk_row' + (hasErrors ? ' has-errors' : ''),
            onClick: function () {
              setOpen(function (value) {
                return !value
              })
            },
            title: open ? t('hide') : t('show'),
          },
          h(
            'td',
            null,
            h('div', { className: 'sk_name' }, skill.name || '(unnamed)'),
            h('span', { className: 'sk_path' }, skill.path),
          ),
          h('td', null, h('span', { className: 'sk_meta' }, skill.source || '—')),
          h('td', null, h(Issues, { summary: summary, t: t })),
          h(
            'td',
            null,
            skill.description
              ? h('div', { className: 'sk_desc' }, skill.description)
              : h('div', { className: 'sk_desc missing' }, '—'),
            h('span', { className: 'sk_meta' }, t('body') + ' ' + (skill.bodyChars || 0) + ' ' + t('chars')),
          ),
        ),
        open
          ? h('tr', { className: 'sk_details' }, h('td', { colSpan: 4 }, h(Problems, { problems: skill.problems, t: t })))
          : null,
      )
    }

    function Panel(props) {
      const api = props.api
      const t = props.t
      const [data, setData] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [updatedAt, setUpdatedAt] = React.useState(0)

      const load = React.useCallback(
        function () {
          setBusy(true)
          return api
            .snapshot()
            .then(function (value) {
              setData(value)
              setError(null)
              setUpdatedAt(Date.now())
              return value
            })
            .catch(function (failure) {
              setError({ code: failure && failure.code, message: (failure && failure.message) || String(failure) })
              return null
            })
            .then(function (value) {
              setBusy(false)
              return value
            })
        },
        [api],
      )

      React.useEffect(
        function () {
          load()
        },
        [load],
      )

      const skills = (data && data.skills) || []
      const summary = (data && data.summary) || { errors: 0, warnings: 0, infos: 0 }

      return h(
        'div',
        { className: 'sk_view' },
        h('div', { className: 'sk_head' }, h('h2', null, t('title')), h('p', null, t('subtitle'))),
        h(
          'div',
          { className: 'sk_bar' },
          h(
            'button',
            { className: 'sk_btn', type: 'button', disabled: busy, onClick: function () { load() } },
            busy ? t('scanning') : t('refresh'),
          ),
          data && data.available
            ? [
                h(Chip, { key: 'e', tone: summary.errors > 0 ? 'error' : 'ok' }, summary.errors + ' ' + t('errors')),
                h(Chip, { key: 'w', tone: summary.warnings > 0 ? 'warn' : 'ok' }, summary.warnings + ' ' + t('warnings')),
                h(Chip, { key: 'i', tone: summary.infos > 0 ? 'info' : 'ok' }, summary.infos + ' ' + t('infos')),
                h(
                  'span',
                  { className: 'sk_meta', key: 'm' },
                  skills.length + ' / ' + (data.checked || 0) + ' ' + t('checked') + ' · ' + t('updated') + ' ' + new Date(updatedAt).toLocaleTimeString(),
                ),
              ]
            : null,
        ),
        error
          ? h('div', { className: 'sk_err' }, error.code === 'HOST_NOT_LOADED' ? t('hostPending') : t('error') + ': ' + error.message)
          : null,
        data && data.available === false
          ? h('div', { className: 'sk_empty' }, t('unavailable'), data.reason ? h('small', null, data.reason) : null)
          : null,
        data && data.available && data.roots
          ? h(
              'div',
              { className: 'sk_roots' },
              t('roots') + ': ',
              data.roots.map(function (root, index) {
                return h(
                  'span',
                  { key: root.source + ':' + root.path },
                  index > 0 ? ' · ' : '',
                  h('code', null, root.source),
                  ' ' + (root.exists ? root.count : '—') + ' @ ' + root.path,
                )
              }),
            )
          : null,
        data && data.truncated ? h('div', { className: 'sk_note' }, t('truncated')) : null,
        data && data.available && skills.length === 0
          ? h('div', { className: 'sk_empty' }, t('noSkills'), h('small', null, t('noSkillsHint')))
          : null,
        data && skills.length > 0
          ? h(
              'table',
              { className: 'sk_table' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', null, t('colSkill')),
                  h('th', null, t('colSource')),
                  h('th', null, t('colIssues')),
                  h('th', null, t('colDescription')),
                ),
              ),
              h(
                'tbody',
                null,
                skills.map(function (skill, index) {
                  return h(SkillRow, { key: (skill.path || '') + ':' + index, skill: skill, t: t })
                }),
              ),
            )
          : null,
        data && data.duplicates && data.duplicates.length > 0
          ? h(
              'p',
              { className: 'sk_note' },
              t('duplicate') + ': ' +
                data.duplicates
                  .map(function (entry) {
                    return entry.name + ' (' + entry.paths.length + ')'
                  })
                  .join(' · '),
            )
          : null,
      )
    }

    return {
      inject: ['slots', 'connection', 'locale'],
      apply(ctx) {
        const style = document.createElement('style')
        style.dataset.plugin = 'dsh-skill-kit'
        style.textContent = CSS
        document.head.appendChild(style)
        ctx.effect(function () {
          return function () {
            style.remove()
          }
        })

        const t = makeT(ctx)
        const api = makeApi(ctx)

        ctx.slots.inject('conversation.view', function () {
          return ctx.slots.register(
            {
              name: 'conversation.view',
              id: 'skill-lint',
              order: 62,
              label: function () {
                return t('label', 'Skills')
              },
              inject: function () {
                return { api: api, t: t }
              },
            },
            Panel,
          )
        })
      },
    }
  },
})
