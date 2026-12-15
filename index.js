/**
 * Host half of the title bar quota plugin.
 *
 * Exposes two small same-origin JSON routes to the Web client. Credentials and
 * upstream requests stay in this process; the browser receives only normalized
 * balances, percentages, reset times, and safe error codes.
 */

import { randomBytes } from 'node:crypto'
import { collectSnapshot } from './providers.js'

const API_BASE = '/api-dsh-titlebar-quota'
const TOKEN_HEADER = 'x-dsh-titlebar-quota-token'
const MAX_BODY_CHARS = 4096
const CACHE_TTL_MS = 20_000

export const name = 'titlebar-quota'
export const inject = ['webServer']

function isSameOrigin(req) {
  const origin = req.headers?.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function acceptsJson(req) {
  return String(req.headers?.['content-type'] ?? '').toLowerCase().includes('application/json')
}

function requestProblem(req, token, needToken = true) {
  if (req.method !== 'POST') return { status: 405, code: 'method_not_allowed' }
  if (!acceptsJson(req)) return { status: 415, code: 'json_required' }
  if (!isSameOrigin(req)) return { status: 403, code: 'cross_origin_refused' }
  if (needToken && String(req.headers?.[TOKEN_HEADER] ?? '') !== token) {
    return { status: 403, code: 'token_refused' }
  }
  return undefined
}

function sendJson(res, status, value) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    let body = ''
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_CHARS) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      body += chunk.toString('utf8')
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

async function readJsonBody(req) {
  const body = await readBody(req)
  if (body.trim() === '') return {}
  try {
    return JSON.parse(body)
  } catch {
    throw new Error('invalid JSON')
  }
}

function getCredentials(ctx) {
  try {
    return ctx.get('credentials')
  } catch {
    return undefined
  }
}

export function apply(ctx) {
  const token = randomBytes(24).toString('hex')
  let cache
  let cacheAt = 0
  let inflight

  const snapshot = (force) => {
    if (!force && cache !== undefined && Date.now() - cacheAt < CACHE_TTL_MS) {
      return Promise.resolve(cache)
    }
    if (inflight !== undefined) return inflight
    const run = collectSnapshot({ credentials: getCredentials(ctx) }).then((data) => {
      cache = data
      cacheAt = Date.now()
      return data
    }).finally(() => {
      inflight = undefined
    })
    inflight = run
    return run
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${API_BASE}/token`,
    handler: (req, res) => {
      const problem = requestProblem(req, token, false)
      if (problem !== undefined) {
        return sendJson(res, problem.status, { error: { code: problem.code, message: problem.code } })
      }
      return sendJson(res, 200, { token })
    },
  }), 'titlebar-quota: token route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${API_BASE}/snapshot`,
    handler: async (req, res) => {
      const problem = requestProblem(req, token)
      if (problem !== undefined) {
        return sendJson(res, problem.status, { error: { code: problem.code, message: problem.code } })
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch {
        return sendJson(res, 400, { error: { code: 'invalid_body', message: 'invalid_body' } })
      }
      try {
        const data = await snapshot(body?.force === true)
        return sendJson(res, 200, data)
      } catch {
        return sendJson(res, 500, { error: { code: 'snapshot_failed', message: 'snapshot_failed' } })
      }
    },
  }), 'titlebar-quota: snapshot route')
}
