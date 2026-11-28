import { UserFacingError } from '@linkdeck/shared'
import { STORAGE_KEYS, type BingWallpaper } from './types'

export const BING_WALLPAPER_MAX_INDEX = 8

export function buildBingWallpaperApiUrl(index = 0): string {
  const safeIndex = Math.max(0, Math.min(BING_WALLPAPER_MAX_INDEX - 1, Math.floor(index)))
  return `https://www.bing.com/HPImageArchive.aspx?format=js&idx=${safeIndex}&n=1&mkt=zh-CN`
}

export const BING_WALLPAPER_API_URL = buildBingWallpaperApiUrl(0)

const BING_ORIGIN = 'https://www.bing.com'
const ALLOWED_BING_HOSTS = new Set(['www.bing.com', 'cn.bing.com'])
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function hasChromeLocalStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local)
}

function parseStoredJson(value: string | null): unknown {
  if (!value) return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

export function getLocalDateKey(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function resolveBingUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  try {
    const parsed = trimmed.startsWith('/') ? new URL(trimmed, BING_ORIGIN) : new URL(trimmed)
    if (parsed.protocol !== 'https:' || !ALLOWED_BING_HOSTS.has(parsed.hostname)) return undefined
    return parsed.toString()
  } catch {
    return undefined
  }
}

export function normalizeBingWallpaper(value: unknown): BingWallpaper | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<BingWallpaper>
  if (typeof candidate.date !== 'string' || !DATE_KEY_PATTERN.test(candidate.date)) return null
  const imageUrl = resolveBingUrl(candidate.imageUrl)
  if (!imageUrl) return null
  const title = typeof candidate.title === 'string' ? candidate.title.trim() : ''
  const copyright = typeof candidate.copyright === 'string' ? candidate.copyright.trim() : ''
  const copyrightLink = resolveBingUrl(candidate.copyrightLink)
  const fetchedAt = typeof candidate.fetchedAt === 'number' && Number.isFinite(candidate.fetchedAt) ? candidate.fetchedAt : 0
  const index = typeof candidate.index === 'number' && Number.isInteger(candidate.index) && candidate.index >= 0 && candidate.index < BING_WALLPAPER_MAX_INDEX
    ? candidate.index
    : 0
  return {
    date: candidate.date,
    index,
    imageUrl,
    title,
    copyright,
    ...(copyrightLink ? { copyrightLink } : {}),
    fetchedAt,
  }
}

/** 读取本地缓存的 Bing 每日壁纸元数据。 */
export async function getCachedBingWallpaper(): Promise<BingWallpaper | null> {
  if (hasChromeLocalStorage()) {
    const values = await chrome.storage.local.get(STORAGE_KEYS.bingWallpaper)
    return normalizeBingWallpaper(values[STORAGE_KEYS.bingWallpaper])
  }
  return normalizeBingWallpaper(parseStoredJson(window.localStorage.getItem(STORAGE_KEYS.bingWallpaper)))
}

async function saveCachedBingWallpaper(wallpaper: BingWallpaper): Promise<void> {
  if (hasChromeLocalStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEYS.bingWallpaper]: wallpaper })
    return
  }
  window.localStorage.setItem(STORAGE_KEYS.bingWallpaper, JSON.stringify(wallpaper))
}

export function subscribeBingWallpaper(onChange: (wallpaper: BingWallpaper | null) => void): () => void {
  if (!hasChromeLocalStorage() || !chrome.storage.onChanged) return () => undefined
  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !(STORAGE_KEYS.bingWallpaper in changes)) return
    onChange(normalizeBingWallpaper(changes[STORAGE_KEYS.bingWallpaper]?.newValue))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

/** 请求 Bing 每日壁纸接口并校验响应；`index` 取值 0~7 对应最近 8 天壁纸。 */
export async function fetchBingWallpaper(signal?: AbortSignal, now = new Date(), index = 0): Promise<BingWallpaper> {
  if (typeof fetch !== 'function') {
    throw new UserFacingError('当前环境不支持获取 Bing 每日壁纸。')
  }

  const safeIndex = Math.max(0, Math.min(BING_WALLPAPER_MAX_INDEX - 1, Math.floor(index)))
  let response: Response
  try {
    response = await fetch(buildBingWallpaperApiUrl(safeIndex), { signal })
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') throw caught
    throw new UserFacingError('暂时无法获取 Bing 每日壁纸，请检查网络后重试。')
  }

  if (!response.ok) {
    throw new UserFacingError('暂时无法获取 Bing 每日壁纸，请稍后重试。')
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new UserFacingError('Bing 每日壁纸数据异常，请稍后重试。')
  }

  const images = payload && typeof payload === 'object' && 'images' in payload
    ? (payload as { images?: unknown }).images
    : undefined
  const first = Array.isArray(images) ? images[0] : undefined
  const record = first && typeof first === 'object' ? (first as Record<string, unknown>) : undefined
  const imageUrl = resolveBingUrl(record?.url)
  if (!imageUrl) {
    throw new UserFacingError('Bing 每日壁纸数据异常，请稍后重试。')
  }

  const copyrightLink = resolveBingUrl(record?.copyrightlink)
  return {
    date: getLocalDateKey(now),
    index: safeIndex,
    imageUrl,
    title: typeof record?.title === 'string' ? record.title.trim() : '',
    copyright: typeof record?.copyright === 'string' ? record.copyright.trim() : '',
    ...(copyrightLink ? { copyrightLink } : {}),
    fetchedAt: now.getTime(),
  }
}

/**
 * 加载今日 Bing 壁纸：当天已缓存时直接复用；跨天、强制刷新或指定 `index` 时拉取最新壁纸并缓存。
 * 静默更新失败且本地存在旧缓存时回退返回旧缓存。
 */
export async function loadBingWallpaper(options?: {
  force?: boolean
  index?: number
  signal?: AbortSignal
  now?: Date
}): Promise<BingWallpaper> {
  const now = options?.now ?? new Date()
  const today = getLocalDateKey(now)
  const cached = await getCachedBingWallpaper()
  if (!options?.force && options?.index === undefined && cached && cached.date === today) {
    return cached
  }

  try {
    const fresh = await fetchBingWallpaper(options?.signal, now, options?.index ?? 0)
    await saveCachedBingWallpaper(fresh)
    return fresh
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') throw caught
    if (!options?.force && options?.index === undefined && cached) return cached
    throw caught
  }
}
