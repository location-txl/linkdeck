import type { Bookmark } from '@linkdeck/bookmarks'

export type SearchEngineId = 'browser' | 'google' | 'bing' | 'baidu' | 'duckduckgo'

export type CustomSearchEngine = {
  id: `custom:${string}`
  label: string
  urlTemplate: string
}

export type SearchEngine = SearchEngineId | CustomSearchEngine

export type SearchEnginePreference = SearchEngineId | {
  selected: SearchEngineId | CustomSearchEngine['id']
  customEngines: CustomSearchEngine[]
}

export type SearchEngineOption = {
  id: SearchEngineId
  label: string
  shortLabel: string
}

export const SEARCH_ENGINES: readonly SearchEngineOption[] = [
  { id: 'browser', label: '默认引擎', shortLabel: '默认' },
  { id: 'google', label: 'Google', shortLabel: 'Google' },
  { id: 'bing', label: 'Bing', shortLabel: 'Bing' },
  { id: 'baidu', label: '百度', shortLabel: '百度' },
  { id: 'duckduckgo', label: 'DuckDuckGo', shortLabel: 'DDG' },
]

export type BackgroundPreset = 'mesh-aurora' | 'mesh-warm' | 'solid'

export type BackgroundPresetOption = {
  id: BackgroundPreset
  label: string
  description: string
}

export const BACKGROUND_PRESETS: readonly BackgroundPresetOption[] = [
  { id: 'mesh-aurora', label: '晨雾极光', description: '轻透柔雾渐变，默认风格' },
  { id: 'mesh-warm', label: '暖沙晨曦', description: '柔和暖白与杏沙渐变' },
  { id: 'solid', label: '素雅留白', description: '纯净极简单色背景' },
]

export type NewTabBackground =
  | { kind: 'preset'; preset: BackgroundPreset }
  | { kind: 'custom'; imageDataUrl: string }
  | { kind: 'bing' }
  | { kind: 'fixed-bing'; wallpaper: BingWallpaper }
  | { kind: 'fixed-wallpaper'; wallpaper: SourceWallpaper }

export type UnsplashWallpaperId = 'mountain-lake' | 'sand-dunes' | 'misty-coast'

export type SourceWallpaper =
  | { source: 'unsplash'; id: UnsplashWallpaperId }
  | { source: 'wallhaven'; id: string; format: 'jpg' | 'png' }

export type BingWallpaper = {
  date: string
  index?: number
  imageUrl: string
  title: string
  copyright: string
  copyrightLink?: string
  fetchedAt: number
}

export const DEFAULT_NEW_TAB_BACKGROUND: Extract<NewTabBackground, { kind: 'preset' }> = {
  kind: 'preset',
  preset: 'mesh-aurora',
}

export const MAX_WALLPAPER_FILE_BYTES = 4 * 1024 * 1024

export const ALLOWED_WALLPAPER_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const

export const STORAGE_KEYS = {
  searchEngine: 'linkdeck:new-tab:search-engine',
  background: 'linkdeck:new-tab:background',
  bingWallpaper: 'linkdeck:new-tab:bing-wallpaper',
} as const

export type SearchSuggestion =
  | { kind: 'url'; id: string; url: string; display: string }
  | { kind: 'web-search'; id: string; query: string; engine: SearchEngine }
  | { kind: 'web-suggestion'; id: string; query: string; engine: SearchEngineId }
  | { kind: 'bookmark'; id: string; bookmark: Bookmark }
