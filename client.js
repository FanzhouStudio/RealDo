/** RealDo for DSH Web 0.2.3-alpha.3: extend the native model toolbar, not the editor. */
window.__ModuleLoader__.load({
  id: '@relay-lab/dsh-dual-agent',
  factory(require) {
    const React = require('react')
    const { createElement: h, useEffect, useState } = React
    // Add the name here and its adapter on the host when integrating another
    // external agent; it automatically gets an editable ring, even before a
    // supported usage adapter is available.
    const names = { dsh: 'Built-in', codex: 'Codex', antigravity: 'Antigravity' }
    const ringProviders = Object.keys(names).filter(id => id !== 'dsh')
    const ringPalette = ['#8898ad', '#69ae98', '#b08dc1', '#c09769', '#6389af']
    const ringKey = 'relay-agent-usage-rings-v1'
    const mention = /^@(codex|antigravity|agy|反重力)(?=[\s:：]|$)/iu
    const labels = {
      en: {
        agent: 'Agent', choose: 'Select agent', model: 'Select model', defaultModel: 'Agent default', loading: 'Loading models…',
        chooseFirst: 'Select an agent first. Your draft is still here.', emptyModels: 'No models reported by this agent.',
        usage: 'Agent usage', ringSettings: 'Ring settings', outer: 'Move outward', inner: 'Move inward',
        ringColor: 'Ring color', showRing: 'Show ring', noRings: 'No rings selected',
        noOfficialUsage: 'This agent does not provide remaining quota through the connected interface.',
        usageSource: 'Usage source', weekly: 'Weekly limit', hours: 'hour limit',
        daily: 'Daily limit', window: 'Usage limit', credits: 'Credits', manage: 'Manage usage',
        noUsage: 'Codex usage is unavailable.', loadingUsage: 'Reading Codex usage…', left: 'left', refresh: 'Refresh', reply: 'Agent replies', working: 'Working…',
        handoff: 'Context handed off', source: 'Read-only test workspace configured at launch',
        busy: 'This agent is already working. You can send to the other agent.',
        textOnly: 'RealDo accepts plain text only. Your draft and attachments were kept.',
        missing: 'Add a message after the agent mention.',
        failure: 'No reply from the agent:', login: 'Sign in to the official CLI with your subscription.',
        install: 'Official CLI not found; check installation and PATH.',
        unavailable: 'Start RealDo with a configured test workspace.',
        plan: 'Antigravity did not offer plan mode. No prompt was sent.',
        retry: 'Restore draft',
      },
      zh: {
        agent: '智能体', choose: '选择智能体', model: '选择模型', defaultModel: '智能体默认模型', loading: '正在读取模型…',
        chooseFirst: '请先选择智能体，草稿已保留。', emptyModels: '智能体未提供模型列表。',
        usage: '智能体额度', ringSettings: '圆环设置', outer: '移到外圈', inner: '移到内圈',
        ringColor: '圆环颜色', showRing: '显示圆环', noRings: '未启用圆环',
        noOfficialUsage: '这个智能体当前接入的接口没有返回剩余额度。',
        usageSource: '额度来源', weekly: '每周额度', hours: '小时额度',
        daily: '每日额度', window: '用量额度', credits: '点数', manage: '管理用量',
        noUsage: '目前无法读取 Codex 额度。', loadingUsage: '正在读取 Codex 额度…', left: '剩余', refresh: '刷新', reply: '智能体回复', working: '执行中…',
        handoff: '已接续另一位智能体的结论', source: '只读检查启动时指定的测试目录',
        busy: '该智能体还在执行，可以先发给另一位。',
        textOnly: 'RealDo 暂只支持纯文本，草稿和附件已保留。',
        missing: '请在 @ 智能体后输入消息。',
        failure: '本次没有收到回复：', login: '请先在官方 CLI 登录对应订阅。',
        install: '找不到官方 CLI，请检查安装和 PATH。',
        unavailable: '请先为 RealDo 指定测试目录。',
        plan: '该版本的 Antigravity 没有计划模式，消息未发出。',
        retry: '恢复草稿',
      },
    }
    const errors = {
      'workspace-not-configured': 'unavailable', 'subscription-login-required': 'login',
      'cli-not-installed': 'install', 'agent-busy': 'busy', 'agy-plan-unavailable': 'plan',
    }
    const initial = () => ({ target: null, models: {}, picked: {}, rows: [], busy: {} })
    const rooms = new Map()
    const watchers = new Map()
    const installed = new WeakMap()
    function current(id) { return rooms.get(id) || initial() }
    function update(id, fn) {
      const next = fn(current(id))
      rooms.set(id, next)
      for (const watcher of watchers.get(id) || []) watcher(next)
    }
    function useRoom(id) {
      const [s, set] = useState(() => current(id))
      useEffect(() => {
        let setOf = watchers.get(id)
        if (!setOf) watchers.set(id, setOf = new Set())
        setOf.add(set)
        set(current(id))
        return () => { setOf.delete(set); if (!setOf.size) watchers.delete(id) }
      }, [id])
      return s
    }
    function choice(text, fallback) {
      const hit = mention.exec(text)
      return hit ? (hit[1].toLowerCase() === 'codex' ? 'codex' : 'antigravity') : fallback
    }
    async function send(id, agent, raw, input, revision, model) {
      const key = globalThis.crypto.randomUUID()
      update(id, s => ({
        ...s, busy: { ...s.busy, [agent]: true },
        rows: [...s.rows.slice(-29), { key, agent, text: raw, pending: true }],
      }))
      input.setDraft('')
      const cleared = input.state.getSnapshot()
      // Only restore the draft automatically when the user has not typed anything new.
      const safeRev = cleared.draft === '' ? cleared.draftRev : revision
      function settle(part) {
        update(id, s => ({
          ...s, busy: { ...s.busy, [agent]: false },
          rows: s.rows.map(item => item.key === key ? { ...item, ...part, pending: false } : item),
        }))
      }
      try {
        const body = await api('turn', { session: id, agent, text: raw, model })
        settle({ reply: body.reply, handedOff: body.handedOff })
      } catch (err) {
        settle({ error: err.message })
        const latest = input.state.getSnapshot()
        if (latest.phase === 'plain' && latest.draft === '' && latest.draftRev === safeRev) input.setDraft(raw)
      }
    }
    /**
     * DSH version-pinned adapter. Both original Send and Enter use the same
     * resident SessionInputShell, and native mode continues through its original method.
     */
    function bindSubmit(input, id, t) {
      const existing = installed.get(input)
      if (existing) {
        ++existing.views
        return existing.release
      }
      const original = input.submit
      function wrapped(mode, source, allowEmpty) {
        const s = input.state.getSnapshot()
        const raw = s.draft.trim()
        const agent = choice(raw, current(id).target)
        if (agent === 'dsh' || raw.startsWith('/') || s.phase === 'claimed' || allowEmpty
          || (source !== 'click' && source !== 'enter')) {
          return original.call(this, mode, source, allowEmpty)
        }
        if (!raw || s.phase !== 'plain') return
        if (!agent) { input.notify('info', t('chooseFirst')); return }
        if (s.attachmentIds.length || s.occurrences.length) { input.notify('error', t('textOnly')); return }
        if (/^@(codex|antigravity|agy|反重力)[:：]?$/iu.test(raw)) { input.notify('error', t('missing')); return }
        if (current(id).busy[agent]) { input.notify('info', t('busy')); return }
        void send(id, agent, raw, input, s.draftRev, current(id).picked[agent] ?? null)
      }
      input.submit = wrapped
      const record = { views: 1, release() {
        if (--record.views !== 0) return
        if (input.submit === wrapped) input.submit = original
        installed.delete(input)
      } }
      installed.set(input, record)
      return record.release
    }
    async function api(path, payload) {
      const response = await fetch('/api/relay-dual-agent/' + path, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'relay-failed')
      return body
    }
    function fetchModels(id, agent) {
      const prev = current(id).models[agent]
      if (prev?.pending || prev?.items) return
      function store(value) {
        update(id, s => ({ ...s, models: { ...s.models, [agent]: value } }))
      }
      store({ pending: true })
      void api('models', { session: id, agent }).then(r => store({ items: r.models }),
        e => store({ error: e.message }))
    }
    const chip = {
      display: 'inline-flex', alignItems: 'center', gap: 4, height: 28, padding: '0 4px 0 8px',
      border: 'none', borderRadius: 'var(--dsw-radius-sm)', background: 'transparent',
      color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: '20px',
      fontFamily: 'inherit', fontWeight: 400, whiteSpace: 'nowrap', maxWidth: 200,
    }
    const card = {
      border: '1px solid var(--dsw-alias-border-l2, #9d9d9d61)', borderRadius: 14,
      background: 'var(--dsw-alias-bg-module-platform, Canvas)', color: 'var(--dsw-alias-label-primary, CanvasText)',
      boxShadow: '0 8px 28px #0002', zIndex: 80, padding: 6, fontSize: 13,
    }
    const rowButton = {
      display: 'block', boxSizing: 'border-box', padding: '6px 9px', border: 0, borderRadius: 7,
      color: 'inherit', background: 'transparent', font: 'inherit', textAlign: 'left',
      width: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer',
    }
    const tint = (event, on) => { event.currentTarget.style.background = on ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent' }
    function Chevron() {
      return h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': true },
        h('path', { d: 'M3.3 4.5 6 7.2l2.7-2.7', fill: 'none', stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round' }))
    }
    function NativeLookPicker({ label, value, open, toggle, disabled, items, pick, children, marker }) {
      return h('div', { style: { position: 'relative', flex: '0 1 auto', minWidth: 0 } },
        h('button', { type: 'button', 'aria-label': label, title: value ?? label,
          'aria-haspopup': 'menu', 'aria-expanded': open, disabled, 'data-relay-picker': marker,
          style: { ...chip, color: disabled ? 'var(--dsw-alias-label-dimmed)' : chip.color, cursor: disabled ? 'default' : 'pointer' },
          onPointerEnter: e => { if (!disabled) tint(e, true) }, onPointerLeave: e => tint(e, false), onClick: toggle,
        }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, value ?? label), h(Chevron)),
        open && h('div', { role: 'menu', 'aria-label': label, style: { ...card, position: 'absolute', right: 0, bottom: 34,
          minWidth: 148, maxWidth: 260, maxHeight: 270, overflow: 'auto' } },
          children,
          ...items.map(item => h('button', { key: item.id, type: 'button', role: 'menuitemradio',
            'aria-checked': item.current ?? false, style: rowButton,
            onPointerEnter: e => tint(e, true), onPointerLeave: e => tint(e, false),
            onClick: () => pick(item.id),
          }, item.name))))
    }
    function AgentStrip({ id, relayInput, t }) {
      const s = useRoom(id)
      const strip = React.useRef(null)
      const [menu, setMenu] = useState(null)
      useEffect(() => bindSubmit(relayInput, id, t), [relayInput, id, t])
      // Use the original DSH model picker for DSH only. The pinned DSH build
      // marks its native model trigger with the --dsh-model-anchor variable.
      React.useLayoutEffect(() => {
        const container = strip.current?.closest('[class*="_standardControls"]')
        if (!container || s.target === 'dsh') return
        let original, native
        const sync = () => {
          const match = container.querySelector('button[style*="--dsh-model-anchor"]')?.parentElement
          if (match === native || !match) return
          if (native) native.style.display = original
          native = match
          original = native.style.display
          native.style.display = 'none'
        }
        sync()
        const watch = new MutationObserver(sync)
        watch.observe(container, { subtree: true, childList: true })
        return () => { watch.disconnect(); if (native) native.style.display = original }
      }, [s.target])
      useEffect(() => {
        if (!menu) return
        const close = e => { if (!strip.current?.contains(e.target)) setMenu(null) }
        const escape = e => { if (e.key === 'Escape') setMenu(null) }
        document.addEventListener('pointerdown', close)
        document.addEventListener('keydown', escape)
        return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape) }
      }, [menu])
      const agent = s.target
      const cur = agent ? s.models[agent] : null
      const selected = agent ? s.picked[agent] : null
      let info = cur?.pending ? t('loading') : cur?.error ? (errors[cur.error] ? t(errors[cur.error]) : t('emptyModels'))
        : cur?.items?.length === 0 ? t('emptyModels') : null
      return h('div', { ref: strip, 'data-relay-agent-strip': '', style: { display: 'inline-flex', gap: 12, alignItems: 'center', minWidth: 0 } },
        h(NativeLookPicker, { label: t('choose'), value: agent && names[agent], open: menu === 'agent', marker: 'agent',
          toggle: () => setMenu(menu === 'agent' ? null : 'agent'),
          items: Object.keys(names).map(id => ({ id, name: names[id], current: id === agent })),
          pick: target => { update(id, x => ({ ...x, target })); setMenu(null) },
        }),
        agent !== 'dsh' && h(NativeLookPicker, {
          label: t('model'), value: cur?.items?.find(x => x.id === selected)?.name, marker: 'model', disabled: !agent,
          open: menu === 'model', toggle: () => {
            if (menu === 'model') setMenu(null)
            else { setMenu('model'); fetchModels(id, agent) }
          },
          items: agent ? [{ id: '', name: t('defaultModel'), current: !selected }, ...(cur?.items || []).map(x => ({ ...x, current: x.id === selected }))] : [],
          pick: model => { update(id, x => ({ ...x, picked: { ...x.picked, [agent]: model || null } })); setMenu(null) },
        }, info && h('div', { style: { padding: '6px 9px', whiteSpace: 'normal' } }, info)))
    }

    function ringsFromStorage() {
      let saved = []
      try { saved = JSON.parse(localStorage.getItem(ringKey) ?? '[]') } catch { /* storage optional */ }
      if (!Array.isArray(saved)) saved = []
      const result = []
      const defaults = id => ({ id, show: true, color: ringPalette[ringProviders.indexOf(id) % ringPalette.length] })
      for (const row of saved) {
        if (!ringProviders.includes(row?.id) || result.some(r => r.id === row.id)) continue
        const item = defaults(row.id)
        result.push({ ...item, show: typeof row.show === 'boolean' ? row.show : item.show,
          color: /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : item.color })
      }
      for (const id of ringProviders) if (!result.some(row => row.id === id)) result.push(defaults(id))
      return result
    }
    function UsageRing({ t }) {
      const [open, setOpen] = useState(false)
      const [configure, setConfigure] = useState(false)
      const [focusAgent, setFocusAgent] = useState('codex')
      const [rings, setRings] = useState(ringsFromStorage)
      const [state, setState] = useState({ loading: true })
      const [bounds, setBounds] = useState(null)
      const root = React.useRef(null)
      const live = React.useRef(true)
      const update = () => {
        setState(s => ({ ...s, loading: true, error: null }))
        void api('usage', {}).then(value => { if (live.current) setState({ value, loading: false }) },
          e => { if (live.current) setState({ error: e.message, loading: false }) })
      }
      function edit(fn) {
        setRings(previous => {
          const next = fn(previous)
          try { localStorage.setItem(ringKey, JSON.stringify(next)) } catch { /* storage optional */ }
          return next
        })
      }
      function move(index, delta) {
        edit(items => {
          const next = [...items]
          const j = index + delta
          if (j < 0 || j >= next.length) return items
          ;[next[index], next[j]] = [next[j], next[index]]
          return next
        })
      }
      useEffect(() => { live.current = true; update(); return () => { live.current = false } }, [])
      useEffect(() => {
        if (!open) return
        const close = e => { if (!root.current?.contains(e.target)) setOpen(false) }
        const escape = e => { if (e.key === 'Escape') setOpen(false) }
        const resize = () => setBounds(root.current?.getBoundingClientRect())
        document.addEventListener('pointerdown', close)
        document.addEventListener('keydown', escape)
        window.addEventListener('resize', resize)
        return () => {
          document.removeEventListener('pointerdown', close)
          document.removeEventListener('keydown', escape)
          window.removeEventListener('resize', resize)
        }
      }, [open])
      const windows = state.value?.windows || []
      const remaining = windows.length ? Math.min(...windows.map(x => x.left)) : null
      const visible = rings.filter(item => item.show)
      const spacing = Math.min(3.6, 8 / Math.max(1, visible.length - 1))
      const labelFor = mins => mins >= 10000 ? t('weekly') : mins === 1440 ? t('daily')
        : mins && mins % 60 === 0 ? mins / 60 + ' ' + t('hours') : t('window')
      const row = { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '7px 0' }
      const small = { ...chip, padding: '0 5px', cursor: 'pointer', maxWidth: 'none' }
      return h('div', { ref: root, style: { margin: '0 3px', width: 34 }, 'data-relay-usage': '' },
        h('button', { type: 'button', 'aria-label': t('usage'), title: t('usage'),
          'aria-expanded': open, 'aria-haspopup': 'dialog', onClick: () => {
            setBounds(root.current?.getBoundingClientRect()); setOpen(!open)
            if (!open && state.error) update()
          },
          style: { width: 34, height: 34, border: 0, padding: 1, borderRadius: '50%',
            background: 'var(--dsw-alias-interactive-bg-hover, transparent)', color: 'var(--dsw-alias-label-secondary)',
            display: 'grid', placeItems: 'center', cursor: 'pointer' },
        }, h('svg', { width: 30, height: 30, viewBox: '0 0 30 30', 'aria-hidden': true },
          ...visible.flatMap((item, index) => {
            const r = 12 - index * spacing
            const width = Math.min(1.8, spacing * .56)
            const circumference = 2 * Math.PI * r
            const value = item.id === 'codex' ? remaining : null
            const base = { cx: 15, cy: 15, r, fill: 'none', stroke: item.color, strokeWidth: width }
            return [
              h('circle', { ...base, key: item.id + ':base', opacity: value == null ? .72 : .25,
                'data-relay-ring': item.id, 'data-ring-state': value == null ? 'unknown' : 'available',
                ...(value == null ? { strokeDasharray: '1.75 2.1' } : {}) }),
              value != null && h('circle', { ...base, key: item.id + ':value', strokeLinecap: 'round',
                transform: 'rotate(-90 15 15)', strokeDasharray: circumference * value / 100 + ' ' + circumference }),
            ]
          }),
          h('path', { d: 'M15 12.5 17.5 15 15 17.5 12.5 15Z', fill: 'currentColor', opacity: .68 }))),
        open && bounds && h('section', { role: 'dialog', 'aria-label': t('usage'),
          style: { ...card, position: 'fixed', left: Math.max(8, Math.min(bounds.right + 9, window.innerWidth - 276)),
            bottom: Math.max(8, window.innerHeight - bounds.bottom), width: 250, padding: '10px 12px',
            maxHeight: 'min(390px, 69vh)', overflow: 'auto' } },
          h('div', { style: { ...row, paddingTop: 0, alignItems: 'center', borderBottom: '1px solid var(--dsw-alias-border-l2)' } },
            h('strong', null, t('usage')),
            h('button', { type: 'button', onClick: () => setConfigure(!configure), 'aria-pressed': configure,
              style: small, title: t('ringSettings') }, t('ringSettings'))),
          configure
            ? h('div', null, ...rings.map((item, i) => h('div', { key: item.id, style: { ...row, gap: 4, alignItems: 'center' } },
              h('label', { style: { flex: 1 } }, h('input', { type: 'checkbox', checked: item.show, 'aria-label': t('showRing') + ' ' + names[item.id],
                onChange: e => { const show = e.currentTarget.checked; edit(xs => xs.map(x => x.id === item.id ? { ...x, show } : x)) } }), names[item.id]),
              h('input', { type: 'color', value: item.color, 'aria-label': t('ringColor') + ' ' + names[item.id],
                style: { width: 21, height: 22, padding: 0, border: 0, background: 'transparent' },
                onChange: e => { const color = e.currentTarget.value; edit(xs => xs.map(x => x.id === item.id ? { ...x, color } : x)) } }),
              h('button', { type: 'button', 'aria-label': t('outer') + ' ' + names[item.id], style: small, disabled: i === 0, onClick: () => move(i, -1) }, '↑'),
              h('button', { type: 'button', 'aria-label': t('inner') + ' ' + names[item.id], style: small, disabled: i === rings.length - 1, onClick: () => move(i, 1) }, '↓'))))
            : h(React.Fragment, null,
              h('div', { style: { display: 'flex', gap: 3, flexWrap: 'wrap', marginTop: 5 } },
                ...rings.map(item => h('button', { type: 'button', key: item.id, 'aria-pressed': focusAgent === item.id,
                  onClick: () => setFocusAgent(item.id), style: { ...small, fontWeight: focusAgent === item.id ? 650 : 400 },
                }, h('span', { 'aria-hidden': true, style: { color: item.color } }, '●'), names[item.id]))),
              !visible.length && h('p', null, t('noRings')),
              focusAgent !== 'codex' ? h('p', { role: 'status' }, t('noOfficialUsage')) : h(React.Fragment, null,
                h('div', { style: row }, h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
                  t('usageSource') + ': ' + (state.value?.plan ? state.value.plan[0].toUpperCase() + state.value.plan.slice(1) : 'Codex')),
                  h('button', { type: 'button', onClick: update, 'aria-label': t('refresh'), title: t('refresh'), style: small }, '↻')),
                state.loading && h('p', { role: 'status' }, t('loadingUsage')),
                state.error && h('p', { role: 'status' }, errors[state.error] ? t(errors[state.error]) : t('noUsage')),
                !state.loading && !state.error && !windows.length && h('p', null, t('noUsage')),
                ...windows.map((w, i) => h('div', { key: i, style: row },
                  h('span', null, labelFor(w.mins), w.resetsAt != null && h('small', { style: { display: 'block', opacity: .70 } },
                    new Date(w.resetsAt * 1000).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))),
                  h('span', null, w.left + '% ' + t('left')))),
                state.value?.credits != null && h('div', { style: row }, h('span', null, t('credits')),
                  h('span', null, state.value.credits === 'unlimited' ? '∞' : state.value.credits)),
                h('a', { href: 'https://chatgpt.com/settings/usage', target: '_blank', rel: 'noopener noreferrer',
                  style: { ...row, color: 'inherit', textDecoration: 'none', borderTop: '1px solid var(--dsw-alias-border-l2)', paddingBottom: 0 } }, t('manage'))))))
    }

    const textStyle = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '4px 0 0' }
    function ReplyList({ session, relayInput, t }) {
      const id = session.sessionId
      const s = useRoom(id)
      const ref = React.useRef(null)
      useEffect(() => {
        const element = ref.current
        if (element) element.scrollTop = element.scrollHeight
      }, [s.rows])
      if (!s.rows.length) return null
      return h('section', {
        role: 'log', 'aria-live': 'polite', 'aria-label': t('reply'), 'data-relay-replies': '', ref,
        style: { maxHeight: 'min(33vh, 280px)', overflow: 'auto', padding: '4px 8px', fontSize: 13 },
      }, ...s.rows.map(item => h('article', { key: item.key, style: { borderBottom: '1px solid var(--dsw-alias-border-l2)', padding: '7px 0' } },
        h('strong', null, names[item.agent]), item.pending && h('small', null, ' · ' + t('working')),
        item.handedOff > 0 && h('small', null, ' · ' + t('handoff')),
        h('div', { style: { ...textStyle, color: 'var(--dsw-alias-label-secondary)' } }, item.text),
        item.reply && h('div', { style: textStyle }, item.reply),
        item.error && h('div', { role: 'alert', style: textStyle },
          t('failure'), ' ', errors[item.error] ? t(errors[item.error]) : item.error,
          ' ', h('button', { type: 'button', onClick: () => {
            const draft = relayInput.state.getSnapshot()
            if (!draft.draft.trim() && !draft.attachmentIds.length && draft.phase === 'plain') relayInput.setDraft(item.text)
            relayInput.focus()
          } }, t('retry'))))))
    }
    function BrandMark({ size = 24 }) {
      return h('img', { 'data-realdo-mark': '', src: '/realdo/icon.svg', width: size, height: size,
        alt: '', style: { display: 'block', flex: 'none' }, draggable: false })
    }
    function BrandName() {
      return h('span', { 'data-realdo-wordmark': '', style: {
        fontFamily: 'system-ui,sans-serif', fontSize: 20, fontWeight: 760, letterSpacing: '-.045em',
      } }, 'RealDo')
    }
    function mountBrandText() {
      const updateTitle = () => {
        const next = document.title.replace(/(^| — )(DeepSeek Harness|DSH Local Build)$/i, '$1RealDo')
        if (next !== document.title) document.title = next
      }
      const titleWatch = new MutationObserver(updateTitle)
      if (document.head) titleWatch.observe(document.head, { childList: true, subtree: true, characterData: true })
      updateTitle()
      // Keep the upstream preview acknowledgement, but give this build its own text.
      const messages = {
        en: ['RealDo is a preview build for working with more than one coding agent.', 'Choose an agent and its model before you send a message. External agents use the test workspace set at launch.'],
        zh: ['RealDo 是一款多智能体工作台，目前为预览版。', '发送消息前先选择智能体和模型。外部智能体使用启动时指定的测试目录。'],
      }
      const updatePreview = () => {
        for (const dialog of document.querySelectorAll('[role="dialog"]')) {
          const paragraphs = Array.from(dialog.querySelectorAll('p'))
          if (!paragraphs[0]?.textContent?.includes('DeepSeek Harness') || paragraphs.length < 2) continue
          const heading = dialog.querySelector('h1,h2,h3,[role="heading"]')
          if (!heading || !/preview notice|预览|vista previa|aperçu|vorschau|プレビュー|предвар|prévia/i.test(heading.textContent)) continue
          const text = /^zh/i.test(document.documentElement.lang) ? messages.zh : messages.en
          heading.textContent = /^zh/i.test(document.documentElement.lang) ? 'RealDo 预览版' : 'RealDo Preview'
          if (dialog.hasAttribute('aria-label')) dialog.setAttribute('aria-label', heading.textContent)
          paragraphs[0].textContent = text[0]
          paragraphs[1].textContent = text[1]
        }
      }
      const previewWatch = new MutationObserver(updatePreview)
      if (document.body) previewWatch.observe(document.body, { childList: true, subtree: true })
      updatePreview()
      return () => { titleWatch.disconnect(); previewWatch.disconnect() }
    }
    return {
      inject: ['slots', 'locale', 'sessions', 'conversation'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('relayDualAgent', labels))
        ctx.effect(mountBrandText)
        for (const name of ['sidebar.brand.mark', 'conversation.hero.brand.mark']) {
          ctx.slots.inject(name, () => ctx.slots.register({ name }, BrandMark))
        }
        ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name' }, BrandName))
        function inputFor(id) {
          const scope = ctx.sessions.scope(id)
          if (!scope) throw new Error('Relay session unavailable')
          return { id, relayInput: ctx.conversation.input.for(scope) }
        }
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right', id: 'relay-agents', locale: 'relayDualAgent', inject: inputFor,
        }, AgentStrip))
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'relay-codex-usage', locale: 'relayDualAgent',
        }, UsageRing))
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'relay-replies', order: 12, locale: 'relayDualAgent', inject: inputFor,
        }, ReplyList))
      },
    }
  },
})
