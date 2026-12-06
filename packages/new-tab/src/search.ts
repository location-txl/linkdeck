import type { Bookmark, Tag } from '@linkdeck/bookmarks'
import { normalizeUrl } from '@linkdeck/shared'
import { openBookmark } from '@linkdeck/shared/browser'
import { SEARCH_ENGINES, type SearchEngine, type SearchEngineId, type SearchSuggestion } from './types'

const MAX_BOOKMARK_SUGGESTIONS = 6
const MAX_REMOTE_SUGGESTIONS = 6
const LOCALHOST_OR_IPV4 = /^(localhost|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?(?:[/?#].*)?$/i
const DOMAIN_WITH_TLD = /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}(?::\d{1,5})?(?:[/?#].*)?$/

function tryNormalizeHttpUrl(candidate: string): string | undefined {
  try {
    return normalizeUrl(candidate)
  } catch {
    return undefined
  }
}

function isValidHostOrIpv4(host: string): boolean {
  if (host.toLocaleLowerCase() === 'localhost') return true
  const parts = host.split('.')
  return parts.length === 4 && parts.every((part) => {
    const num = Number(part)
    return /^\d{1,3}$/.test(part) && num >= 0 && num <= 255
  })
}

function formatDisplayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

/** 识别用户输入的直接访问网址（显式 HTTP(S)、localhost、合法 IPv4 或域名）。 */
export function resolveDirectUrl(input: string): string | undefined {
  const raw = input.trim()
  if (!raw || /\s/.test(raw) || raw.startsWith('#')) return undefined
  if (/^https?:\/\//i.test(raw)) return tryNormalizeHttpUrl(raw)

  const localMatch = LOCALHOST_OR_IPV4.exec(raw)
  if (localMatch && isValidHostOrIpv4(localMatch[1]!)) {
    return tryNormalizeHttpUrl(`http://${raw}`)
  }

  if (DOMAIN_WITH_TLD.test(raw)) return tryNormalizeHttpUrl(`https://${raw}`)
  return undefined
}

function comparePinnedAndRecency(left: Bookmark, right: Bookmark): number {
  const pinnedDiff = Number(right.pinnedAt !== undefined) - Number(left.pinnedAt !== undefined)
  if (pinnedDiff !== 0) return pinnedDiff
  return right.createdAt - left.createdAt || left.id.localeCompare(right.id)
}

/** 根据关键词或 `#标签` 检索收藏，按匹配优先级与固定状态排序。 */
export function matchBookmarks(
  bookmarks: Bookmark[],
  tags: Tag[],
  query: string,
  limit = MAX_BOOKMARK_SUGGESTIONS,
): Bookmark[] {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return []

  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name.toLocaleLowerCase()]))
  if (term.startsWith('#')) {
    const tagTerm = term.slice(1).trim()
    if (!tagTerm) return []
    return bookmarks
      .filter((bookmark) => bookmark.tagIds.some((tagId) => tagNames.get(tagId)?.includes(tagTerm)))
      .sort(comparePinnedAndRecency)
      .slice(0, limit)
  }

  return bookmarks
    .map((bookmark) => {
      const title = bookmark.title.toLocaleLowerCase()
      const url = bookmark.url.toLocaleLowerCase()
      let rank: number | undefined
      if (title === term) rank = 0
      else if (title.startsWith(term)) rank = 1
      else if (title.includes(term)) rank = 2
      else if (url.includes(term)) rank = 3
      else if (bookmark.tagIds.some((tagId) => tagNames.get(tagId)?.includes(term))) rank = 4
      return rank === undefined ? undefined : { bookmark, rank }
    })
    .filter((entry): entry is { bookmark: Bookmark; rank: number } => entry !== undefined)
    .sort((left, right) => left.rank - right.rank || comparePinnedAndRecency(left.bookmark, right.bookmark))
    .slice(0, limit)
    .map(({ bookmark }) => bookmark)
}

/** 生成混合搜索建议列表（网址直达、网页搜索、搜索引擎联想词、LinkDeck 收藏联想）。 */
export function buildSuggestions({
  query,
  engine,
  bookmarks,
  tags,
  remoteSuggestions = [],
}: {
  query: string
  engine: SearchEngine
  bookmarks: Bookmark[]
  tags: Tag[]
  remoteSuggestions?: string[]
}): SearchSuggestion[] {
  const trimmed = query.trim()
  if (!trimmed) return []

  const bookmarkItems: SearchSuggestion[] = matchBookmarks(bookmarks, tags, trimmed).map((bookmark) => ({
    kind: 'bookmark',
    id: `bookmark:${bookmark.id}`,
    bookmark,
  }))
  const webSearch: SearchSuggestion = {
    kind: 'web-search',
    id: `web-search:${typeof engine === 'string' ? engine : engine.id}`,
    query: trimmed,
    engine,
  }

  if (trimmed.startsWith('#')) return [...bookmarkItems, webSearch]

  const directUrl = resolveDirectUrl(trimmed)
  if (directUrl) {
    return [
      { kind: 'url', id: `url:${directUrl}`, url: directUrl, display: formatDisplayUrl(directUrl) },
      webSearch,
      ...bookmarkItems,
    ]
  }

  if (typeof engine !== 'string') return [webSearch, ...bookmarkItems]

  const seen = new Set<string>([trimmed.toLocaleLowerCase()])
  const remoteItems: SearchSuggestion[] = []
  for (const raw of remoteSuggestions) {
    const candidate = raw.trim()
    const key = candidate.toLocaleLowerCase()
    if (!candidate || seen.has(key)) continue
    seen.add(key)
    remoteItems.push({
      kind: 'web-suggestion',
      id: `web-suggestion:${engine}:${key}`,
      query: candidate,
      engine,
    })
    if (remoteItems.length >= MAX_REMOTE_SUGGESTIONS) break
  }

  return [webSearch, ...remoteItems, ...bookmarkItems]
}

export function engineLabel(engine: SearchEngine): string {
  if (typeof engine !== 'string') return engine.label
  return SEARCH_ENGINES.find((item) => item.id === engine)?.label ?? '默认引擎'
}

export function buildSearchUrl(engine: Exclude<SearchEngine, 'browser'>, query: string): string {
  const encoded = encodeURIComponent(query)
  if (typeof engine !== 'string') return engine.urlTemplate.replaceAll('%s', encoded)
  switch (engine) {
    case 'google':
      return `https://www.google.com/search?q=${encoded}`
    case 'bing':
      return `https://www.bing.com/search?q=${encoded}`
    case 'baidu':
      return `https://www.baidu.com/s?wd=${encoded}`
    case 'duckduckgo':
      return `https://duckduckgo.com/?q=${encoded}`
  }
}

export function buildSuggestUrl(engine: Exclude<SearchEngineId, 'browser'>, query: string): string {
  const encoded = encodeURIComponent(query)
  switch (engine) {
    case 'google':
      return `https://suggestqueries.google.com/complete/search?client=firefox&q=${encoded}`
    case 'bing':
      return `https://api.bing.com/osjson.aspx?query=${encoded}`
    case 'baidu':
      return `https://www.baidu.com/sugrec?prod=pc&wd=${encoded}`
    case 'duckduckgo':
      return `https://duckduckgo.com/ac/?q=${encoded}&type=list`
  }
}

function parseSuggestResponse(engine: Exclude<SearchEngineId, 'browser'>, payload: unknown): string[] {
  if (engine === 'baidu') {
    if (!payload || typeof payload !== 'object' || !('g' in payload)) return []
    const items = (payload as { g?: unknown }).g
    if (!Array.isArray(items)) return []
    return items
      .map((entry) => (entry && typeof entry === 'object' && 'q' in entry && typeof entry.q === 'string' ? entry.q : ''))
      .filter(Boolean)
  }
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return []
  return payload[1].filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

/** 获取所选搜索引擎的远程搜索建议；`#标签`、直接网址或网络异常时静默返回空列表。 */
export async function fetchSearchSuggestions(
  query: string,
  engine: SearchEngineId,
  signal?: AbortSignal,
): Promise<string[]> {
  const trimmed = query.trim()
  if (!trimmed || trimmed.startsWith('#') || resolveDirectUrl(trimmed) || typeof fetch !== 'function') {
    return []
  }

  const targetEngine = engine === 'browser' ? 'google' : engine
  try {
    const response = await fetch(buildSuggestUrl(targetEngine, trimmed), { signal })
    if (!response.ok) return []
    const payload: unknown = await response.json()
    return parseSuggestResponse(targetEngine, payload).slice(0, MAX_REMOTE_SUGGESTIONS)
  } catch {
    return []
  }
}

/** 在当前标签页或后台新标签页打开目标网址。 */
export async function openDestinationUrl(url: string, background = false): Promise<void> {
  if (background) {
    await openBookmark(url, true)
    return
  }
  if (typeof chrome !== 'undefined' && chrome.tabs?.update) {
    await chrome.tabs.update({ url })
    return
  }
  window.location.assign(url)
}

/** 执行网页搜索；`browser` 模式使用浏览器默认搜索引擎。 */
export async function runWebSearch(query: string, engine: SearchEngine, background = false): Promise<void> {
  if (engine === 'browser' && typeof chrome !== 'undefined' && chrome.search?.query) {
    if (background) {
      const { id: tabId } = await chrome.tabs.create({ active: false, url: 'about:blank' })
      if (tabId === undefined) throw new Error('无法打开后台搜索标签页。')
      try {
        await chrome.search.query({ text: query, tabId })
      } catch (error) {
        await chrome.tabs.remove(tabId).catch(() => {})
        throw error
      }
    } else {
      await chrome.search.query({ text: query, disposition: 'CURRENT_TAB' })
    }
    return
  }
  const targetEngine = engine === 'browser' ? 'google' : engine
  await openDestinationUrl(buildSearchUrl(targetEngine, query), background)
}
