import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const secret = /(?:^|_)(?:API_KEY|TOKEN|PASSWORD|SECRET|CREDENTIALS)(?:_|$)/i
function loginEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !secret.test(k) && !/^RELAY_|^DSH_|^NODE_OPTIONS$|^ELECTRON_RUN_AS_NODE$|^GOOGLE_CLOUD_PROJECT$|^GOOGLE_GENAI_USE_VERTEXAI$|^GOOGLE_APPLICATION_CREDENTIALS$|^(OPENAI|GEMINI|GOOGLE_GENAI)_BASE_URL$/i.test(k),
  ))
}

function pipeRpc(executable, args, cwd, flavor) {
  const child = spawn(executable, args, { cwd, env: loginEnvironment(), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const pending = new Map()
  let ordered = 0, closed = false, closeError, notification = () => {}, died = () => {}
  const wrap = data => flavor === 'acp' ? { jsonrpc: '2.0', ...data } : data
  const write = data => {
    if (!closed) child.stdin.write(JSON.stringify(wrap(data)) + '\n')
  }
  const die = reason => {
    if (closed) return
    closed = true
    closeError = new Error(reason)
    for (const [id, p] of pending) { pending.delete(id); clearTimeout(p.timer); p.reject(new Error(reason)) }
    died(new Error(reason))
    lines.close()
    child.stdin.destroy()
    child.kill()
  }
  child.once('error', err => die(err.code === 'ENOENT' ? 'cli-not-installed' : 'cli-start-failed'))
  child.once('exit', () => die('cli-exited'))
  child.stdin.on('error', () => die('cli-pipe-closed'))
  lines.on('line', line => {
    if (line.length > 4_000_000) { die('cli-response-too-large'); return }
    let msg
    try { msg = JSON.parse(line) } catch { return }
    if (!msg || typeof msg !== 'object') return
    if (typeof msg.method === 'string') {
      if (msg.id !== undefined) {
        if (flavor === 'acp' && msg.method === 'session/request_permission') {
          write({ id: msg.id, result: { outcome: { outcome: 'cancelled' } } })
        } else {
          write({ id: msg.id, error: { code: -32601, message: 'Not allowed by Relay inspection mode' } })
        }
      } else notification(msg.method, msg.params)
      return
    }
    const p = pending.get(msg.id)
    if (!p) return
    pending.delete(msg.id); clearTimeout(p.timer)
    if (msg.error) {
      const maybeLogin = /auth|sign.in|login|account/i.test(String(msg.error.message ?? ''))
      p.reject(new Error(maybeLogin ? 'subscription-login-required' : 'cli-request-rejected'))
    } else p.resolve(msg.result)
  })
  return {
    call(method, params, ms = 30000) {
      if (closed) return Promise.reject(new Error('cli-exited'))
      return new Promise((resolve, reject) => {
        const id = ++ordered
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('cli-timeout')); die('cli-timeout') }, ms)
        pending.set(id, { resolve, reject, timer })
        write({ id, method, params })
      })
    },
    notify(method, params) { write({ method, params }) },
    onNotification: fn => { notification = fn },
    onExit: fn => { died = fn; if (closeError) queueMicrotask(() => fn(closeError)) },
    dispose: () => die('cli-stopped'),
  }
}

export async function openRuntime(agent, { cwd, codex = 'codex', antigravity = 'agy' }) {
  const wire = pipeRpc(agent === 'codex' ? codex : antigravity,
    agent === 'codex' ? ['app-server'] : ['acp', '--sandbox'], cwd, agent === 'codex' ? 'codex' : 'acp')
  try {
    if (agent === 'codex') return await openCodex(wire, cwd)
    return await openAgy(wire, cwd)
  } catch (e) { wire.dispose(); throw e }
}

async function signInCodex(wire) {
  await wire.call('initialize', { clientInfo: { name: 'relay_dsh', title: 'RealDo', version: '0.4.0' } })
  wire.notify('initialized')
  const account = await wire.call('account/read', { refreshToken: false })
  if (account?.account?.type !== 'chatgpt') throw new Error('subscription-login-required')
  return account.account
}

function safeModels(entries) {
  if (!Array.isArray(entries)) return []
  return entries.filter(x => typeof x?.id === 'string' && x.id.length <= 180 && !x.hidden)
    .slice(0, 96).map(x => ({ id: x.id, name: String(x.name || x.id).slice(0, 120) }))
}

async function openCodex(wire, cwd) {
  await signInCodex(wire)
  const started = await wire.call('thread/start', { cwd, approvalPolicy: 'never', sandbox: 'read-only', modelProvider: 'openai' })
  const threadId = started?.thread?.id
  if (typeof threadId !== 'string') throw new Error('cli-invalid-session')
  return {
    dispose: wire.dispose,
    async models() {
      const list = await wire.call('model/list', { limit: 100, includeHidden: false })
      return safeModels(list?.data?.map(m => ({ id: m.model ?? m.id, name: m.displayName, hidden: m.hidden })))
    },
    async prompt(text, model) {
      const chosen = model ?? started?.model
      const events = []
      let eventSink = event => events.push(event)
      wire.onNotification((method, params) => eventSink({ method, params }))
      const turn = await wire.call('turn/start', { threadId, ...(chosen ? { model: chosen } : {}), input: [{ type: 'text', text, text_elements: [] }] })
      const turnId = turn?.turn?.id
      if (typeof turnId !== 'string') throw new Error('cli-invalid-turn')
      return await new Promise((resolve, reject) => {
        let output = '', final = ''
        const timer = setTimeout(() => finish(new Error('cli-timeout')), 180000)
        function finish(error) {
          clearTimeout(timer); wire.onExit(() => {}); wire.onNotification(() => {})
          if (error) reject(error)
          else resolve(final || output)
        }
        wire.onExit(finish)
        eventSink = ({ method, params: p }) => {
          if (p?.threadId !== threadId || (p?.turnId ?? p?.turn?.id) !== turnId) return
          if (method === 'item/agentMessage/delta') output = (output + p.delta).slice(0, 16000)
          if (method === 'item/completed' && p.item?.type === 'agentMessage' && p.item?.phase !== 'commentary' && typeof p.item?.text === 'string') final = p.item.text.slice(0, 16000)
          if (method === 'turn/completed') {
            finish(p.turn?.status === 'completed' ? undefined : new Error('cli-turn-failed'))
          }
        }
        for (const event of events.splice(0)) eventSink(event)
      })
    },
  }
}

async function openAgy(wire, cwd) {
  const init = await wire.call('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'relay-dsh', version: '0.4.0' } })
  if (init?.protocolVersion !== 1) throw new Error('cli-incompatible')
  const session = await wire.call('session/new', { cwd, mcpServers: [] })
  const sessionId = session?.sessionId
  if (typeof sessionId !== 'string') throw new Error('cli-invalid-session')
  const listOptions = option => (option?.options ?? []).flatMap(entry => Array.isArray(entry.options) ? entry.options : [entry])
  const mode = session.configOptions?.find(x => x.category === 'mode' || x.id === 'mode')
  let configOptions = session.configOptions
  const plan = listOptions(mode).find(option => option.value === 'plan')
  if (plan) {
    const response = await wire.call('session/set_config_option', { sessionId, configId: mode.id, value: plan.value })
    configOptions = response?.configOptions ?? configOptions
    const confirmed = configOptions?.find(x => x.id === mode.id)
    if (confirmed?.currentValue !== 'plan') throw new Error('agy-plan-unavailable')
  } else if (session.modes?.availableModes?.some(m => m.id === 'plan')) {
    await wire.call('session/set_mode', { sessionId, modeId: 'plan' })
  } else { throw new Error('agy-plan-unavailable') }
  let config = configOptions?.find(x => x.category === 'model' || x.id === 'model')
  const legacy = session.models
  const original = config?.currentValue ?? legacy?.currentModelId
  let applied = original
  const entries = config
    ? listOptions(config).map(option => ({ id: option.value, name: option.name }))
    : legacy?.availableModels?.map(model => ({ id: model.modelId, name: model.name }))
  const models = safeModels(entries)
  return {
    dispose: wire.dispose,
    async models() { return models },
    async prompt(text, model) {
      const next = model ?? original
      if (next && next !== applied) {
        if (config) {
          const reply = await wire.call('session/set_config_option', { sessionId, configId: config.id, value: next })
          config = reply?.configOptions?.find(x => x.id === config.id) ?? config
        } else if (legacy) {
          await wire.call('session/set_model', { sessionId, modelId: next })
        } else { throw new Error('model-unavailable') }
        applied = next
      }
      let output = ''
      wire.onNotification((method, p) => {
        if (method === 'session/update' && p?.sessionId === sessionId && p.update?.sessionUpdate === 'agent_message_chunk'
          && p.update.content?.type === 'text' && typeof p.update.content.text === 'string') {
          output = (output + p.update.content.text).slice(0, 16000)
        }
      })
      try {
        const report = await wire.call('session/prompt', {
          sessionId, prompt: [{ type: 'text', text }],
        }, 180000)
        if (report?.stopReason !== 'end_turn') throw new Error('cli-turn-failed')
        return output
      } finally { wire.onNotification(() => {}) }
    },
  }
}

/** Read subscription metadata using the official CLI; never return account identity. */
export async function readCodexUsage({ cwd, codex = 'codex' }) {
  const wire = pipeRpc(codex, ['app-server'], cwd, 'codex')
  try {
    const account = await signInCodex(wire)
    const response = await wire.call('account/rateLimits/read', { includeResetCredits: false })
    const limits = response?.rateLimitsByLimitId?.codex || response?.rateLimits
    const windows = [limits?.primary, limits?.secondary].filter(w => Number.isFinite(w?.usedPercent))
      .map(w => ({
        left: Math.round(Math.max(0, Math.min(100, 100 - w.usedPercent))),
        mins: Number.isFinite(w.windowDurationMins) ? w.windowDurationMins : null,
        resetsAt: Number.isFinite(w.resetsAt) ? w.resetsAt : null,
      }))
    const c = limits?.credits
    const credits = c ? (c.unlimited ? 'unlimited' : typeof c.balance === 'string' && /^\d{1,12}(?:\.\d{1,3})?$/.test(c.balance)
      ? c.balance : c.hasCredits === false ? '0' : null) : null
    const plan = String(limits?.planType ?? account.planType ?? '').replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 32) || null
    return { windows, credits, plan }
  } finally { wire.dispose() }
}
