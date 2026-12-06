import { normalizeBingWallpaper } from './bingWallpaper'
import { UserFacingError } from '@linkdeck/shared'
import { normalizeSourceWallpaper } from './wallpaperSources'
import {
  ALLOWED_WALLPAPER_TYPES,
  BACKGROUND_PRESETS,
  DEFAULT_NEW_TAB_BACKGROUND,
  MAX_WALLPAPER_FILE_BYTES,
  SEARCH_ENGINES,
  STORAGE_KEYS,
  type BackgroundPreset,
  type CustomSearchEngine,
  type NewTabBackground,
  type SearchEngineId,
  type SearchEnginePreference,
} from './types'

const VALID_ENGINES = new Set<string>(SEARCH_ENGINES.map((item) => item.id))
const VALID_PRESETS = new Set<string>(BACKGROUND_PRESETS.map((item) => item.id))
const CUSTOM_DATA_URL_PATTERN = /^data:image\/(?:jpeg|png|webp|avif);base64,[a-zA-Z0-9+/=]+$/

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

export function normalizeCustomSearchEngine(value: unknown): CustomSearchEngine | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { id, label, urlTemplate } = value as Partial<CustomSearchEngine>
  if (typeof id !== 'string' || !id.startsWith('custom:') || id === 'custom:') return undefined
  if (typeof label !== 'string' || !label.trim() || typeof urlTemplate !== 'string') return undefined

  const template = urlTemplate.trim()
  // The query can fill the path, query string, or fragment, while the server stays fixed.
  if (!/^https?:\/\/[^/?#\\]+[/?#]/i.test(template) || !template.includes('%s') || /\s|\\/.test(template)) return undefined
  if (!URL.canParse(template)) return undefined
  const url = new URL(template)
  if (url.username || url.password) return undefined

  return { id, label: label.trim(), urlTemplate: template }
}

export function normalizeSearchEngine(value: unknown): SearchEnginePreference {
  if (typeof value === 'string' && VALID_ENGINES.has(value)) return value as SearchEngineId
  if (!value || typeof value !== 'object') return 'browser'
  const { selected, customEngines } = value as { selected?: unknown; customEngines?: unknown }
  const engines = new Map<CustomSearchEngine['id'], CustomSearchEngine>()
  if (Array.isArray(customEngines)) {
    for (const item of customEngines) {
      const engine = normalizeCustomSearchEngine(item)
      if (engine) engines.set(engine.id, engine)
    }
  }
  const builtin = typeof selected === 'string' && VALID_ENGINES.has(selected) ? selected as SearchEngineId : 'browser'
  if (!engines.size) return builtin
  return {
    selected: engines.get(selected as CustomSearchEngine['id'])?.id ?? builtin,
    customEngines: [...engines.values()],
  }
}

export function normalizeNewTabBackground(value: unknown): NewTabBackground {
  if (!value || typeof value !== 'object') return DEFAULT_NEW_TAB_BACKGROUND
  const candidate = value as Partial<NewTabBackground>
  if (candidate.kind === 'preset' && typeof candidate.preset === 'string' && VALID_PRESETS.has(candidate.preset)) {
    return { kind: 'preset', preset: candidate.preset as BackgroundPreset }
  }
  if (candidate.kind === 'custom' && typeof candidate.imageDataUrl === 'string' && CUSTOM_DATA_URL_PATTERN.test(candidate.imageDataUrl)) {
    return { kind: 'custom', imageDataUrl: candidate.imageDataUrl }
  }
  if (candidate.kind === 'fixed-bing') {
    const wallpaper = normalizeBingWallpaper(candidate.wallpaper)
    if (wallpaper) return { kind: 'fixed-bing', wallpaper }
  }
  if (candidate.kind === 'fixed-wallpaper') {
    const wallpaper = normalizeSourceWallpaper(candidate.wallpaper)
    if (wallpaper) return { kind: 'fixed-wallpaper', wallpaper }
  }
  if (candidate.kind === 'bing') {
    return { kind: 'bing' }
  }
  return DEFAULT_NEW_TAB_BACKGROUND
}

/** 读取新标签页搜索引擎偏好。 */
export async function getSearchEngine(): Promise<SearchEnginePreference> {
  if (hasChromeLocalStorage()) {
    const values = await chrome.storage.local.get(STORAGE_KEYS.searchEngine)
    return normalizeSearchEngine(values[STORAGE_KEYS.searchEngine])
  }
  const stored = window.localStorage.getItem(STORAGE_KEYS.searchEngine)
  return normalizeSearchEngine(stored?.startsWith('{') ? parseStoredJson(stored) : stored)
}

/** 保存新标签页搜索引擎偏好。 */
export async function setSearchEngine(engine: SearchEnginePreference): Promise<void> {
  const normalized = normalizeSearchEngine(engine)
  if (hasChromeLocalStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEYS.searchEngine]: normalized })
    return
  }
  window.localStorage.setItem(STORAGE_KEYS.searchEngine, typeof normalized === 'string' ? normalized : JSON.stringify(normalized))
}

export function subscribeSearchEngine(onChange: (engine: SearchEnginePreference) => void): () => void {
  if (!hasChromeLocalStorage() || !chrome.storage.onChanged) return () => undefined
  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !(STORAGE_KEYS.searchEngine in changes)) return
    onChange(normalizeSearchEngine(changes[STORAGE_KEYS.searchEngine]?.newValue))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

/** 读取新标签页背景设置。 */
export async function getNewTabBackground(): Promise<NewTabBackground> {
  if (hasChromeLocalStorage()) {
    const values = await chrome.storage.local.get(STORAGE_KEYS.background)
    return normalizeNewTabBackground(values[STORAGE_KEYS.background])
  }
  return normalizeNewTabBackground(parseStoredJson(window.localStorage.getItem(STORAGE_KEYS.background)))
}

/** 保存新标签页背景设置。 */
export async function setNewTabBackground(background: NewTabBackground): Promise<void> {
  const normalized = normalizeNewTabBackground(background)
  if (hasChromeLocalStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEYS.background]: normalized })
    return
  }
  try {
    window.localStorage.setItem(STORAGE_KEYS.background, JSON.stringify(normalized))
  } catch {
    throw new UserFacingError('浏览器本地存储空间不足，请选择更小的壁纸图片。')
  }
}

export function subscribeNewTabBackground(onChange: (background: NewTabBackground) => void): () => void {
  if (!hasChromeLocalStorage() || !chrome.storage.onChanged) return () => undefined
  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !(STORAGE_KEYS.background in changes)) return
    onChange(normalizeNewTabBackground(changes[STORAGE_KEYS.background]?.newValue))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

/** 读取并校验用户选择的本地壁纸图片，不上传到网络。 */
export async function readWallpaperFile(file: File): Promise<string> {
  if (!ALLOWED_WALLPAPER_TYPES.includes(file.type as (typeof ALLOWED_WALLPAPER_TYPES)[number])) {
    throw new UserFacingError('仅支持 JPG、PNG、WebP 或 AVIF 格式的图片。')
  }
  if (file.size > MAX_WALLPAPER_FILE_BYTES) {
    throw new UserFacingError('壁纸图片不能超过 4 MB，请选择更小的图片。')
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string' && CUSTOM_DATA_URL_PATTERN.test(reader.result)) {
        resolve(reader.result)
        return
      }
      reject(new UserFacingError('无法读取该图片，请重新选择。'))
    })
    reader.addEventListener('error', () => reject(new UserFacingError('无法读取该图片，请重新选择。')))
    reader.readAsDataURL(file)
  })
}
