import { strict as assert } from 'node:assert'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { parsePrompt, Relay } from '../routing.js'
import { openRuntime, readCodexUsage } from '../transport.js'
import { makeHandler } from '../index.js'
const exe = fileURLToPath(new URL('./mock-cli.cjs', import.meta.url))

test('point-select is the default; known mentions override, file-style mentions remain intact', () => {
  assert.deepEqual(parsePrompt('@反重力：复核', 'codex'), { agent: 'antigravity', text: '复核' })
  assert.deepEqual(parsePrompt('@AGY 检查', 'codex'), { agent: 'antigravity', text: '检查' })
  assert.deepEqual(parsePrompt('@Codex 检查', 'antigravity'), { agent: 'codex', text: '检查' })
  assert.deepEqual(parsePrompt('@src/file 查看', 'codex'), { agent: 'codex', text: '@src/file 查看' })
  assert.throws(() => parsePrompt('@Codex', 'codex'), /empty-prompt/)
})

test('two real mock subprocesses keep their own sessions; only incremental other-agent output is handed off', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'relay-unit-'))
  const calls = []
  const relay = new Relay(agent => { calls.push(agent); return openRuntime(agent, { cwd, codex: exe, antigravity: exe }) })
  t.after(() => { relay.dispose(); rmSync(cwd, { recursive: true }) })
  assert.equal((await relay.send('one', 'first', 'codex')).reply, 'codex:1:first')
  const second = await relay.send('one', '@反重力：复核', 'codex')
  assert.equal(second.agent, 'antigravity')
  assert.equal(second.handedOff, 1)
  assert.match(second.reply, /^agy:1:.*\n.*codex:1:first/s)
  assert.match(second.reply, /Current user request:\n复核$/)
  const third = await relay.send('one', 'again', 'antigravity')
  assert.equal(third.reply, 'agy:2:again')
  const fourth = await relay.send('one', '@Codex next', 'antigravity')
  assert.match(fourth.reply, /^codex:2:/)
  assert.equal(fourth.handedOff, 2)
  assert.deepEqual(calls, ['codex', 'antigravity'])
  assert.equal((await relay.send('other room', 'independent', 'codex')).reply, 'codex:1:independent')
})

test('one running turn per target; the other target continues independently', async () => {
  const waiters = new Map()
  const relay = new Relay(agent => ({ prompt: text => new Promise(resolve => waiters.set(agent, () => resolve(text))), dispose() {} }))
  const a = relay.send('room', 'a', 'codex')
  const b = relay.send('room', 'b', 'antigravity')
  await assert.rejects(relay.send('room', 'c', 'codex'), /agent-busy/)
  await new Promise(resolve => setImmediate(resolve))
  waiters.get('antigravity')()
  assert.equal((await b).reply, 'b')
  waiters.get('codex')()
  assert.equal((await a).reply, 'a')
  relay.dispose()
})

test('host rejects missing Peer, cross-origin, nonloopback, and accepts only configured workspace', async () => {
  const host = '127.0.0.1:3187'
  let invoked = 0
  const relay = { send: async (...args) => { invoked++; return { args } } }
  const req = ({ peer = { id: 'local-a' }, address = '127.0.0.1', origin = 'http://' + host, cwd = '/approved' } = {}) => {
    const request = Readable.from([Buffer.from(JSON.stringify({ session: 'test-42', text: 'hello', agent: 'codex' }))])
    Object.assign(request, { method: 'POST', socket: { remoteAddress: address }, headers: {
      host, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
    } })
    const response = { writeHead(code) { this.code = code }, end(body) { this.value = JSON.parse(body) } }
    return makeHandler({ cwd, relay, host })(request, response, peer).then(() => response)
  }
  assert.equal((await req({ peer: null })).code, 403)
  assert.equal((await req({ origin: 'http://other.invalid' })).code, 403)
  assert.equal((await req({ address: '192.0.2.1' })).code, 403)
  assert.equal((await req({ cwd: null })).code, 503)
  assert.equal((await req()).value.args[0], '["local-a","test-42"]')
  assert.equal(invoked, 1)
})

test('models come from the chosen CLI, are carried into the turn, and never silently cross providers', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'relay-model-'))
  const relay = new Relay(agent => openRuntime(agent, { cwd, codex: exe, antigravity: exe }))
  t.after(() => { relay.dispose(); rmSync(cwd, { recursive: true }) })
  assert.deepEqual((await relay.models('a', 'codex')).map(m => m.id), ['mock-codex'])
  assert.deepEqual((await relay.models('a', 'antigravity')).map(m => m.id), ['mock-gemini','mock-gemini-fast'])
  await assert.rejects(relay.send('a', '@Codex test', 'codex', 'mock-gemini-fast'), /model-unavailable/)
  assert.match((await relay.send('a', 'one', 'codex', 'mock-codex')).reply, /^codex:1:\[mock-codex\]/)
  assert.match((await relay.send('a', 'two', 'antigravity', 'mock-gemini-fast')).reply, /^agy:1:\[mock-gemini-fast\]/)
  assert.match((await relay.send('a', 'three', 'antigravity', null)).reply, /^agy:2:three$/)
})

test('official usage RPC output is reduced to plan, percentages and balance', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'relay-usage-'))
  t.after(() => rmSync(cwd, { recursive: true }))
  assert.deepEqual(await readCodexUsage({ cwd, codex: exe }), {
    plan:'pro', credits:'0', windows:[{left:89, mins:300, resetsAt:null},{left:71, mins:10080, resetsAt:null}],
  })
})
