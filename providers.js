/**
 * Quota and balance data for the title bar.
 *
 * This module contains every secret-bearing operation. The Host calls it on the
 * server side of the WebSocket/HTTP boundary; the browser only receives the
 * normalized providers below. All requests are read-only and never write
 * credentials back.
 */

import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const FETCH_TIMEOUT_MS = 12_000
const MAX_RESPONSE_CHARS = 262_144
const MAX_ENGINE_FILE_CHARS = 2_000_000
const MAX_AUTH_FILE_CHARS = 524_288
const USER_AGENT = 'dsh-titlebar-quota/1.0'

const DEEPSEEK_ACCOUNT_URL = 'https://platform.deepseek.com/api/v0/users/get_user_summary'
const DEEPSEEK_API_BALANCE_URL = 'https://api.deepseek.com/user/balance'
const APIKEY_FAN_USAGE_URL = 'https://api.apikey.fan/v1/usage'
const KIMI_DEFAULT_BASE_URL = 'https://api.kimi.com/coding'
const KIMI_ALLOWED_HOSTS = new Set(['api.kimi.com', 'api.kimi.ai'])

export const PROVIDERS = Object.freeze([
  { id: 'deepseek', name: 'DeepSeek', kind: 'balance' },
  { id: 'apikeyfan', name: 'Apikey.fan', kind: 'balance' },
  { id: 'kimi', name: 'Kimi', kind: 'quota' },
])

/** A normalized, safe-to-display failure. */
export class ProviderError extends Error {
  constructor(code, status) {
    super(code)
    this.name = 'ProviderError'
    this.code = code
    if (Number.isFinite(status)) this.status = status
  }
}

const providerMeta = new Map(PROVIDERS.map(provider => [provider.id, provider]))

function numberValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return undefined
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function textValue(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function currencyCode(value, fallback = 'USD') {
  const text = textValue(value).toUpperCase()
  return text === '' ? fallback : text
}

function toIso(value) {
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value)
    return Number.isNaN(ms) ? undefined : new Date(ms).toISOString()
  }
  const n = numberValue(value)
  if (n === undefined) return undefined
  const ms = n < 1e12 ? n * 1000 : n
  const date = new Date(ms)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function successful(providerId, fields) {
  const meta = providerMeta.get(providerId)
  if (!meta) throw new ProviderError('invalid_response')
  return {
    ...meta,
    status: 'ok',
    ...fields,
  }
}

function failed(providerId, error, source) {
  const meta = providerMeta.get(providerId) ?? { id: providerId, name: providerId, kind: 'balance' }
  const raw = error instanceof ProviderError ? error : undefined
  let code = raw?.code ?? 'unavailable'
  if (code === 'http') code = 'unavailable'
  if (![
    'not_configured',
    'auth_required',
    'no_access',
    'rate_limited',
    'invalid_response',
    'timeout',
    'network',
    'unavailable',
  ].includes(code)) code = 'unavailable'
  const normalized = { code }
  if (raw?.status !== undefined) normalized.status = raw.status
  return {
    ...meta,
    status: 'error',
    ...(source === undefined ? {} : { source }),
    error: normalized,
  }
}

function safeError(error) {
  return error instanceof ProviderError ? error : new ProviderError('unavailable')
}

async function mapSettled(provider, run) {
  try {
    return await run()
  } catch (error) {
    return failed(provider, safeError(error), undefined)
  }
}

/**
 * Read a JSON API response with bounded output and no redirect following, so a
 * bearer token is never forwarded to a different origin by a redirect.
 */
async function readJson(fetchImpl, url, headers) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  timer.unref?.()
  try {
    let response
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          'user-agent': USER_AGENT,
          ...headers,
        },
        signal: controller.signal,
      })
    } catch (error) {
      throw new ProviderError(controller.signal.aborted ? 'timeout' : 'network')
    }
    let body
    try {
      body = await response.text()
    } catch {
      throw new ProviderError(controller.signal.aborted ? 'timeout' : 'network')
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ProviderError('auth_required', response.status)
      }
      if (response.status === 429) throw new ProviderError('rate_limited', response.status)
      throw new ProviderError('http', response.status)
    }
    if (body.length > MAX_RESPONSE_CHARS) throw new ProviderError('invalid_response')
    try {
      return JSON.parse(body)
    } catch {
      throw new ProviderError('invalid_response')
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Sum normal and bonus wallets by currency. */
export function parseDeepSeekAccount(body) {
  const envelope = plainObject(body)
  if (!envelope) throw new ProviderError('invalid_response')
  if (envelope.code === 401 || envelope.code === 403) throw new ProviderError('auth_required')
  if (envelope.code !== 0) throw new ProviderError('invalid_response')
  const data = plainObject(envelope.data)
  if (!data || data.biz_code !== 0) throw new ProviderError('invalid_response')
  const biz = plainObject(data.biz_data)
  if (!biz) throw new ProviderError('invalid_response')

  const wallets = new Map()
  const add = (list) => {
    if (!Array.isArray(list)) return
    for (const entry of list) {
      const row = plainObject(entry)
      if (!row) continue
      const currency = currencyCode(row.currency, 'CNY')
      const balance = numberValue(row.balance)
      if (balance === undefined) continue
      wallets.set(currency, (wallets.get(currency) ?? 0) + balance)
    }
  }
  add(biz.normal_wallets)
  add(biz.bonus_wallets)
  if (wallets.size === 0) throw new ProviderError('invalid_response')
  return [...wallets].map(([currency, value]) => ({ currency, value }))
}

export function parseDeepSeekApiBalance(body) {
  const envelope = plainObject(body)
  const infos = Array.isArray(envelope?.balance_infos) ? envelope.balance_infos : []
  const amounts = []
  for (const entry of infos) {
    const row = plainObject(entry)
    if (!row) continue
    const total = numberValue(row.total_balance)
    if (total === undefined) continue
    amounts.push({ currency: currencyCode(row.currency, 'CNY'), value: total })
  }
  if (amounts.length === 0) throw new ProviderError('invalid_response')
  return amounts
}

export function parseApikeyFanUsage(body) {
  const envelope = plainObject(body)
  if (!envelope) throw new ProviderError('invalid_response')
  if (envelope.isValid === false) throw new ProviderError('auth_required')
  const value = numberValue(envelope.balance) ?? numberValue(envelope.remaining)
  if (value === undefined) throw new ProviderError('invalid_response')
  return {
    amounts: [{ currency: currencyCode(envelope.unit, 'USD'), value }],
  }
}

function ratioWindow(entry) {
  const row = plainObject(entry)
  if (!row) return undefined
  const ratio = numberValue(row.used_ratio)
  if (ratio === undefined || ratio < 0 || ratio > 1) return undefined
  const resetAt = toIso(row.reset_time)
  return {
    usedRatio: ratio,
    ...(resetAt === undefined ? {} : { resetAt }),
  }
}

function detailWindow(detail, resetTime) {
  const row = plainObject(detail)
  if (!row) return undefined
  const limit = numberValue(row.limit)
  const remaining = numberValue(row.remaining)
  const used = numberValue(row.used)
  let ratio
  if (limit !== undefined && limit > 0) {
    if (remaining !== undefined) {
      if (remaining < 0 || remaining > limit) return undefined
      ratio = (limit - remaining) / limit
    } else if (used !== undefined) {
      if (used < 0 || used > limit) return undefined
      ratio = used / limit
    }
  }
  if (ratio === undefined) return undefined
  const resetAt = toIso(resetTime)
  return {
    usedRatio: ratio,
    ...(resetAt === undefined ? {} : { resetAt }),
  }
}

function legacyWindow(entry) {
  const row = plainObject(entry)
  if (!row) return undefined
  const limit = numberValue(row.limit)
  const remaining = numberValue(row.remaining)
  const used = numberValue(row.used)
  let ratio
  if (limit !== undefined && limit > 0) {
    if (remaining !== undefined) {
      if (remaining < 0 || remaining > limit) return undefined
      ratio = (limit - remaining) / limit
    } else if (used !== undefined) {
      if (used < 0 || used > limit) return undefined
      ratio = used / limit
    }
  }
  if (ratio === undefined) return undefined
  const resetAt = toIso(row.resetTime ?? row.reset_time)
  return {
    usedRatio: ratio,
    ...(resetAt === undefined ? {} : { resetAt }),
  }
}

function limitFiveHour(body) {
  const raw = body?.limits
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]
  let fallback
  for (const item of list) {
    const row = plainObject(item)
    if (!row) continue
    const detail = plainObject(row.detail)
    const windowInfo = plainObject(row.window) ?? plainObject(row.scope)
    if (!detail) continue
    const window = detailWindow(detail, detail.resetTime ?? detail.reset_time ?? row.resetTime ?? row.reset_time)
    if (!window) continue
    if (windowInfo !== undefined) {
      const duration = numberValue(windowInfo.duration)
      const unit = textValue(windowInfo.timeUnit ?? windowInfo.unit).toUpperCase()
      const minutes = duration === undefined ? undefined : unit.includes('MINUTE') ? duration : unit.includes('HOUR') ? duration * 60 : undefined
      if (minutes === 300) return window
    }
    fallback ??= window
  }
  return fallback
}

function findUsageWindow(usages, key) {
  const row = plainObject(usages)
  return row ? ratioWindow(row[key]) : undefined
}

/**
 * Parse Kimi Code's usage response. New plans report `usages.limit_5h` and
 * `usages.limit_month_total`; legacy plans report `limits[]` plus `usage`.
 * Only the windows shown in the title bar are retained.
 */
export function parseKimiUsage(body) {
  const envelope = plainObject(body)
  if (!envelope) throw new ProviderError('invalid_response')
  const usages = plainObject(envelope.usages)

  let fiveHour
  let month
  let week

  fiveHour = findUsageWindow(usages, 'limit_5h') ?? limitFiveHour(envelope)
  month = findUsageWindow(usages, 'limit_month_total') ?? findUsageWindow(usages, 'limit_month_code')
  if (month === undefined) {
    week = findUsageWindow(usages, 'limit_7d') ?? legacyWindow(envelope.usage)
  }

  const windows = []
  if (fiveHour !== undefined) windows.push({ id: '5h', ...fiveHour })
  if (month !== undefined) windows.push({ id: 'month', ...month })
  else if (week !== undefined) windows.push({ id: 'week', ...week })

  if (windows.length === 0) {
    const recognized = usages !== undefined || envelope.limits !== undefined || envelope.usage !== undefined
    throw new ProviderError(recognized ? 'invalid_response' : 'no_access')
  }
  return windows
}

function unquote(value) {
  let text = String(value ?? '').trim()
  if (text.length >= 2
    && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    text = text.slice(1, -1)
  }
  return text.trim()
}

function urlHost(value) {
  try {
    return new URL(value).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/**
 * Read the `openai-compatibility` providers from dsh-model's generated engine
 * configuration. The file is generated with fixed indentation; this parser
 * deliberately recognizes only that one shape and is used solely to find keys
 * for the two relay providers shown by this plugin.
 */
export function parseEngineProviders(text) {
  const providers = []
  let provider
  let inCompatibility = false
  let providerIndent = -1
  const finish = () => {
    if (provider && provider.apiKey) providers.push(provider)
    provider = undefined
    providerIndent = -1
  }
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/\r$/, '')
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    const indent = line.length - line.trimStart().length
    const trimmed = line.trimStart()
    if (!inCompatibility) {
      if (indent === 2 && /^openai-compatibility:\s*$/.test(trimmed)) inCompatibility = true
      continue
    }
    if (indent < 4) {
      finish()
      inCompatibility = false
      continue
    }
    if (indent === 4 && /^-\s+name:\s*/.test(trimmed)) {
      finish()
      provider = { name: unquote(trimmed.replace(/^-\s+name:\s*/, '')), baseUrl: '', apiKey: '' }
      providerIndent = indent
      continue
    }
    if (!provider || indent <= providerIndent) continue
    const base = /^base-url:\s*(.+)$/.exec(trimmed)
    if (base) {
      provider.baseUrl = unquote(base[1])
      continue
    }
    const key = /^-\s+api-key:\s*(.+)$/.exec(trimmed)
    if (key) provider.apiKey = unquote(key[1])
  }
  finish()
  return providers
}

export function parseEngineAuthDir(text) {
  const match = /^[ \t]*auth-dir:[ \t]*(.+?)[ \t]*$/m.exec(String(text ?? ''))
  return match ? unquote(match[1]) : undefined
}

function envValue(raw) {
  const value = raw.trim()
  if (value.startsWith('"') || value.startsWith("'")) {
    const quote = value[0]
    let end = -1
    for (let index = 1; index < value.length; index++) {
      if (quote === '"' && value[index] === '\\' && index + 1 < value.length) {
        index++
        continue
      }
      if (value[index] === quote) {
        end = index
        break
      }
    }
    if (end > 0) {
      let content = value.slice(1, end)
      if (quote === '"') content = content.replace(/\\(["\\])/g, '$1')
      return content
    }
  }
  const comment = value.search(/\s#/)
  return (comment >= 0 ? value.slice(0, comment) : value).trim()
}

export function parseDotEnv(text) {
  const values = {}
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    let line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    if (line.startsWith('export ')) line = line.slice(7).trim()
    const equals = line.indexOf('=')
    if (equals <= 0) continue
    values[line.slice(0, equals).trim()] = envValue(line.slice(equals + 1))
  }
  return values
}

async function fileText(file, maxChars) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return undefined
  }
  return text.length > maxChars ? undefined : text
}

async function loadEngine(runtime) {
  const home = textValue(runtime.env.DSH_MODEL_HOME)
    || path.join(runtime.home, '.dsh-model')
  const yaml = await fileText(path.join(home, 'engine.yaml'), MAX_ENGINE_FILE_CHARS)
  return {
    providers: yaml === undefined ? [] : parseEngineProviders(yaml),
    authDir: (yaml === undefined ? undefined : parseEngineAuthDir(yaml))
      || path.join(home, 'auth'),
  }
}

function credentialsService(runtime) {
  const service = runtime.credentials
  if (!service) return undefined
  if (typeof service.resolve !== 'function' && typeof service.readRecord !== 'function') return undefined
  return service
}

async function resolveRef(runtime, names) {
  const credentials = credentialsService(runtime)
  for (const name of names) {
    if (credentials && typeof credentials.resolve === 'function') {
      try {
        const hit = await credentials.resolve(name)
        const value = typeof hit === 'string' ? hit : hit?.value
        if (typeof value === 'string' && value.trim() !== '') {
          return { value: value.trim(), source: 'credential' }
        }
      } catch {
        // Fall through to the process environment.
      }
    }
    const value = runtime.env[name]
    if (typeof value === 'string' && value.trim() !== '') {
      return { value: value.trim(), source: 'env' }
    }
  }
  return undefined
}

async function deepSeekAccountToken(runtime) {
  const credentials = credentialsService(runtime)
  if (!credentials || typeof credentials.readRecord !== 'function') return undefined
  const keys = ['deepseek-account-platform/default']
  if (typeof credentials.listRecords === 'function') {
    try {
      const records = await credentials.listRecords()
      if (Array.isArray(records)) {
        for (const record of records) {
          if (record?.kind === 'grant'
            && typeof record.key === 'string'
            && record.key.startsWith('deepseek-account-platform/')
            && !keys.includes(record.key)) keys.push(record.key)
        }
      }
    } catch {
      // Continue with the default record.
    }
  }
  for (const key of keys) {
    try {
      const record = await credentials.readRecord(key)
      if (record?.kind !== 'grant') continue
      const token = textValue(record.payload?.token)
      if (token !== '') return token
    } catch {
      // Try the next record.
    }
  }
  return undefined
}

function apikeyFanKeyCandidates(runtime, engine) {
  const candidates = []
  const push = (value, source) => {
    const text = textValue(value)
    if (text !== '' && !candidates.some(candidate => candidate.value === text)) {
      candidates.push({ value: text, source })
    }
  }

  for (const name of ['APIKEY_FAN_API_KEY', 'APIKEY_FAN_KEY']) {
    const env = runtime.env[name]
    if (typeof env === 'string' && env.trim() !== '') push(env, 'env')
  }

  for (const provider of engine.providers) {
    const host = urlHost(provider.baseUrl)
    if (host === 'apikey.fan' || host.endsWith('.apikey.fan')) push(provider.apiKey, 'dshModel')
  }
  return candidates
}

function normalizeKimiBaseUrl(value) {
  const raw = textValue(value) || KIMI_DEFAULT_BASE_URL
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:' || !KIMI_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return KIMI_DEFAULT_BASE_URL
    }
    return raw.replace(/\/+$/, '')
  } catch {
    return KIMI_DEFAULT_BASE_URL
  }
}

function kimiUsageUrl(baseUrl) {
  const base = normalizeKimiBaseUrl(baseUrl)
  return /\/v1$/i.test(base) ? `${base}/usages` : `${base}/v1/usages`
}

function accessToken(doc) {
  const row = plainObject(doc)
  if (!row) return undefined
  const nested = plainObject(row.token)
  const tokens = plainObject(row.tokens)
  return textValue(row.access_token)
    || textValue(row.accessToken)
    || textValue(nested?.access_token)
    || textValue(nested?.accessToken)
    || textValue(tokens?.access_token)
    || textValue(tokens?.accessToken)
    || undefined
}

function accessExpiry(doc) {
  const row = plainObject(doc)
  if (!row) return undefined
  const nested = plainObject(row.token)
  return toIso(row.expired)
    ?? toIso(row.expires_at)
    ?? toIso(row.expiresAt)
    ?? toIso(nested?.expires_at)
}

async function kimiAuthCandidates(runtime, engine) {
  const found = []
  const push = (token, source, baseUrl, expiryMs) => {
    const value = textValue(token)
    if (value === '') return
    let base = normalizeKimiBaseUrl(baseUrl)
    if (found.some(item => item.token === value && item.baseUrl === base)) return
    found.push({ token: value, source, baseUrl: base, expiryMs })
  }

  const ref = await resolveRef(runtime, ['KIMI_CODING_API_KEY', 'KIMI_CODE_API_KEY'])
  if (ref !== undefined) {
    push(ref.value, 'apiKey', runtime.env.KIMI_CODING_BASE_URL, undefined)
  }

  const dir = engine.authDir
  if (!dir) return found
  let names
  try {
    names = await readdir(dir, { withFileTypes: true })
  } catch {
    return found
  }
  const files = []
  for (const entry of names) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue
    if (!entry.name.toLowerCase().startsWith('kimi')) continue
    files.push(entry.name)
  }
  files.sort()
  for (const name of files.slice(0, 4)) {
    const text = await fileText(path.join(dir, name), MAX_AUTH_FILE_CHARS)
    if (text === undefined) continue
    let doc
    try {
      doc = JSON.parse(text)
    } catch {
      continue
    }
    const type = textValue(doc?.type).toLowerCase()
    if (type !== '' && type !== 'kimi') continue
    const token = accessToken(doc)
    if (token === undefined) continue
    push(token, 'dshModel', doc?.base_url, accessExpiry(doc))
  }
  return found
}

async function fetchDeepSeek(runtime, engine) {
  const account = await deepSeekAccountToken(runtime)
  if (account !== undefined) {
    try {
      const body = await readJson(runtime.fetch, DEEPSEEK_ACCOUNT_URL, { 'x-dsh-auth-token': account })
      return successful('deepseek', {
        source: 'account',
        amounts: parseDeepSeekAccount(body),
      })
    } catch (error) {
      return failed('deepseek', safeError(error), 'account')
    }
  }

  const candidates = []
  for (const provider of engine.providers) {
    if (urlHost(provider.baseUrl) === 'api.deepseek.com') {
      candidates.push({ value: provider.apiKey, source: 'dshModel' })
    }
  }
  const ref = await resolveRef(runtime, ['DEEPSEEK_API_KEY'])
  if (ref !== undefined) candidates.push({ value: ref.value, source: 'apiKey' })
  const seen = new Set()
  const unique = candidates.filter((candidate) => {
    if (!candidate.value || seen.has(candidate.value)) return false
    seen.add(candidate.value)
    return true
  })
  if (unique.length === 0) {
    return failed('deepseek', new ProviderError('not_configured'))
  }

  let failure
  for (const candidate of unique) {
    try {
      const body = await readJson(runtime.fetch, DEEPSEEK_API_BALANCE_URL, {
        authorization: `Bearer ${candidate.value}`,
      })
      return successful('deepseek', {
        source: candidate.source,
        amounts: parseDeepSeekApiBalance(body),
      })
    } catch (error) {
      failure ??= { error: safeError(error), source: candidate.source }
    }
  }
  return failed('deepseek', failure.error, failure.source)
}

async function fetchApikeyFan(runtime, engine) {
  const candidates = apikeyFanKeyCandidates(runtime, engine)
  const credentials = credentialsService(runtime)
  if (credentials && typeof credentials.resolve === 'function') {
    for (const name of ['APIKEY_FAN_API_KEY', 'APIKEY_FAN_KEY']) {
      try {
        const hit = await credentials.resolve(name)
        const value = typeof hit === 'string' ? hit : hit?.value
        if (typeof value === 'string' && value.trim() !== '') {
          candidates.unshift({ value: value.trim(), source: 'credential' })
        }
      } catch {
        // Ignore and keep the other candidates.
      }
    }
  }
  const appData = textValue(runtime.env.APPDATA)
    || (runtime.platform === 'win32' ? path.join(runtime.home, 'AppData', 'Roaming') : '')
  if (appData !== '') {
    const text = await fileText(path.join(appData, 'apikey-fun', '.env'), MAX_AUTH_FILE_CHARS)
    if (text !== undefined) {
      const env = parseDotEnv(text)
      if (env.IMAGE_GEN_API_KEY) candidates.push({ value: env.IMAGE_GEN_API_KEY, source: 'apikeyFunEnv' })
    }
  }
  const seen = new Set()
  const unique = candidates.filter((candidate) => {
    if (!candidate.value || seen.has(candidate.value)) return false
    seen.add(candidate.value)
    return true
  })
  if (unique.length === 0) {
    return failed('apikeyfan', new ProviderError('not_configured'))
  }

  let failure
  for (const candidate of unique) {
    try {
      const body = await readJson(runtime.fetch, APIKEY_FAN_USAGE_URL, {
        authorization: `Bearer ${candidate.value}`,
      })
      const parsed = parseApikeyFanUsage(body)
      return successful('apikeyfan', {
        source: candidate.source,
        amounts: parsed.amounts,
      })
    } catch (error) {
      failure ??= { error: safeError(error), source: candidate.source }
    }
  }
  return failed('apikeyfan', failure.error, failure.source)
}

async function fetchKimi(runtime, engine) {
  const candidates = await kimiAuthCandidates(runtime, engine)
  if (candidates.length === 0) {
    return failed('kimi', new ProviderError('not_configured'))
  }
  candidates.sort((a, b) => {
    const ae = a.expiryMs ?? Number.POSITIVE_INFINITY
    const be = b.expiryMs ?? Number.POSITIVE_INFINITY
    return be - ae
  })

  const failures = []
  for (const candidate of candidates) {
    try {
      const body = await readJson(runtime.fetch, kimiUsageUrl(candidate.baseUrl), {
        authorization: `Bearer ${candidate.token}`,
      })
      return successful('kimi', {
        source: candidate.source,
        windows: parseKimiUsage(body),
      })
    } catch (error) {
      failures.push({ error: safeError(error), source: candidate.source })
    }
  }
  const chosen = failures.find(item => item.error.code === 'auth_required') ?? failures[0]
  return failed('kimi', chosen.error, chosen.source)
}

/**
 * Query all three providers concurrently. Credentials stay in this function;
 * the returned providers are normalized and safe to send to the browser.
 * @param {object} [options]
 * @param {object} [options.credentials] DSH credentials service.
 * @param {object} [options.env] Environment.
 * @param {string} [options.home] Home directory.
 * @param {string} [options.platform] Node platform (used for APPDATA fallback).
 * @param {Function} [options.fetch] Fetch implementation (tests).
 * @param {Date} [options.now] Clock (tests).
 */
export async function collectSnapshot(options = {}) {
  const runtime = {
    fetch: options.fetch ?? globalThis.fetch,
    credentials: options.credentials,
    env: options.env ?? process.env,
    home: options.home ?? homedir(),
    platform: options.platform ?? process.platform,
    now: options.now ?? new Date(),
  }
  if (typeof runtime.fetch !== 'function') {
    const error = new ProviderError('unavailable')
    return {
      updatedAt: runtime.now.toISOString(),
      providers: PROVIDERS.map(provider => failed(provider.id, error)),
    }
  }
  const engine = await loadEngine(runtime)
  const providers = await Promise.all([
    mapSettled('deepseek', () => fetchDeepSeek(runtime, engine)),
    mapSettled('apikeyfan', () => fetchApikeyFan(runtime, engine)),
    mapSettled('kimi', () => fetchKimi(runtime, engine)),
  ])
  return {
    updatedAt: runtime.now.toISOString(),
    providers,
  }
}
