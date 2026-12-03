#!/usr/bin/env node
const { createInterface } = require('node:readline')
const flavor = process.argv[2]
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n')
let initialize = false, rounds = 0, plan = false, agyModel = 'mock-gemini'
const agyConfig = () => [{ id: 'model', category: 'model', type: 'select', currentValue: agyModel, options: [{ value: 'mock-gemini', name: 'Gemini Test' }, { value: 'mock-gemini-fast', name: 'Gemini Test Fast' }] }]
createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', line => {
  const x = JSON.parse(line)
  if (x.id === undefined) return
  if (!x.method) return
  const response = result => send({ id: x.id, result })
  const notify = (method, params) => send({ method, params })
  const fail = () => send({ id: x.id, error: { message: 'Mock contract validation failed' } })
  if (x.method === 'initialize') { initialize = true; return response({ protocolVersion: 1 }) }
  if (!initialize) return fail()
  const p = x.params
  if (flavor === 'app-server') {
    if (x.method === 'account/read') return response({ account: { type: 'chatgpt', planType: 'pro' } })
    if (x.method === 'account/rateLimits/read') return response({ rateLimits: { planType: 'pro', primary: { usedPercent: 11, windowDurationMins: 300 }, secondary: { usedPercent: 29, windowDurationMins: 10080 }, credits: { hasCredits: false, balance: '0' } } })
    if (x.method === 'model/list') return response({ data: [{ id: 'mock-codex', model: 'mock-codex', displayName: 'Codex Test' }, { id: 'mock-hide', model: 'mock-hide', hidden: true }] })
    if (x.method === 'thread/start') {
      if (p.cwd !== process.cwd() || p.sandbox !== 'read-only' || p.approvalPolicy !== 'never') return fail()
      return response({ thread: { id: 'one-codex-thread' } })
    }
    if (x.method === 'turn/start') {
      if (p.threadId !== 'one-codex-thread') return fail()
      const id = String(++rounds)
      const message = 'codex:' + id + ':' + (p.model ? '[' + p.model + '] ' : '') + p.input[0].text
      notify('item/agentMessage/delta', { threadId: p.threadId, turnId: id, delta: message })
      response({ turn: { id } })
      return notify('turn/completed', { threadId: p.threadId, turn: { id, status: 'completed' } })
    }
  } else if (flavor === 'acp') {
    if (process.argv[3] !== '--sandbox') return fail()
    if (x.method === 'session/new') {
      if (p.cwd !== process.cwd() || p.mcpServers.length !== 0) return fail()
      return response({ sessionId: 'one-ACP-session', configOptions: agyConfig(), modes: { availableModes: [{ id: 'plan' }] } })
    }
    if (x.method === 'session/set_config_option') { if (p.configId !== 'model') return fail(); agyModel = p.value; return response({ configOptions: agyConfig() }) }
    if (x.method === 'session/set_mode') { plan = p.modeId === 'plan'; return response({}) }
    if (x.method === 'session/prompt') {
      if (!plan || p.sessionId !== 'one-ACP-session') return fail()
      notify('session/update', { sessionId: p.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: {
        type: 'text', text: 'agy:' + (++rounds) + ':' + (agyModel !== 'mock-gemini' ? '[' + agyModel + '] ' : '') + p.prompt[0].text,
      } } })
      return response({ stopReason: 'end_turn' })
    }
  }
  fail()
})
