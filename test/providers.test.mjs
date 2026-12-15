import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  collectSnapshot,
  parseApikeyFanUsage,
  parseDeepSeekAccount,
  parseDeepSeekApiBalance,
  parseDotEnv,
  parseEngineAuthDir,
  parseEngineProviders,
  parseKimiUsage,
} from '../providers.js'

test('engine providers parser keeps provider keys and ignores model names', () => {
  const yaml = [
    'api-keys:',
    '  openai-compatibility:',
    '    - name: deepseek',
    '      base-url: https://api.deepseek.com/v1',
    '      keys:',
    '        - api-key: ds-key',
    '      models:',
    '        - name: deepseek-flash',
    '    - name: custom',
    '      base-url: https://api.apikey.fan',
    '      keys:',
    '        - api-key: fan-key',
    '      models:',
    '        - name: deepseek-flash',
    'observability:',
    '  logs: true',
  ].join('\n')
  assert.deepEqual(parseEngineProviders(yaml), [
    { name: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'ds-key' },
    { name: 'custom', baseUrl: 'https://api.apikey.fan', apiKey: 'fan-key' },
  ])
  assert.equal(parseEngineAuthDir(yaml), undefined)
})

test('engine auth-dir and dotenv helpers accept quoting and comments', () => {
  assert.equal(parseEngineAuthDir('oauth:\n  auth-dir: "C:/tmp/auth"\n'), 'C:/tmp/auth')
  assert.deepEqual(parseDotEnv([
    '# comment',
    'IMAGE_GEN_API_KEY=abc123',
    'export OTHER="hello world" # trailing',
    'PLAIN=value # comment',
  ].join('\n')), {
    IMAGE_GEN_API_KEY: 'abc123',
    OTHER: 'hello world',
    PLAIN: 'value',
  })
})

test('DeepSeek account wallets combine normal and bonus balances', () => {
  assert.deepEqual(parseDeepSeekAccount({
    code: 0,
    data: {
      biz_code: 0,
      biz_data: {
        normal_wallets: [{ currency: 'CNY', balance: '16.20' }],
        bonus_wallets: [{ currency: 'CNY', balance: '0.09' }],
      },
    },
  }), [{ currency: 'CNY', value: 16.29 }])
})

test('DeepSeek and Apikey.fan balance parsers', () => {
  assert.deepEqual(parseDeepSeekApiBalance({
    balance_infos: [{ currency: 'CNY', total_balance: '15.71' }],
  }), [{ currency: 'CNY', value: 15.71 }])
  assert.deepEqual(parseApikeyFanUsage({
    balance: 43.11578444,
    remaining: 43.11578444,
    unit: 'USD',
    isValid: true,
  }).amounts, [{ currency: 'USD', value: 43.11578444 }])
  assert.throws(() => parseApikeyFanUsage({ isValid: false, balance: 1 }), error => error.code === 'auth_required')
})

test('Kimi new plans show 5-hour and monthly remaining windows', () => {
  assert.deepEqual(parseKimiUsage({
    limits: [{
      window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
      detail: { limit: '100', used: '20', remaining: '80', resetTime: '2026-12-15T10:00:00Z' },
    }],
    usages: {
      limit_5h: { used_ratio: 0.2, reset_time: '2026-12-15T10:00:00Z' },
      limit_7d: { used_ratio: 0.5, reset_time: '2026-12-20T00:00:00Z' },
      limit_month_total: { used_ratio: 0.31, reset_time: '2027-01-01T00:00:00Z' },
      limit_month_code: { used_ratio: 0.22, reset_time: '2027-01-01T00:00:00Z' },
    },
  }), [
    { id: '5h', usedRatio: 0.2, resetAt: '2026-12-15T10:00:00.000Z' },
    { id: 'month', usedRatio: 0.31, resetAt: '2027-01-01T00:00:00.000Z' },
  ])
})

test('Kimi legacy plans fall back to 5-hour and weekly windows', () => {
  assert.deepEqual(parseKimiUsage({
    limits: [{
      window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
      detail: { limit: 100, used: 40, resetTime: '2026-12-15T10:00:00Z' },
    }],
    usage: { limit: 1000, remaining: 700, resetTime: '2026-12-20T00:00:00Z' },
  }), [
    { id: '5h', usedRatio: 0.4, resetAt: '2026-12-15T10:00:00.000Z' },
    { id: 'week', usedRatio: 0.3, resetAt: '2026-12-20T00:00:00.000Z' },
  ])
})

test('Kimi empty response means no subscription; malformed data is invalid', () => {
  assert.throws(() => parseKimiUsage({}), error => error.code === 'no_access')
  assert.throws(() => parseKimiUsage({ usages: { limit_5h: { used_ratio: 7 } } }), error => error.code === 'invalid_response')
})

function jsonResponse(body, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

async function withTempHome(fn) {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-titlebar-quota-test-'))
  try {
    return await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('collectSnapshot resolves account, engine, and Kimi login data', async () => {
  await withTempHome(async (root) => {
    const authDir = path.join(root, 'auth')
    await mkdir(authDir, { recursive: true })
    await writeFile(path.join(authDir, 'kimi-test.json'), JSON.stringify({
      type: 'kimi',
      access_token: 'kimi-token',
      base_url: 'https://api.kimi.com/coding',
      expired: '2099-01-01T00:00:00Z',
    }))
    await writeFile(path.join(root, 'engine.yaml'), [
      'api-keys:',
      '  openai-compatibility:',
      '    - name: custom',
      '      base-url: https://api.apikey.fan',
      '      keys:',
      '        - api-key: fan-key',
      'oauth:',
      `  auth-dir: ${authDir.replaceAll('\\', '/')}`,
    ].join('\n'))

    const requests = []
    const fetch = async (url, init) => {
      requests.push({ url, headers: init.headers })
      if (url.includes('/api/v0/users/get_user_summary')) {
        return jsonResponse({
          code: 0,
          data: {
            biz_code: 0,
            biz_data: {
              normal_wallets: [{ currency: 'CNY', balance: '16.28974898' }],
              bonus_wallets: [{ currency: 'CNY', balance: '0' }],
            },
          },
        })
      }
      if (url === 'https://api.apikey.fan/v1/usage') {
        return jsonResponse({ balance: 43.11578444, unit: 'USD', isValid: true })
      }
      if (url === 'https://api.kimi.com/coding/v1/usages') {
        return jsonResponse({
          usages: {
            limit_5h: { used_ratio: 0.38, reset_time: '2026-12-15T10:00:00Z' },
            limit_month_total: { used_ratio: 0.24, reset_time: '2027-01-01T00:00:00Z' },
          },
        })
      }
      throw new Error(`Unexpected request: ${url}`)
    }
    const credentials = {
      async resolve() { return undefined },
      async listRecords() { return [{ key: 'deepseek-account-platform/default', kind: 'grant' }] },
      async readRecord(key) {
        return key === 'deepseek-account-platform/default'
          ? { kind: 'grant', payload: { token: 'account-token' } }
          : undefined
      },
    }

    const before = Date.now()
    const snapshot = await collectSnapshot({
      credentials,
      fetch,
      home: root,
      env: { DSH_MODEL_HOME: root },
      platform: 'linux',
      now: new Date('2026-12-15T08:00:00Z'),
    })
    assert.ok(Date.now() >= before)
    assert.equal(snapshot.updatedAt, '2026-12-15T08:00:00.000Z')
    assert.deepEqual(snapshot.providers.map(provider => provider.id), ['deepseek', 'apikeyfan', 'kimi'])
    assert.deepEqual(snapshot.providers.map(provider => provider.status), ['ok', 'ok', 'ok'])
    assert.deepEqual(snapshot.providers[0].amounts, [{ currency: 'CNY', value: 16.28974898 }])
    assert.equal(snapshot.providers[0].source, 'account')
    assert.deepEqual(snapshot.providers[1].amounts, [{ currency: 'USD', value: 43.11578444 }])
    assert.equal(snapshot.providers[1].source, 'dshModel')
    assert.deepEqual(snapshot.providers[2].windows, [
      { id: '5h', usedRatio: 0.38, resetAt: '2026-12-15T10:00:00.000Z' },
      { id: 'month', usedRatio: 0.24, resetAt: '2027-01-01T00:00:00.000Z' },
    ])
    assert.equal(snapshot.providers[2].source, 'dshModel')

    const deepseek = requests.find(request => request.url.includes('/get_user_summary'))
    assert.equal(deepseek.headers['x-dsh-auth-token'], 'account-token')
    const fan = requests.find(request => request.url.includes('apikey.fan'))
    assert.equal(fan.headers.authorization, 'Bearer fan-key')
    const kimi = requests.find(request => request.url.includes('kimi.com'))
    assert.equal(kimi.headers.authorization, 'Bearer kimi-token')
  })
})

test('collectSnapshot falls back to the apikey-fun dotenv key', async () => {
  await withTempHome(async (root) => {
    const appData = path.join(root, 'AppData', 'Roaming')
    await mkdir(path.join(appData, 'apikey-fun'), { recursive: true })
    await writeFile(path.join(appData, 'apikey-fun', '.env'), 'IMAGE_GEN_API_KEY=env-file-key\n')
    const requests = []
    const fetch = async (url, init) => {
      requests.push({ url, headers: init.headers })
      if (url === 'https://api.apikey.fan/v1/usage') {
        return jsonResponse({ balance: 1.25, unit: 'USD', isValid: true })
      }
      throw new Error(`Unexpected request: ${url}`)
    }
    const credentials = {
      async resolve() { return undefined },
      async listRecords() { return [] },
      async readRecord() { return undefined },
    }
    const snapshot = await collectSnapshot({
      credentials,
      fetch,
      home: root,
      env: { APPDATA: appData },
      platform: 'win32',
      now: new Date(),
    })
    assert.equal(snapshot.providers[0].status, 'error')
    assert.equal(snapshot.providers[0].error.code, 'not_configured')
    assert.equal(snapshot.providers[1].status, 'ok')
    assert.equal(snapshot.providers[1].source, 'apikeyFunEnv')
    assert.equal(snapshot.providers[2].status, 'error')
    assert.equal(snapshot.providers[2].error.code, 'not_configured')
    assert.equal(requests.length, 1)
    assert.equal(requests[0].headers.authorization, 'Bearer env-file-key')
  })
})
