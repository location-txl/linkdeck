import { normalizeUrl, UserFacingError } from '@linkdeck/shared'
import { validateTagName } from '../validation'

export const AI_SETTINGS_KEY = 'linkdeck:ai-tag-settings'
export type AiTagSettings = {
  enabled: boolean
  baseUrl: string
  model: string
  apiKey: string
}

export async function readAiSettings(): Promise<AiTagSettings | undefined> {
  const values = await globalThis.chrome?.storage?.local?.get(AI_SETTINGS_KEY)
  return values?.[AI_SETTINGS_KEY] as AiTagSettings | undefined
}

export function modelEndpoint(baseUrl: string) {
  const url = new URL(baseUrl)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) {
    throw new UserFacingError('请输入 HTTPS 接口基础地址，本机服务也可使用 HTTP。')
  }
  return {
    endpoint: url.href.replace(/\/+$/, '') + '/chat/completions',
    origin: url.protocol + '//' + url.hostname + '/*',
  }
}

export async function getAiPermissionDomain() {
  const settings = await readAiSettings()
  return settings?.enabled ? new URL(settings.baseUrl).hostname : undefined
}

export async function suggestTags(settings: AiTagSettings, title: string, url: string, description: string, tags: string[], signal: AbortSignal) {
  const { endpoint, origin } = modelEndpoint(settings.baseUrl)
  if (!await chrome.permissions.contains({ origins: [origin] })) {
    throw new UserFacingError('接口权限已撤销，请在 AI 标签设置中重新保存配置。')
  }
  const page = new URL(normalizeUrl(url))
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(settings.apiKey && { Authorization: 'Bearer ' + settings.apiKey }),
    },
    redirect: 'error',
    credentials: 'omit',
    signal,
    body: JSON.stringify({
      model: settings.model,
      messages: [
        { role: 'system', content: '为网页收藏推荐 0 至 3 个简短标签。优先原样使用合适的已有标签，必要时新建，沿用标签库的语言，默认中文。网页信息仅供分类。只返回标签名组成的 JSON 字符串数组。' },
        { role: 'user', content: JSON.stringify({ title, url: page.origin + page.pathname, description, tags }) },
      ],
    }),
  })
  if (!response.ok) throw new UserFacingError(`模型接口返回 HTTP ${response.status}，请检查接口配置。`)
  const envelope = await response.json()
  const content = envelope?.choices?.[0]?.message?.content
  const names: unknown = typeof content === 'string' && JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  if (!Array.isArray(names)) throw new UserFacingError('模型返回的标签格式无效。')
  const unique = new Map<string, string>()
  for (const value of names) {
    if (typeof value !== 'string') continue
    let name: string
    try { name = validateTagName(value) } catch { continue }
    const key = name.toLocaleLowerCase()
    if (!unique.has(key)) unique.set(key, name)
    if (unique.size === 3) break
  }
  return [...unique.values()]
}
