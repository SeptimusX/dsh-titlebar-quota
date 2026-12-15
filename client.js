window.__ModuleLoader__.load({
  id: '@local/dsh-titlebar-quota',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const NS = 'titlebar-quota'
    const API_BASE = '/api-dsh-titlebar-quota'
    const PLUGIN_CSS_ID = 'dsh-titlebar-quota'
    const REFRESH_INTERVAL_MS = 60_000

    // Brand names are proper nouns; everything else visible is localized.
    const PLACEHOLDERS = [
      { id: 'deepseek', name: 'DeepSeek', kind: 'balance' },
      { id: 'apikeyfan', name: 'Apikey.fan', kind: 'balance' },
      { id: 'kimi', name: 'Kimi', kind: 'quota' },
    ]

    const zh = {
      title: '供应商余额与额度',
      loadingValue: '…',
      colon: '：',
      updatedAt: '更新于 {time}',
      source: '来源：{source}',
      resetAt: '重置 {time}',
      window5h: '5小时',
      windowMonth: '月',
      windowWeek: '周',
      window5hShort: '5h',
      windowMonthShort: 'Month',
      windowWeekShort: 'Week',
      remainingPct: '剩{n}%',
      noAccess: '未开通',
      notConfigured: '未配置',
      tryLater: '稍后再试',
      unavailable: '暂不可用',
      signInAgain: '需重新登录',
      checkKey: '检查密钥',
      routeError: '额度数据暂不可用',
      staleHint: '上次更新 {time}，自动刷新失败，正在重试。',
      providerBalance: '余额',
      sourceAccount: 'DSH 账号登录',
      sourceApiKey: 'API Key',
      sourceDshModel: 'dsh-model',
      sourceCredential: 'DSH 凭据',
      sourceEnv: '环境变量',
      sourceApikeyFunEnv: 'APIKEY.FAN 配置',
      hintDeepSeekAccount: '请在 DSH 设置 → 账号中重新登录 DeepSeek。',
      hintDeepSeekKey: '请检查 dsh-model 的 DeepSeek 来源，或 DEEPSEEK_API_KEY 是否有效。',
      hintDeepSeekNotConfigured: '未找到 DeepSeek 登录态或 API Key；请在 DSH 账号或 dsh-model 中接入 DeepSeek。',
      hintApikeyFanKey: '请检查 dsh-model 的 Apikey.fan 来源，或 APIKEY_FAN_API_KEY / IMAGE_GEN_API_KEY 是否有效。',
      hintApikeyFanNotConfigured: '未找到 Apikey.fan 密钥；请在 dsh-model 中接入 Apikey.fan，或配置 APIKEY_FAN_API_KEY。',
      hintKimiReconnect: '请在设置 → dsh-model 中重新登录 Kimi。',
      hintKimiKey: '请检查 KIMI_CODING_API_KEY 是否有效，或在设置 → dsh-model 中重新登录 Kimi。',
      hintKimiNotConfigured: '未找到 Kimi Code 登录凭据；请在设置 → dsh-model 中登录 Kimi，或配置 KIMI_CODING_API_KEY。',
      hintKimiNoAccess: '当前 Kimi 账号没有可用的 Kimi Code 额度。',
      hintBalanceUnavailable: '余额暂时无法读取，稍后会自动重试。',
      hintQuotaUnavailable: '额度暂时无法读取，稍后会自动重试。',
      hintRoute: '标题栏额度暂时无法读取，稍后会自动重试。',
      hintNotConfiguredGeneric: '未找到可用凭据。',
      hintAuthGeneric: '授权已失效，请重新登录或检查密钥。',
    }

    const en = {
      title: 'Provider balances and quotas',
      loadingValue: '…',
      colon: ': ',
      updatedAt: 'Updated {time}',
      source: 'Source: {source}',
      resetAt: 'resets {time}',
      window5h: '5h',
      windowMonth: 'month',
      windowWeek: 'week',
      window5hShort: '5h',
      windowMonthShort: 'Month',
      windowWeekShort: 'Week',
      remainingPct: '{n}% left',
      noAccess: 'No plan',
      notConfigured: 'Not configured',
      tryLater: 'Try later',
      unavailable: 'Unavailable',
      signInAgain: 'Sign in again',
      checkKey: 'Check key',
      routeError: 'Quota data unavailable',
      staleHint: 'Last updated {time}; auto-refresh failed and is retrying.',
      providerBalance: 'Balance',
      sourceAccount: 'DSH account',
      sourceApiKey: 'API key',
      sourceDshModel: 'dsh-model',
      sourceCredential: 'DSH credential',
      sourceEnv: 'Environment',
      sourceApikeyFunEnv: 'APIKEY.FAN config',
      hintDeepSeekAccount: 'Sign in to DeepSeek again from DSH Settings → Account.',
      hintDeepSeekKey: 'Check the DeepSeek source in dsh-model or DEEPSEEK_API_KEY.',
      hintDeepSeekNotConfigured: 'No DeepSeek sign-in or API key was found; connect DeepSeek in DSH Account or dsh-model.',
      hintApikeyFanKey: 'Check the Apikey.fan source in dsh-model or the APIKEY_FAN_API_KEY / IMAGE_GEN_API_KEY value.',
      hintApikeyFanNotConfigured: 'No Apikey.fan key was found; connect Apikey.fan in dsh-model or set APIKEY_FAN_API_KEY.',
      hintKimiReconnect: 'Sign in to Kimi again from Settings → dsh-model.',
      hintKimiKey: 'Check KIMI_CODING_API_KEY or sign in to Kimi again from Settings → dsh-model.',
      hintKimiNotConfigured: 'No Kimi Code sign-in was found; sign in from Settings → dsh-model or set KIMI_CODING_API_KEY.',
      hintKimiNoAccess: 'The current Kimi account has no usable Kimi Code plan.',
      hintBalanceUnavailable: 'The balance could not be read. It will retry automatically.',
      hintQuotaUnavailable: 'The quota could not be read. It will retry automatically.',
      hintRoute: 'The title bar quotas could not be read. They will retry automatically.',
      hintNotConfiguredGeneric: 'No usable credential was found.',
      hintAuthGeneric: 'Authorization has expired. Sign in again or check the key.',
    }

    const CSS = `
.dsh-titlebar-quota {
  position: absolute;
  top: 0;
  right: 140px;
  display: none;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 340px);
  overflow: hidden;
  height: var(--dsh-windows-titlebar-height, 40px);
  box-sizing: border-box;
  padding: 0 10px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-family, inherit);
  font-size: 13px;
  font-weight: 400;
  line-height: 1;
  white-space: nowrap;
  -webkit-app-region: no-drag;
  user-select: none;
  pointer-events: auto;
  z-index: 1;
}
html[data-windows-titlebar] .dsh-titlebar-quota {
  display: flex;
}
.dsh-titlebar-quota * {
  box-sizing: border-box;
}
.dsh-titlebar-quota .qt-item {
  display: inline-flex;
  align-items: baseline;
  min-width: 0;
  color: inherit;
}
.dsh-titlebar-quota .qt-name {
  flex: none;
  font-weight: 600;
  color: inherit;
}
.dsh-titlebar-quota .qt-colon {
  flex: none;
}
.dsh-titlebar-quota .qt-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: inherit;
  font-variant-numeric: tabular-nums;
}
.dsh-titlebar-quota .qt-value-muted {
  color: var(--dsw-alias-label-secondary);
}
.dsh-titlebar-quota .qt-value-error {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-titlebar-quota .qt-sep {
  flex: none;
  width: 1px;
  height: 12px;
  background: var(--dsw-alias-border-l3);
}
.dsh-titlebar-quota .qt-route-error {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-titlebar-quota .qt-stale {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--dsw-alias-state-warn-primary);
}
@media (max-width: 980px) {
  .dsh-titlebar-quota {
    gap: 7px;
    padding: 0 8px;
    font-size: 12px;
  }
}
@media (max-width: 820px) {
  .dsh-titlebar-quota {
    gap: 9px;
    font-size: 11px;
  }
  .dsh-titlebar-quota .qt-sep {
    display: none;
  }
}
`

    const CURRENCY_SYMBOLS = {
      CNY: '¥',
      JPY: '¥',
      USD: '$',
      EUR: '€',
      GBP: '£',
      HKD: 'HK$',
      TWD: 'NT$',
    }

    let token = ''

    async function refreshToken() {
      const response = await fetch(`${API_BASE}/token`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || typeof data.token !== 'string' || data.token === '') {
        throw new Error('token_request_failed')
      }
      token = data.token
    }

    async function requestSnapshot(retried = false) {
      if (token === '') await refreshToken()
      const response = await fetch(`${API_BASE}/snapshot`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          'x-dsh-titlebar-quota-token': token,
        },
        body: '{}',
      })
      if (response.status === 403 && !retried) {
        token = ''
        await refreshToken()
        return requestSnapshot(true)
      }
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(`snapshot_request_failed:${response.status}`)
      return data
    }

    function hasTitlebar() {
      return typeof document !== 'undefined'
        && document.documentElement.hasAttribute('data-windows-titlebar')
    }

    function localeCode() {
      return typeof document === 'undefined' || !document.documentElement.lang
        ? undefined
        : document.documentElement.lang
    }

    function formatAmount(amount, locale) {
      const value = amount?.value
      if (typeof value !== 'number' || !Number.isFinite(value)) return ''
      const currency = String(amount.currency ?? '').toUpperCase()
      const symbol = CURRENCY_SYMBOLS[currency]
      const formatted = new Intl.NumberFormat(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Math.abs(value))
      if (symbol !== undefined) return `${value < 0 ? '-' : ''}${symbol}${formatted}`
      return `${value < 0 ? '-' : ''}${currency || '?'} ${formatted}`
    }

    function formatAmounts(provider, locale) {
      const amounts = Array.isArray(provider.amounts) ? provider.amounts : []
      const formatted = amounts.map(amount => formatAmount(amount, locale)).filter(Boolean)
      return formatted.length === 0 ? '' : formatted.join(' · ')
    }

    function remainingPercent(usedRatio) {
      if (typeof usedRatio !== 'number' || !Number.isFinite(usedRatio)) return undefined
      const remaining = Math.round((1 - Math.max(0, Math.min(1, usedRatio))) * 100)
      return Math.max(0, Math.min(100, remaining))
    }

    function windowLabel(id, t) {
      if (id === '5h') return t('window5h')
      if (id === 'month') return t('windowMonth')
      if (id === 'week') return t('windowWeek')
      return id
    }

    function windowShortLabel(id, t) {
      if (id === '5h') return t('window5hShort')
      if (id === 'month') return t('windowMonthShort')
      if (id === 'week') return t('windowWeekShort')
      return id
    }

    function quotaParts(provider, t) {
      const windows = Array.isArray(provider.windows) ? provider.windows : []
      const parts = []
      for (const window of windows) {
        const remaining = remainingPercent(window.usedRatio)
        if (remaining === undefined) continue
        parts.push({
          id: window.id,
          label: windowLabel(window.id, t),
          shortLabel: windowShortLabel(window.id, t),
          remaining,
          resetAt: window.resetAt,
        })
      }
      return parts
    }

    function sourceLabel(source, t) {
      switch (source) {
        case 'account': return t('sourceAccount')
        case 'apiKey': return t('sourceApiKey')
        case 'dshModel': return t('sourceDshModel')
        case 'credential': return t('sourceCredential')
        case 'env': return t('sourceEnv')
        case 'apikeyFunEnv': return t('sourceApikeyFunEnv')
        default: return ''
      }
    }

    function errorClass(provider) {
      if (provider?.status === 'error' && provider.error?.code === 'auth_required') return 'qt-value-error'
      return 'qt-value-muted'
    }

    function errorLabel(provider, t) {
      const code = provider?.error?.code
      if (code === 'not_configured') return t('notConfigured')
      if (code === 'no_access') return t('noAccess')
      if (code === 'rate_limited') return t('tryLater')
      if (code === 'auth_required') {
        if (provider.id === 'deepseek' && provider.source === 'account') return t('signInAgain')
        if (provider.id === 'kimi' && provider.source !== 'apiKey') return t('signInAgain')
        return t('checkKey')
      }
      return t('unavailable')
    }

    function errorHint(provider, t) {
      const code = provider?.error?.code
      if (provider?.id === 'deepseek') {
        if (code === 'not_configured') return t('hintDeepSeekNotConfigured')
        if (code === 'auth_required') {
          return provider.source === 'account' ? t('hintDeepSeekAccount') : t('hintDeepSeekKey')
        }
      }
      if (provider?.id === 'apikeyfan') {
        if (code === 'not_configured') return t('hintApikeyFanNotConfigured')
        if (code === 'auth_required') return t('hintApikeyFanKey')
      }
      if (provider?.id === 'kimi') {
        if (code === 'not_configured') return t('hintKimiNotConfigured')
        if (code === 'auth_required') {
          return provider.source === 'apiKey' ? t('hintKimiKey') : t('hintKimiReconnect')
        }
        if (code === 'no_access') return t('hintKimiNoAccess')
      }
      if (code === 'not_configured') return t('hintNotConfiguredGeneric')
      if (code === 'auth_required') return t('hintAuthGeneric')
      return provider?.kind === 'quota' ? t('hintQuotaUnavailable') : t('hintBalanceUnavailable')
    }

    function formatClock(iso, locale) {
      if (!iso) return ''
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    }

    function formatReset(iso, locale) {
      if (!iso) return ''
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      return date.toLocaleString(locale, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    }

    function providerTitle(provider, snapshot, t, locale) {
      if (!provider) return ''
      if (provider.status === 'error') return errorHint(provider, t)
      if (provider.status !== 'ok') return ''

      const pieces = []
      if (provider.kind === 'quota') {
        for (const window of quotaParts(provider, t)) {
          const reset = window.resetAt
            ? `, ${t('resetAt').replace('{time}', formatReset(window.resetAt, locale))}`
            : ''
          pieces.push(
            `${window.label} ${t('remainingPct').replace('{n}', String(window.remaining))}${reset}`,
          )
        }
      } else {
        const amount = formatAmounts(provider, locale)
        pieces.push(amount === '' ? t('providerBalance') : `${t('providerBalance')} ${amount}`)
      }
      const source = sourceLabel(provider.source, t)
      if (source !== '') pieces.push(t('source').replace('{source}', source))
      const updated = formatClock(snapshot?.updatedAt, locale)
      if (updated !== '') pieces.push(t('updatedAt').replace('{time}', updated))
      return pieces.filter(Boolean).join(' · ')
    }

    function providerValue(provider, t, locale) {
      if (provider.status === 'loading') return t('loadingValue')
      if (provider.status !== 'ok') return errorLabel(provider, t)
      if (provider.kind === 'quota') {
        const parts = quotaParts(provider, t)
        if (parts.length === 0) return t('unavailable')
        return parts.map(part => `${part.shortLabel}-${part.remaining}%`).join(' / ')
      }
      return formatAmounts(provider, locale) || t('unavailable')
    }

    function valueClass(provider) {
      if (provider.status === 'loading') return 'qt-value-muted'
      if (provider.status === 'error') return errorClass(provider)
      return ''
    }

    function StaleIcon() {
      return h('svg', {
        width: 13,
        height: 13,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', { d: 'M12 3 2.5 20h19L12 3Z' }),
      h('path', { d: 'M12 9v5' }),
      h('circle', { cx: 12, cy: 17, r: 1, fill: 'currentColor', stroke: 'none' }))
    }

    function TitlebarQuota({ t }) {
      const [supported, setSupported] = useState(hasTitlebar)
      const [snapshot, setSnapshot] = useState(null)
      const [routeError, setRouteError] = useState(false)

      useEffect(() => {
        if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return undefined
        const check = () => setSupported(hasTitlebar())
        const observer = new MutationObserver(check)
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-windows-titlebar'],
        })
        check()
        return () => observer.disconnect()
      }, [])

      useEffect(() => {
        if (!supported) return undefined
        let alive = true
        let current = false
        const load = async () => {
          if (!alive || current) return
          current = true
          try {
            const next = await requestSnapshot()
            if (!alive) return
            setSnapshot(next)
            setRouteError(false)
          } catch {
            if (alive) setRouteError(true)
          } finally {
            if (alive) current = false
          }
        }
        void load()
        const interval = setInterval(() => { void load() }, REFRESH_INTERVAL_MS)
        const onVisibility = () => {
          if (typeof document === 'undefined' || !document.hidden) void load()
        }
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVisibility)
        }
        return () => {
          alive = false
          clearInterval(interval)
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisibility)
          }
        }
      }, [supported])

      if (!supported) return null

      const locale = localeCode()
      const providers = Array.isArray(snapshot?.providers) && snapshot.providers.length > 0
        ? snapshot.providers
        : PLACEHOLDERS.map(provider => ({ ...provider, status: 'loading' }))

      const children = []
      if (snapshot === null && routeError) {
        children.push(h('span', {
          key: 'route-error',
          className: 'qt-route-error',
          role: 'status',
          title: t('hintRoute'),
        }, t('routeError')))
      } else {
        providers.forEach((provider, index) => {
          if (index > 0) {
            children.push(h('span', {
              key: `separator-${provider.id ?? index}`,
              className: 'qt-sep',
              'aria-hidden': true,
            }))
          }
          const value = providerValue(provider, t, locale)
          children.push(h('span', {
            key: provider.id ?? index,
            className: 'qt-item',
            title: providerTitle(provider, snapshot, t, locale),
          },
          h('strong', { className: 'qt-name' }, provider.name ?? provider.id ?? ''),
          h('span', { className: 'qt-colon' }, t('colon')),
          h('span', { className: `qt-value ${valueClass(provider)}` }, value)))
        })
      }

      if (snapshot !== null && routeError) {
        const clock = formatClock(snapshot.updatedAt, locale)
        const staleTitle = t('staleHint').replace('{time}', clock || '—')
        children.push(h('span', {
          key: 'stale',
          className: 'qt-stale',
          role: 'status',
          title: staleTitle,
          'aria-label': staleTitle,
        }, h(StaleIcon)))
      }

      return h('div', {
        className: 'dsh-titlebar-quota',
        role: 'group',
        'aria-label': t('title'),
        'aria-busy': snapshot === null && !routeError ? true : undefined,
      }, children)
    }

    function injectStyles() {
      if (typeof document === 'undefined') return () => {}
      for (const existing of document.querySelectorAll(`style[data-plugin="${PLUGIN_CSS_ID}"]`)) {
        existing.remove()
      }
      const tag = document.createElement('style')
      tag.dataset.plugin = PLUGIN_CSS_ID
      tag.textContent = CSS
      document.head.append(tag)
      return () => {
        tag.remove()
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'titlebar-quota: dictionaries')
        ctx.effect(() => injectStyles(), 'titlebar-quota: styles')
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: PLUGIN_CSS_ID,
          locale: NS,
        }, TitlebarQuota))
      },
    }
  },
})
