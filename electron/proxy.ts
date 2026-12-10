import type { Agent } from 'http'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksProxyAgent } from 'socks-proxy-agent'

let proxyEnabled = false
let proxyUrl = ''
let cacheKey = ''
let cachedAgent: Agent | undefined

/** 允许用户只填 127.0.0.1:7890，自动补全 http:// */
export function normalizeProxyUrl(raw: string): string {
  const value = (raw || '').trim()
  if (!value) return ''
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`
}

/** 由主进程在启动和设置变更时调用 */
export function configureProxy(enabled: boolean, url: string): void {
  const normalized = normalizeProxyUrl(url)
  const key = `${enabled}::${normalized}`
  if (key === cacheKey) return
  cacheKey = key
  proxyEnabled = enabled
  proxyUrl = normalized
  cachedAgent = undefined
}

/** 返回供 https.request 使用的代理 Agent；未启用时返回 undefined（直连） */
export function getProxyAgent(): Agent | undefined {
  if (!proxyEnabled || !proxyUrl) return undefined
  if (cachedAgent) return cachedAgent
  try {
    cachedAgent = /^socks/i.test(proxyUrl)
      ? (new SocksProxyAgent(proxyUrl) as unknown as Agent)
      : (new HttpsProxyAgent(proxyUrl) as unknown as Agent)
  } catch (e) {
    console.error('Invalid proxy URL:', e)
    cachedAgent = undefined
  }
  return cachedAgent
}
