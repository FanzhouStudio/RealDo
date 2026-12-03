import { realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { Relay } from './routing.js'
import { realDoIcon, realDoManifest, rebrandIndex } from './branding.js'
import { openRuntime, readCodexUsage } from './transport.js'

export const inject = ['webServer']
const notes = new Set([
  'invalid-prompt', 'empty-prompt', 'agent-busy', 'session-limit', 'empty-reply', 'cli-not-installed',
  'cli-start-failed', 'cli-exited', 'cli-pipe-closed', 'cli-timeout', 'cli-request-rejected',
  'subscription-login-required', 'cli-invalid-session', 'cli-invalid-turn', 'cli-incompatible',
  'model-unavailable', 'agy-plan-unavailable', 'cli-turn-failed', 'cli-response-too-large',
])
const loopback = addr => addr === '::1' || addr === '::ffff:127.0.0.1' || addr === '127.0.0.1'
function output(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(JSON.stringify(data))
}
async function requestBody(req) {
  const chunks = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > 54_000) throw new Error('body-too-large')
    chunks.push(part)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function makeHandler({ cwd, relay, host, action = 'turn', usage }) {
  return async (req, res, peer) => {
    const origin = req.headers.origin
    if (!peer || typeof peer.id !== 'string' || !loopback(req.socket.remoteAddress) ||
        req.headers.host !== host || origin !== 'http://' + host || req.headers['sec-fetch-site'] !== 'same-origin') {
      return output(res, 403, { error: 'local-access-only' })
    }
    if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return output(res, 405, { error: 'post-json-only' })
    }
    if (!cwd) return output(res, 503, { error: 'workspace-not-configured' })
    if (action === 'usage') {
      try {
        return output(res, 200, await usage())
      } catch (err) {
        return output(res, 422, { error: notes.has(err?.message) ? err.message : 'relay-failed' })
      }
    }
    let body
    try { body = await requestBody(req) } catch { return output(res, 400, { error: 'invalid-json' }) }
    if (!body || typeof body.session !== 'string' || !/^[\w:-]{1,160}$/.test(body.session)) {
      return output(res, 400, { error: 'invalid-session' })
    }
    try {
      const scope = JSON.stringify([peer.id, body.session])
      const result = action === 'models'
        ? { models: await relay.models(scope, body.agent) }
        : await relay.send(scope, body.text, body.agent, body.model)
      if (!res.destroyed) output(res, 200, result)
    } catch (err) {
      const reason = notes.has(err?.message) ? err.message : 'relay-failed'
      if (!res.destroyed) output(res, reason === 'agent-busy' ? 409 : 422, { error: reason })
    }
  }
}

export function apply(ctx) {
  const supplied = process.env.RELAY_WORKSPACE
  let cwd
  if (supplied && isAbsolute(supplied)) {
    try {
      const path = realpathSync(supplied)
      if (statSync(path).isDirectory()) cwd = path
    } catch { /* No workspace selected. Do not launch either Agent. */ }
  }
  const port = Number(process.env.RELAY_PORT || 3187)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('RELAY_PORT must be a loopback port from 1024 to 65535')
  const executables = {
    cwd, codex: process.env.RELAY_CODEX_BIN || 'codex', antigravity: process.env.RELAY_AGY_BIN || 'agy',
  }
  const relay = new Relay(agent => openRuntime(agent, executables))
  let cached, pending
  function usage() {
    if (cached && Date.now() - cached.at < 30_000) return cached.value
    if (!pending) {
      pending = readCodexUsage(executables).then(value => { cached = { at: Date.now(), value }; return value })
        .finally(() => { pending = undefined })
    }
    return pending
  }
  ctx.effect(() => {
    const disposers = ['turn', 'models', 'usage'].map(action => ctx.webServer.register({
      kind: 'exact', path: '/api/relay-dual-agent/' + action, auth: 'required',
      handler: makeHandler({ cwd, relay, host: '127.0.0.1:' + port, action, usage }),
    }))
    disposers.push(ctx.webServer.tapIndex(rebrandIndex))
    for (const [path, type, value] of [
      ['/realdo/icon.svg', 'image/svg+xml; charset=utf-8', realDoIcon],
      ['/realdo/manifest.webmanifest', 'application/manifest+json; charset=utf-8', realDoManifest],
    ]) {
      disposers.push(ctx.webServer.register({
        kind: 'exact', path, auth: 'anonymous',
        resource: () => new Response(value, { headers: { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' } }),
      }))
    }
    return () => { for (const dispose of disposers) dispose(); relay.dispose() }
  })
}
