// dsh-skill-kit — Web client half.
// Three surfaces: a structured generator (spec -> preview -> write), the
// existing skill catalog with lint results, and a new-session skill loader.
// The loader's picker sits in `conversation.input.left`; an invisible bridge in
// `conversation.input.dock` captures `inputActions` so a chosen skill's prompt is
// inserted into the composer (never submitted). List data comes from
// skillKit/listSkills; the panel uses skillLint/{snapshot,generatePreview,
// generateWrite} and the Host re-lints every generated skill before writing it.
window.__ModuleLoader__.load({
  id: 'dsh-skill-kit',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const EN = {
      label: 'Skills',
      title: 'Skill studio',
      subtitle:
        'Generate a skill from a structured spec, then review the exact files and their lint report before writing. Errors hide or break a skill; warnings cost discoverability; infos are polish.',
      genTitle: 'Generate a skill',
      genIntro:
        'Fill the structured spec and preview the exact file set. Writing is atomic, gated on a clean lint report, and refuses to overwrite an existing skill.',
      existingTitle: 'Existing skills',
      existingIntro: 'Every skill the provider can discover, with the problems that decide whether a model finds it and loads the right body.',
      fldName: 'Name',
      namePh: 'release-notes',
      fldDescription: 'Description',
      descPh: 'Draft release notes from merged pull requests. Use when the user asks for release notes or a changelog.',
      descHint: 'One or two sentences: what it produces plus the concrete trigger. A missing "Use when ..." sentence is added automatically.',
      fldWhen: 'When to use (one per line)',
      whenPh: 'The user asks for a changelog or a release announcement.',
      fldProcedure: 'Procedure (one step per line)',
      procPh: 'Collect the merged pull requests since the last tag.\nGroup changes by type.\nWrite the note and verify every entry.',
      fldLanguage: 'Body language',
      fldDirectory: 'Skills root (optional)',
      dirPh: 'defaults to <workspace>/.dsh/skills, or $DSH_HOME/skills when the host has no workspace',
      withReference: 'Add a references/example.md for progressive disclosure',
      strictLabel: 'Strict: block writing on warnings too',
      confirmWriteTitle: 'Write the generated skill to disk?',
      confirmWriteCount: '{n} file(s) will be written under:',
      nonBlocking: 'Warnings and infos are listed but do not block writing unless strict mode is on.',
      preview: 'Preview',
      previewing: 'Generating…',
      writing: 'Writing…',
      write: 'Write to disk',
      filesTitle: 'Planned files',
      lintTitle: 'Lint report',
      previewEmpty: 'Fill the spec and press Preview to see the planned files and their lint report.',
      dryNote: 'Dry run: nothing was written. Review the files, then write.',
      wroteNote: 'Written atomically and re-linted from disk.',
      writtenTo: 'Skill directory',
      defaultGlobalNote:
        'This Host has no session workspace, so the skill goes to the user-global $DSH_HOME/skills. Pass a project root such as <project>/.dsh/skills to choose one explicitly.',
      genFailed: 'Generation failed',
      blockedNote: 'The preview has lint problems. Nothing is written until the spec is clean.',
      showFile: 'show content',
      hideFile: 'hide content',
      refresh: 'Lint again',
      scanning: 'Scanning…',
      updated: 'updated',
      checked: 'checked',
      errors: 'errors',
      warnings: 'warnings',
      infos: 'infos',
      clean: 'clean',
      noSkills: 'No skills found under the scanned roots.',
      noSkillsHint: 'Generate one above, create <project>/.dsh/skills/<name>/SKILL.md, or copy an existing skill into a scanned root.',
      unavailable: 'Skill discovery is unavailable in this profile.',
      error: 'Error',
      hostPending:
        'The Host half is not loaded yet. Restart DSH once after installing this plugin; this page already has the panel, but the RPC service behind it is not registered.',
      colSkill: 'Skill',
      colSource: 'Source',
      colIssues: 'Issues',
      colDescription: 'Description',
      roots: 'Actual scanned roots',
      show: 'show details',
      hide: 'hide details',
      truncated: 'The skill list was capped; raise maxSkills in the plugin config to inspect more.',
      truncatedDropped: '{n} skill(s) were not inspected.',
      duplicate: 'Duplicate name',
      body: 'body',
      chars: 'chars',
      noProblems: 'No problems.',
      hint: 'Fix:',
      loaderLabel: 'Skills',
      loaderTitle: 'Load a skill into this composer',
      loaderSearch: 'Search skills…',
      loaderLoading: 'Loading skills…',
      loaderEmpty: 'No skills found under the scanned roots.',
      loaderEmptyHint: 'Generate one in the Skills panel, or create <project>/.dsh/skills/<name>/SKILL.md.',
      loaderNoMatch: 'No skill matches this search.',
      loaderError: 'Could not load skills',
      loaderHint: 'Choosing a skill inserts its load prompt into the composer. It never sends the message.',
      loaderInserted: 'Skill prompt inserted into the composer.',
      loaderCopied: 'Load prompt copied to the clipboard.',
      loaderCopyFailed: 'Could not insert or copy the prompt; copy the skill name manually.',
      loaderChipTitle: 'Selected skill. Click to copy its load prompt.',
      loaderClear: 'Clear the selected skill',
      loaderRetry: 'Reload skills',
      loaderTruncated: 'The list is capped; {n} more skill(s) were not shown. Raise maxSkills to list them.',
      loaderErrors: '{n} root(s) could not be read.',
      loaderScanned: 'Scanned:',
      rootProjectDsh: 'Project · .dsh/skills',
      rootProjectAgents: 'Project · .agents/skills',
      rootCustom: 'Custom skill roots',
      rootUserDsh: 'User · $DSH_HOME/skills',
      rootUserAgents: 'User · ~/.agents/skills',
      loadSkill: 'Load in new session',
      loadHint: 'Stages the skill chip in the input bar and copies the prompt; you still send it yourself.',
      loadStaged: 'Staged in the composer skill chip and copied the load prompt.',
      languageEn: 'English (en)',
      languageZh: '中文 (zh)',
    }

    const ZH = {
      label: '技能',
      title: '技能工作台',
      subtitle:
        '用结构化 spec 生成技能，先预览将写入的文件与 lint 结果，确认干净后再落盘。error 会让技能不可用或直接被丢弃；warning 削弱可发现性；info 是可打磨项。',
      genTitle: '生成技能',
      genIntro: '填写结构化 spec 并预览完整文件集。落盘是原子写入，只有 lint 干净才会执行，并且拒绝覆盖已有技能。',
      existingTitle: '已有技能',
      existingIntro: '列出提供方能发现的所有技能，以及决定模型能否找到它、能否加载到正确正文的问题。',
      fldName: '名称',
      namePh: 'release-notes',
      fldDescription: '描述',
      descPh: '根据已合并的 PR 生成发布说明。当用户要求发布说明或变更日志时使用。',
      descHint: '一到两句：产出什么 + 具体触发场景。缺少「何时使用」时会自动补一句。',
      fldWhen: '何时使用（每行一条）',
      whenPh: '用户要求变更日志或发布公告。',
      fldProcedure: '步骤（每行一步）',
      procPh: '收集上一个发布标签之后的合并 PR。\n按变更类型分组。\n写出说明并核对每个条目。',
      fldLanguage: '正文语言',
      fldDirectory: '技能根目录（可选）',
      dirPh: '默认 <工作区>/.dsh/skills；宿主没有工作区时退回 $DSH_HOME/skills',
      withReference: '附带 references/example.md，用于渐进披露',
      strictLabel: '严格模式：warning 也阻止写入',
      confirmWriteTitle: '确认把生成的技能写入磁盘？',
      confirmWriteCount: '将写入 {n} 个文件，位置：',
      nonBlocking: 'warning 与 info 会完整列出，但默认不阻止写入；开启严格模式后 warning 会阻止。',
      preview: '预览',
      previewing: '生成中…',
      writing: '写入中…',
      write: '写入磁盘',
      filesTitle: '将写入的文件',
      lintTitle: 'Lint 结果',
      previewEmpty: '填好 spec 后点「预览」，即可查看将写入的文件与 lint 结果。',
      dryNote: '试运行：没有写入任何文件。确认文件后再写入。',
      wroteNote: '已原子写入，并从磁盘重新 lint。',
      writtenTo: '技能目录',
      defaultGlobalNote: '当前宿主没有会话工作区，因此写入用户级 $DSH_HOME/skills。要生成到项目，请显式填写技能根目录，例如 <项目>/.dsh/skills。',
      genFailed: '生成失败',
      blockedNote: '预览存在 lint 问题；在 spec 修好之前不会写入任何文件。',
      showFile: '展开内容',
      hideFile: '收起内容',
      refresh: '重新检查',
      scanning: '检查中…',
      updated: '更新于',
      checked: '已检查',
      errors: '错误',
      warnings: '警告',
      infos: '信息',
      clean: '无问题',
      noSkills: '扫描的根目录下没有发现技能。',
      noSkillsHint: '用上方生成器新建一个，或在 <项目>/.dsh/skills/<name>/SKILL.md 新建，或把已有技能复制到被扫描的根目录。',
      unavailable: '当前 profile 无法进行技能发现。',
      error: '出错',
      hostPending: '宿主侧尚未加载。安装本插件后需要重启一次 DSH：这个页面已经有面板了，但它背后的 RPC 服务还没注册。',
      colSkill: '技能',
      colSource: '来源',
      colIssues: '问题',
      colDescription: '描述',
      roots: '实际扫描根目录',
      show: '展开详情',
      hide: '收起详情',
      truncated: '技能数量已截断；调大插件配置里的 maxSkills 可检查更多。',
      truncatedDropped: '还有 {n} 个技能未检查。',
      duplicate: '重名',
      body: '正文',
      chars: '字符',
      noProblems: '没有问题。',
      hint: '修复建议：',
      loaderLabel: '技能',
      loaderTitle: '把技能加载到当前输入框',
      loaderSearch: '搜索技能…',
      loaderLoading: '加载技能中…',
      loaderEmpty: '扫描的根目录下没有发现技能。',
      loaderEmptyHint: '在技能面板里生成一个，或新建 <项目>/.dsh/skills/<name>/SKILL.md。',
      loaderNoMatch: '没有匹配的技能。',
      loaderError: '技能加载失败',
      loaderHint: '选择技能会把加载提示词插入输入框，不会自动发送消息。',
      loaderInserted: '技能提示词已插入输入框。',
      loaderCopied: '加载提示词已复制到剪贴板。',
      loaderCopyFailed: '无法插入或复制提示词，请手动复制技能名。',
      loaderChipTitle: '已选技能；点击可复制加载提示词。',
      loaderClear: '清除已选技能',
      loaderRetry: '重新加载技能',
      loaderTruncated: '列表已截断；还有 {n} 个技能没有显示，调大 maxSkills 可查看。',
      loaderErrors: '有 {n} 个根目录读取失败。',
      loaderScanned: '实际扫描：',
      rootProjectDsh: '项目 · .dsh/skills',
      rootProjectAgents: '项目 · .agents/skills',
      rootCustom: '自定义技能根目录',
      rootUserDsh: '用户 · $DSH_HOME/skills',
      rootUserAgents: '用户 · ~/.agents/skills',
      loadSkill: '加载到新会话',
      loadHint: '会在输入区显示技能芯片并复制提示词，仍由你手动发送。',
      loadStaged: '已暂存到输入区技能芯片，并复制了加载提示词。',
      languageEn: 'English (en)',
      languageZh: '中文 (zh)',
    }

    const CSS = [
      '.sk_view { display: flex; flex-direction: column; gap: 12px; padding: 18px 22px 40px; max-width: 1180px; box-sizing: border-box; color: inherit; }',
      '.sk_head h2 { margin: 0 0 4px; font-size: 16px; font-weight: 600; }',
      '.sk_head p { margin: 0; opacity: .7; font-size: 12px; line-height: 1.55; max-width: 820px; }',
      '.sk_zone { border: 1px solid rgba(127,127,127,.25); border-radius: 10px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }',
      '.sk_zoneHead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.sk_zoneHead h3 { margin: 0; font-size: 13.5px; font-weight: 600; }',
      '.sk_zoneHead p { margin: 0; font-size: 11.5px; opacity: .6; max-width: 720px; line-height: 1.5; }',
      '.sk_bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.sk_btn { font: inherit; font-size: 12px; padding: 3px 10px; border-radius: 6px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; cursor: pointer; }',
      '.sk_btn:hover { background: rgba(127,127,127,.14); }',
      '.sk_btn:disabled { opacity: .45; cursor: default; }',
      '.sk_btn.primary { border-color: rgba(56,189,248,.55); color: #38bdf8; }',
      '.sk_meta { font-size: 12px; opacity: .6; }',
      '.sk_chip { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid rgba(127,127,127,.35); white-space: nowrap; }',
      '.sk_chip.error { border-color: rgba(239,68,68,.6); color: #ef4444; }',
      '.sk_chip.warn { border-color: rgba(249,115,22,.6); color: #f97316; }',
      '.sk_chip.info { border-color: rgba(56,189,248,.55); color: #38bdf8; }',
      '.sk_chip.ok { border-color: rgba(34,197,94,.55); color: #22c55e; }',
      '.sk_roots { font-size: 11.5px; opacity: .62; line-height: 1.6; }',
      '.sk_roots code { font-size: 11px; }',
      '.sk_form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }',
      '.sk_field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }',
      '.sk_field.full { grid-column: 1 / -1; }',
      '.sk_field label { font-weight: 600; opacity: .78; }',
      '.sk_field small { opacity: .55; line-height: 1.45; }',
      '.sk_input, .sk_textarea, .sk_select { font: inherit; font-size: 12.5px; color: inherit; background: rgba(127,127,127,.08); border: 1px solid rgba(127,127,127,.32); border-radius: 6px; padding: 6px 8px; box-sizing: border-box; width: 100%; }',
      '.sk_textarea { min-height: 84px; resize: vertical; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; line-height: 1.45; }',
      '.sk_check { display: flex; align-items: center; gap: 6px; font-size: 12px; opacity: .82; }',
      '.sk_split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }',
      '.sk_files { display: flex; flex-direction: column; gap: 6px; }',
      '.sk_file { border: 1px solid rgba(127,127,127,.2); border-radius: 8px; overflow: hidden; }',
      '.sk_fileHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px; font-size: 12px; background: rgba(127,127,127,.06); cursor: pointer; }',
      '.sk_fileHead code { font-size: 11.5px; }',
      '.sk_fileBody { margin: 0; padding: 9px; font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow: auto; background: rgba(127,127,127,.03); }',
      '.sk_banner { font-size: 12px; line-height: 1.5; padding: 7px 10px; border-radius: 8px; background: rgba(34,197,94,.12); color: #22c55e; }',
      '.sk_banner.err { background: rgba(239,68,68,.12); color: #ef4444; }',
      '.sk_banner.info { background: rgba(56,189,248,.1); color: #38bdf8; }',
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
      '.sk_empty { padding: 18px 4px; font-size: 13px; opacity: .75; }',
      '.sk_empty small { display: block; margin-top: 6px; opacity: .8; }',
      '.sk_err { padding: 10px 12px; border-radius: 8px; background: rgba(239,68,68,.12); color: #ef4444; font-size: 12.5px; }',
      '.sk_note { font-size: 11.5px; opacity: .55; line-height: 1.5; }',
      '.sk_loadRow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 4px 0 10px; border-bottom: 1px dashed rgba(127,127,127,.2); margin-bottom: 8px; }',
      '.skl_wrap { position: relative; display: flex; align-items: center; gap: 6px; }',
      '.skl_btn, .skl_chip, .skl_x, .skl_retry { font: inherit; font-size: 11.5px; color: inherit; background: rgba(127,127,127,.1); border: 1px solid rgba(127,127,127,.32); border-radius: 999px; cursor: pointer; }',
      '.skl_btn { display: flex; align-items: center; gap: 5px; padding: 3px 10px; height: 26px; box-sizing: border-box; }',
      '.skl_btn:hover, .skl_chip:hover, .skl_retry:hover { background: rgba(127,127,127,.2); }',
      '.skl_btn.open { border-color: rgba(56,189,248,.55); color: #38bdf8; }',
      '.skl_count { font-size: 10px; opacity: .7; border-radius: 999px; background: rgba(127,127,127,.22); padding: 0 5px; }',
      '.skl_chipWrap { display: inline-flex; align-items: center; gap: 2px; max-width: 190px; }',
      '.skl_chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; height: 26px; box-sizing: border-box; border-color: rgba(56,189,248,.5); color: #38bdf8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.skl_dot { font-size: 8px; }',
      '.skl_x { width: 22px; height: 22px; padding: 0; line-height: 20px; border-radius: 50%; font-size: 13px; }',
      '.skl_status { font-size: 11px; opacity: .7; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.skl_pop { position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 80; width: 340px; max-width: min(340px, 86vw); max-height: 380px; display: flex; flex-direction: column; gap: 6px; padding: 10px; box-sizing: border-box; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.4)); background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #262626)); color: var(--dsw-alias-label-primary, inherit); box-shadow: 0 12px 32px rgba(0,0,0,.38); }',
      '.skl_popHead { display: flex; align-items: center; gap: 6px; }',
      '.skl_search { flex: 1; min-width: 0; font: inherit; font-size: 12px; color: inherit; background: rgba(127,127,127,.1); border: 1px solid rgba(127,127,127,.3); border-radius: 6px; padding: 5px 8px; box-sizing: border-box; }',
      '.skl_retry { width: 27px; height: 27px; border-radius: 6px; flex: 0 0 auto; }',
      '.skl_retry:disabled { opacity: .4; cursor: default; }',
      '.skl_group { display: flex; flex-direction: column; gap: 2px; }',
      '.skl_groupHead { font-size: 10.5px; opacity: .55; padding: 5px 2px 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.skl_item { display: flex; flex-direction: column; gap: 1px; text-align: left; font: inherit; color: inherit; background: transparent; border: 0; border-radius: 6px; padding: 5px 7px; cursor: pointer; }',
      '.skl_item:hover { background: rgba(127,127,127,.14); }',
      '.skl_itemTop { display: flex; align-items: baseline; gap: 6px; min-width: 0; }',
      '.skl_itemName { font-size: 12.5px; font-weight: 600; }',
      '.skl_itemTitle { font-size: 10.5px; opacity: .55; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.skl_itemDesc { font-size: 11px; opacity: .7; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.skl_empty { padding: 14px 4px; font-size: 12px; line-height: 1.5; opacity: .8; }',
      '.skl_empty small { display: block; margin-top: 4px; opacity: .7; font-size: 11px; }',
      '.skl_foot { font-size: 10.5px; opacity: .55; line-height: 1.45; border-top: 1px solid rgba(127,127,127,.18); padding-top: 6px; }',
      '.skl_notice { font-size: 10.5px; line-height: 1.45; color: #f97316; }',
      '.skl_roots { font-size: 10px; opacity: .5; line-height: 1.4; word-break: break-all; }',
      '@media (max-width: 900px) { .sk_form { grid-template-columns: 1fr; } .sk_split { grid-template-columns: 1fr; } }',
    ].join('\n')

    function readLocale(ctx) {
      let id = 'en'
      try {
        // LocaleSnapshot has `active` (not `id`); the old `.id` read was always
        // undefined, which pinned every panel to English.
        const snap = typeof ctx.locale.getLocale === 'function' ? ctx.locale.getLocale() : ctx.locale.getSnapshot()
        id = String((snap && (snap.active || snap.id || snap.locale)) || id)
      } catch {}
      return id
    }

    function makeT(ctx) {
      const t = function t(key, fallback) {
        const id = readLocale(ctx)
        const dict = String(id).toLowerCase().startsWith('zh') ? ZH : EN
        return dict[key] || fallback || key
      }
      t.locale = function locale() {
        return String(readLocale(ctx)).toLowerCase().startsWith('zh') ? 'zh' : 'en'
      }
      return t
    }

    function makeApi(ctx) {
      function call(namespace, method, args) {
        return ctx.connection.rpc.call('/api', namespace + '/' + method, { args: args || {} }).then(
          function (response) {
            if (response && response.ok) return response.value
            const message = response && response.error ? response.error.message : 'skill kit remote call failed'
            const error = new Error(message)
            error.code = response && response.error ? response.error.code : 'REMOTE_FAILED'
            error.payload = response && response.value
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
          return call('skillLint', 'snapshot', {})
        },
        preview: function (spec) {
          // The Host method has one parameter named `spec`; source-mode Typert
          // descriptors use that name as the wire field and reject flat fields.
          return call('skillLint', 'generatePreview', { spec: spec })
        },
        write: function (spec) {
          return call('skillLint', 'generateWrite', { spec: spec })
        },
        listSkills: function () {
          return call('skillKit', 'listSkills', {})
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
      if (problems.length === 0) {
        return h('div', { className: 'sk_banner' }, props.t('noProblems'))
      }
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

    // -----------------------------------------------------------------------
    // Skill loader (new-session input bar)
    //
    // The picker itself lives in the list slot `conversation.input.left`, which
    // receives `{}` props. Writing into the composer needs the standard
    // `inputActions` handed to `conversation.input.dock`; an invisible bridge
    // component captures it. `inputActions.insertText` appends at the caret, so
    // an existing draft is preserved. `submit` is deliberately never called:
    // selecting a skill only stages the prompt.
    // -----------------------------------------------------------------------
    const loaderStore = {
      current: null,
      listeners: new Set(),
      get: function () {
        return this.current
      },
      set: function (skill) {
        this.current = skill || null
        const value = this.current
        this.listeners.forEach(function (listener) {
          listener(value)
        })
      },
      subscribe: function (listener) {
        this.listeners.add(listener)
        const listeners = this.listeners
        return function () {
          listeners.delete(listener)
        }
      },
    }

    let dockInputActions = null

    function SkillDockBridge(props) {
      React.useEffect(
        function () {
          const actions = props.inputActions || null
          if (actions) dockInputActions = actions
          return function () {
            if (dockInputActions === actions) dockInputActions = null
          }
        },
        [props.inputActions],
      )
      return null
    }

    /** Append the prompt to the composer draft; false when no write bridge exists. */
    function insertSkillPrompt(text) {
      const actions = dockInputActions
      if (!actions) return false
      try {
        if (typeof actions.captureInsertion !== 'function' || typeof actions.insertText !== 'function') return false
        const span = actions.captureInsertion()
        const start = span && typeof span.start === 'number' ? span.start : 0
        const payload = start > 0 ? '\n\n' + text : text
        return actions.insertText(payload, span) !== false
      } catch {
        return false
      }
    }

    /** Copy text to the clipboard, with an execCommand fallback for older contexts. */
    function copyToClipboard(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).catch(function () {
            legacyCopy(text)
          })
          return true
        }
      } catch {}
      return legacyCopy(text)
    }

    function legacyCopy(text) {
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.top = '-1000px'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const copied = typeof document.execCommand === 'function' && document.execCommand('copy')
        document.body.removeChild(area)
        return copied === true
      } catch {
        return false
      }
    }

    /** The short prompt a model should see when a skill is loaded on purpose. */
    function buildSkillPrompt(skill, lang) {
      const name = skill && skill.name ? String(skill.name) : 'skill'
      const description = skill && skill.description ? String(skill.description).trim() : ''
      if (lang === 'zh') {
        return (
          `请使用「${name}」技能来完成这个任务。` +
          (description === '' ? '' : `\n\n技能说明：${description}`) +
          '\n\n请按该技能的步骤执行；它已经覆盖的环节不要自行猜测。'
        )
      }
      return (
        `Use the "${name}" skill for this task.` +
        (description === '' ? '' : `\n\nSkill description: ${description}`) +
        '\n\nFollow the procedure in that skill; do not guess the steps it already covers.'
      )
    }

    function rootLabel(source, t) {
      const keys = {
        'project-dsh': 'rootProjectDsh',
        'project-agents': 'rootProjectAgents',
        custom: 'rootCustom',
        'user-dsh': 'rootUserDsh',
        'user-agents': 'rootUserAgents',
      }
      return t(keys[source] || 'rootCustom', source)
    }

    function SkillLoader(props) {
      const api = props.api
      const t = props.t
      const [open, setOpen] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const [data, setData] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [failure, setFailure] = React.useState(null)
      const [selected, setSelected] = React.useState(loaderStore.get())
      const [status, setStatus] = React.useState('')
      const wrapRef = React.useRef(null)

      React.useEffect(function () {
        return loaderStore.subscribe(setSelected)
      }, [])

      React.useEffect(
        function () {
          if (status === '') return undefined
          const timer = window.setTimeout(function () {
            setStatus('')
          }, 4500)
          return function () {
            window.clearTimeout(timer)
          }
        },
        [status],
      )

      const load = React.useCallback(
        function () {
          setLoading(true)
          setFailure(null)
          api
            .listSkills()
            .then(function (value) {
              setData(value)
              if (value && value.ok === false) setFailure(value.reason || t('loaderError'))
            })
            .catch(function (error) {
              setFailure(error && error.code === 'HOST_NOT_LOADED' ? t('hostPending') : (error && error.message) || String(error))
            })
            .then(function () {
              setLoading(false)
            })
        },
        [api, t],
      )

      React.useEffect(
        function () {
          if (open) load()
        },
        [open, load],
      )

      React.useEffect(
        function () {
          if (!open) return undefined
          function onPointerDown(event) {
            if (wrapRef.current !== null && !wrapRef.current.contains(event.target)) setOpen(false)
          }
          function onKeyDown(event) {
            if (event.key === 'Escape') setOpen(false)
          }
          document.addEventListener('mousedown', onPointerDown, true)
          document.addEventListener('keydown', onKeyDown, true)
          return function () {
            document.removeEventListener('mousedown', onPointerDown, true)
            document.removeEventListener('keydown', onKeyDown, true)
          }
        },
        [open],
      )

      function choose(skill) {
        loaderStore.set(skill)
        const prompt = buildSkillPrompt(skill, t.locale())
        if (insertSkillPrompt(prompt)) {
          setStatus(t('loaderInserted'))
        } else {
          setStatus(copyToClipboard(prompt) ? t('loaderCopied') : t('loaderCopyFailed'))
        }
        setOpen(false)
      }

      function copySelected() {
        if (!selected) return
        const copied = copyToClipboard(buildSkillPrompt(selected, t.locale()))
        setStatus(copied ? t('loaderCopied') : t('loaderCopyFailed'))
      }

      const groups = data && Array.isArray(data.groups) ? data.groups : []
      const needle = query.trim().toLowerCase()
      const visible = groups
        .map(function (group) {
          const items = (Array.isArray(group.skills) ? group.skills : []).filter(function (skill) {
            if (needle === '') return true
            const haystack = (skill.name + ' ' + skill.title + ' ' + skill.description).toLowerCase()
            return haystack.indexOf(needle) !== -1
          })
          return { group: group, items: items }
        })
        .filter(function (entry) {
          return entry.items.length > 0
        })
      const total = data && Array.isArray(data.skills) ? data.skills.length : 0
      const roots = data && Array.isArray(data.roots) ? data.roots : []
      const notices = []
      if (data && data.truncated) {
        notices.push(t('loaderTruncated').replace('{n}', String(data.dropped || 0)))
      }
      if (data && Array.isArray(data.errors) && data.errors.length > 0) {
        notices.push(
          t('loaderErrors').replace('{n}', String(data.errors.length)) +
            ' ' +
            (data.errors[0] && data.errors[0].message ? data.errors[0].message : ''),
        )
      }

      return h(
        'div',
        { className: 'skl_wrap', ref: wrapRef },
        selected
          ? h(
              'span',
              { className: 'skl_chipWrap' },
              h(
                'button',
                { type: 'button', className: 'skl_chip', title: t('loaderChipTitle'), onClick: copySelected },
                h('span', { className: 'skl_dot' }, '●'),
                selected.name,
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'skl_x',
                  title: t('loaderClear'),
                  onClick: function () {
                    loaderStore.set(null)
                    setStatus('')
                  },
                },
                '×',
              ),
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'skl_btn' + (open ? ' open' : ''),
            title: t('loaderTitle'),
            'aria-haspopup': 'listbox',
            'aria-expanded': open,
            onClick: function () {
              setOpen(function (value) {
                return !value
              })
            },
          },
          h('span', null, t('loaderLabel')),
          total > 0 ? h('span', { className: 'skl_count' }, String(total)) : null,
        ),
        status !== '' ? h('span', { className: 'skl_status', title: status }, status) : null,
        open
          ? h(
              'div',
              { className: 'skl_pop' },
              h(
                'div',
                { className: 'skl_popHead' },
                h('input', {
                  className: 'skl_search',
                  value: query,
                  autoFocus: true,
                  placeholder: t('loaderSearch'),
                  spellCheck: false,
                  onChange: function (event) {
                    setQuery(event.target.value)
                  },
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'skl_retry',
                    title: t('loaderRetry'),
                    disabled: loading,
                    onClick: load,
                  },
                  '↻',
                ),
              ),
              loading
                ? h('div', { className: 'skl_empty' }, t('loaderLoading'))
                : failure !== null && total === 0
                  ? h('div', { className: 'skl_empty' }, h('div', null, t('loaderError')), h('small', null, failure))
                  : visible.length === 0
                    ? h(
                        'div',
                        { className: 'skl_empty' },
                        h('div', null, needle === '' ? t('loaderEmpty') : t('loaderNoMatch')),
                        h('small', null, t('loaderEmptyHint')),
                      )
                    : visible.map(function (entry) {
                        const group = entry.group
                        return h(
                          'div',
                          { className: 'skl_group', key: group.source + ':' + group.path },
                          h('div', { className: 'skl_groupHead' }, rootLabel(group.source, t) + ' · ' + group.path),
                          entry.items.map(function (skill) {
                            return h(
                              'button',
                              {
                                type: 'button',
                                className: 'skl_item',
                                key: skill.path,
                                title: skill.description || skill.title,
                                onClick: function () {
                                  choose(skill)
                                },
                              },
                              h(
                                'div',
                                { className: 'skl_itemTop' },
                                h('span', { className: 'skl_itemName' }, skill.name),
                                h('span', { className: 'skl_itemTitle' }, skill.title),
                              ),
                              skill.descriptionFirstLine !== ''
                                ? h('div', { className: 'skl_itemDesc' }, skill.descriptionFirstLine)
                                : null,
                            )
                          }),
                        )
                      }),
              notices.length > 0
                ? h(
                    'div',
                    { className: 'skl_notice' },
                    notices.map(function (notice, index) {
                      return h('div', { key: 'notice:' + index }, notice)
                    }),
                  )
                : null,
              roots.length > 0
                ? h(
                    'div',
                    { className: 'skl_roots' },
                    t('loaderScanned') + ' ' + roots.map(function (root) { return root.path }).join(' · '),
                  )
                : null,
              h('div', { className: 'skl_foot' }, t('loaderHint')),
            )
          : null,
      )
    }

    function Field(props) {
      return h(
        'div',
        { className: 'sk_field' + (props.full ? ' full' : '') },
        h('label', { htmlFor: props.id }, props.label),
        props.children,
        props.hint ? h('small', null, props.hint) : null,
      )
    }

    function FileCard(props) {
      const file = props.file
      const t = props.t
      const [open, setOpen] = React.useState(false)
      return h(
        'div',
        { className: 'sk_file' },
        h(
          'div',
          {
            className: 'sk_fileHead',
            onClick: function () {
              setOpen(function (value) {
                return !value
              })
            },
          },
          h('code', null, file.path),
          h('span', { className: 'sk_meta' }, (file.chars || (file.content || '').length) + ' ' + t('chars') + ' · ' + (open ? t('hideFile') : t('showFile'))),
        ),
        open ? h('pre', { className: 'sk_fileBody' }, file.content) : null,
      )
    }

    function linesOf(value) {
      return String(value || '')
        .split(/\r?\n/)
        .map(function (line) {
          return line.trim().replace(/^(?:[-*]|\d+[.)])\s+/, '')
        })
        .filter(function (line) {
          return line !== ''
        })
    }

    function buildSpec(form) {
      const spec = {
        name: form.name.trim(),
        description: form.description.trim(),
        whenToUse: linesOf(form.whenToUse),
        procedure: linesOf(form.procedure),
        language: form.language,
        strict: form.strict === true,
      }
      if (form.directory.trim() !== '') spec.directory = form.directory.trim()
      if (form.withReference) {
        spec.references = [
          {
            path: 'references/example.md',
            title: form.language === 'zh' ? '使用细则' : 'Usage notes',
            whenToRead: form.language === 'zh' ? '需要更多上下文' : 'a step needs more context than the one-line procedure',
          },
        ]
      }
      return spec
    }

    function Generator(props) {
      const api = props.api
      const t = props.t
      const [form, setForm] = React.useState({
        name: '',
        description: '',
        whenToUse: '',
        procedure: '',
        language: 'en',
        directory: '',
        withReference: true,
        strict: false,
      })
      const [preview, setPreview] = React.useState(null)
      const [previewSpec, setPreviewSpec] = React.useState(null)
      const [failure, setFailure] = React.useState(null)
      const [busy, setBusy] = React.useState('')

      function invalidatePreview() {
        setPreview(null)
        setPreviewSpec(null)
      }

      function update(field) {
        return function (event) {
          const value = event && event.target ? event.target.value : event
          setForm(function (current) {
            const next = Object.assign({}, current)
            next[field] = value
            return next
          })
          invalidatePreview()
        }
      }

      function runPreview() {
        const spec = buildSpec(form)
        setBusy('preview')
        setFailure(null)
        invalidatePreview()
        api
          .preview(spec)
          .then(function (value) {
            setPreview(value)
            setPreviewSpec(spec)
          })
          .catch(function (error) {
            setFailure({ code: error && error.code, message: (error && error.message) || String(error) })
          })
          .then(function () {
            setBusy('')
          })
      }

      function runWrite() {
        // Only the exact spec a successful preview produced may be written. Any
        // edit clears both, so the confirmation dialog cannot describe another file.
        const spec = previewSpec
        if (spec === null) return
        const files = preview && Array.isArray(preview.files) ? preview.files : []
        const paths = files.map(function (file) {
          return file.path
        })
        const lines = []
        if (preview && preview.skillDir) lines.push(preview.skillDir, '')
        lines.push(paths.join('\n'), '')
        lines.push(t('confirmWriteCount').replace('{n}', String(paths.length)))
        try {
          if (typeof window === 'undefined' || typeof window.confirm !== 'function') return
          if (!window.confirm(t('confirmWriteTitle') + '\n\n' + lines.join('\n'))) return
        } catch {
          return
        }

        setBusy('write')
        setFailure(null)
        api
          .write(Object.assign({}, spec, { confirm: true }))
          .then(function (value) {
            setPreview(value)
            if (value && value.ok === true && props.onWritten) props.onWritten()
          })
          .catch(function (error) {
            setFailure({ code: error && error.code, message: (error && error.message) || String(error) })
          })
          .then(function () {
            setBusy('')
          })
      }

      const lint = preview && preview.lint ? preview.lint : null
      const blocked = preview ? preview.blocked === true || (lint !== null && lint.summary.errors > 0) : true
      const nonBlocking = Boolean(lint && lint.summary.warnings + lint.summary.infos > 0)
      const files = preview && Array.isArray(preview.files) ? preview.files : []

      return h(
        'section',
        { className: 'sk_zone' },
        h(
          'div',
          { className: 'sk_zoneHead' },
          h('h3', null, t('genTitle')),
          h('p', null, t('genIntro')),
        ),
        h(
          'div',
          { className: 'sk_form' },
          h(
            Field,
            { id: 'sk-name', label: t('fldName') },
            h('input', {
              id: 'sk-name',
              className: 'sk_input',
              value: form.name,
              placeholder: t('namePh'),
              spellCheck: false,
              onChange: update('name'),
            }),
          ),
          h(
            Field,
            { id: 'sk-lang', label: t('fldLanguage') },
            h(
              'select',
              { id: 'sk-lang', className: 'sk_select', value: form.language, onChange: update('language') },
              h('option', { value: 'en' }, t('languageEn')),
              h('option', { value: 'zh' }, t('languageZh')),
            ),
          ),
          h(
            Field,
            { id: 'sk-desc', label: t('fldDescription'), hint: t('descHint'), full: true },
            h('textarea', {
              id: 'sk-desc',
              className: 'sk_textarea',
              value: form.description,
              placeholder: t('descPh'),
              onChange: update('description'),
            }),
          ),
          h(
            Field,
            { id: 'sk-when', label: t('fldWhen'), full: true },
            h('textarea', {
              id: 'sk-when',
              className: 'sk_textarea',
              value: form.whenToUse,
              placeholder: t('whenPh'),
              onChange: update('whenToUse'),
            }),
          ),
          h(
            Field,
            { id: 'sk-proc', label: t('fldProcedure'), full: true },
            h('textarea', {
              id: 'sk-proc',
              className: 'sk_textarea',
              value: form.procedure,
              placeholder: t('procPh'),
              onChange: update('procedure'),
            }),
          ),
          h(
            Field,
            { id: 'sk-dir', label: t('fldDirectory') },
            h('input', {
              id: 'sk-dir',
              className: 'sk_input',
              value: form.directory,
              placeholder: t('dirPh'),
              onChange: update('directory'),
            }),
          ),
          h(
            'div',
            { className: 'sk_field' },
            h(
              'label',
              { className: 'sk_check' },
              h('input', {
                type: 'checkbox',
                checked: form.withReference,
                onChange: function (event) {
                  const checked = event.target.checked
                  setForm(function (current) {
                    const next = Object.assign({}, current)
                    next.withReference = checked
                    return next
                  })
                  invalidatePreview()
                },
              }),
              t('withReference'),
            ),
          ),
          h(
            'div',
            { className: 'sk_field' },
            h(
              'label',
              { className: 'sk_check' },
              h('input', {
                type: 'checkbox',
                checked: form.strict,
                onChange: function (event) {
                  const checked = event.target.checked
                  setForm(function (current) {
                    const next = Object.assign({}, current)
                    next.strict = checked
                    return next
                  })
                  invalidatePreview()
                },
              }),
              t('strictLabel'),
            ),
          ),
        ),
        h(
          'div',
          { className: 'sk_bar' },
          h(
            'button',
            { className: 'sk_btn primary', type: 'button', disabled: busy !== '', onClick: runPreview },
            busy === 'preview' ? t('previewing') : t('preview'),
          ),
          h(
            'button',
            {
              className: 'sk_btn',
              type: 'button',
              disabled:
                busy !== '' || !preview || !previewSpec || preview.ok === false || blocked || preview.dryRun === false,
              onClick: runWrite,
            },
            busy === 'write' ? t('writing') : t('write'),
          ),
        ),
        failure
          ? h(
              'div',
              { className: 'sk_banner err' },
              (failure.code === 'HOST_NOT_LOADED' ? t('hostPending') : t('genFailed') + ': ' + (failure.message || failure.code)),
            )
          : null,
        preview === null ? h('div', { className: 'sk_note' }, t('previewEmpty')) : null,
        preview && preview.ok === false ? h('div', { className: 'sk_banner err' }, preview.error ? preview.error.message : t('blockedNote')) : null,
        preview && preview.ok === true
          ? h(
              'div',
              { className: 'sk_banner' + (preview.dryRun === false ? '' : ' info') },
              preview.dryRun === false
                ? t('wroteNote') + ' ' + (preview.skillDir || '')
                : t('dryNote'),
            )
          : null,
        preview && preview.ok === true && preview.dryRun !== false && blocked
          ? h('div', { className: 'sk_banner err' }, t('blockedNote'))
          : null,
        preview && preview.ok === true && preview.directorySource === 'default-global'
          ? h('div', { className: 'sk_note' }, t('defaultGlobalNote'))
          : null,
        preview && preview.ok === true && preview.dryRun !== false && !blocked && nonBlocking
          ? h('div', { className: 'sk_note' }, t('nonBlocking'))
          : null,
        files.length > 0
          ? h(
              'div',
              { className: 'sk_split' },
              h(
                'div',
                { className: 'sk_files' },
                h('div', { className: 'sk_zoneHead' }, h('h3', null, t('filesTitle'))),
                files.map(function (file, index) {
                  return h(FileCard, { key: file.path + ':' + index, file: file, t: t })
                }),
              ),
              h(
                'div',
                { className: 'sk_files' },
                h(
                  'div',
                  { className: 'sk_zoneHead' },
                  h('h3', null, t('lintTitle')),
                  lint ? h(Issues, { summary: lint.summary, t: t }) : null,
                ),
                lint ? h(Problems, { problems: lint.problems, t: t }) : null,
              ),
            )
          : null,
      )
    }

    function SkillRow(props) {
      const skill = props.skill
      const t = props.t
      const [open, setOpen] = React.useState(false)
      const [loaded, setLoaded] = React.useState(false)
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
          ? h(
              'tr',
              { className: 'sk_details' },
              h(
                'td',
                { colSpan: 4 },
                h(
                  'div',
                  { className: 'sk_loadRow' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'sk_btn',
                      onClick: function (event) {
                        event.stopPropagation()
                        if (props.onLoad) props.onLoad(skill)
                        setLoaded(true)
                      },
                    },
                    (loaded ? '✓ ' : '') + t('loadSkill'),
                  ),
                  h('span', { className: 'sk_meta' }, loaded ? t('loadStaged') : t('loadHint')),
                ),
                h(Problems, { problems: skill.problems, t: t }),
              ),
            )
          : null,
      )
    }

    function ExistingSkills(props) {
      const t = props.t
      const data = props.data
      const skills = (data && data.skills) || []
      const summary = (data && data.summary) || { errors: 0, warnings: 0, infos: 0 }

      return h(
        'section',
        { className: 'sk_zone' },
        h(
          'div',
          { className: 'sk_zoneHead' },
          h('h3', null, t('existingTitle')),
          h('p', null, t('existingIntro')),
        ),
        h(
          'div',
          { className: 'sk_bar' },
          h(
            'button',
            { className: 'sk_btn', type: 'button', disabled: props.busy, onClick: props.load },
            props.busy ? t('scanning') : t('refresh'),
          ),
          data && data.available
            ? [
                h(Chip, { key: 'e', tone: summary.errors > 0 ? 'error' : 'ok' }, summary.errors + ' ' + t('errors')),
                h(Chip, { key: 'w', tone: summary.warnings > 0 ? 'warn' : 'ok' }, summary.warnings + ' ' + t('warnings')),
                h(Chip, { key: 'i', tone: summary.infos > 0 ? 'info' : 'ok' }, summary.infos + ' ' + t('infos')),
                h(
                  'span',
                  { className: 'sk_meta', key: 'm' },
                  skills.length + ' / ' + (data.checked || 0) + ' ' + t('checked') + ' · ' + t('updated') + ' ' + new Date(props.updatedAt).toLocaleTimeString(),
                ),
              ]
            : null,
        ),
        props.error
          ? h('div', { className: 'sk_err' }, props.error.code === 'HOST_NOT_LOADED' ? t('hostPending') : t('error') + ': ' + props.error.message)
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
                  root.error ? h('span', null, ' ⚠ ' + root.error) : null,
                )
              }),
            )
          : null,
        data && data.truncated
          ? h(
              'div',
              { className: 'sk_note' },
              t('truncated') +
                (data.dropped > 0 ? ' ' + t('truncatedDropped').replace('{n}', String(data.dropped)) : ''),
            )
          : null,
        data && Array.isArray(data.notices) && data.notices.length > 0
          ? data.notices.map(function (notice, index) {
              return h('div', { className: 'sk_note', key: 'notice:' + index }, notice.message)
            })
          : null,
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
                  return h(SkillRow, {
                    key: (skill.path || '') + ':' + index,
                    skill: skill,
                    t: t,
                    onLoad: props.onLoad,
                  })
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

    function Panel(props) {
      const api = props.api
      const t = props.t
      const [data, setData] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [updatedAt, setUpdatedAt] = React.useState(0)
      const [staged, setStaged] = React.useState('')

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

      const loadSkill = React.useCallback(
        function (skill) {
          // Stage the chip in the composer and copy the prompt. The panel never
          // sends anything; the user still pastes or edits before sending.
          loaderStore.set(skill)
          copyToClipboard(buildSkillPrompt(skill, t.locale()))
          setStaged(skill.name || '')
        },
        [t],
      )

      return h(
        'div',
        { className: 'sk_view' },
        h('div', { className: 'sk_head' }, h('h2', null, t('title')), h('p', null, t('subtitle'))),
        staged !== '' ? h('div', { className: 'sk_banner' }, t('loadStaged') + ' ' + staged) : null,
        h(Generator, { api: api, t: t, onWritten: load }),
        h(ExistingSkills, { data: data, error: error, busy: busy, updatedAt: updatedAt, load: load, onLoad: loadSkill, t: t }),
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

        // Invisible bridge: conversation.input.dock is the slot whose standard
        // props carry `inputActions`. It renders nothing; selecting a skill writes
        // through this bridge, never through a guessed private API.
        ctx.slots.inject('conversation.input.dock', function () {
          return ctx.slots.register(
            {
              name: 'conversation.input.dock',
              id: 'skill-loader-bridge',
              order: 95,
            },
            SkillDockBridge,
          )
        })

        // The picker itself: a list slot on the left of the composer, next to the
        // attach button. List slots compose, so this never shadows the input bar.
        ctx.slots.inject('conversation.input.left', function () {
          return ctx.slots.register(
            {
              name: 'conversation.input.left',
              id: 'skill-loader',
              order: 40,
              label: function () {
                return t('loaderLabel', 'Skills')
              },
            },
            function () {
              return h(SkillLoader, { api: api, t: t })
            },
          )
        })
      },
    }
  },
})
