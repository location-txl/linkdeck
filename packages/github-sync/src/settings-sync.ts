import { STORAGE_KEYS as bookmarkKeys } from '@linkdeck/bookmarks'
import { normalizeTagClickMode } from '@linkdeck/bookmarks/preferences'
import { SITE_BOOKMARK_KEY, normalizeSiteBookmarkSettings } from '@linkdeck/bookmarks/site-bookmark-preferences'
import { X_BOOKMARK_KEY } from '@linkdeck/bookmarks/x-bookmark-preferences'
import { STORAGE_KEYS as newTabKeys } from '@linkdeck/new-tab'
import { normalizeNewTabBackground, normalizeSearchEngine } from '@linkdeck/new-tab/preferences'
import { STORAGE_KEYS as navigationKeys } from '@linkdeck/same-tab-navigation'
import { normalizeSameTabSettings } from '@linkdeck/same-tab-navigation/rules'
import { UserFacingError } from '@linkdeck/shared'
import { STORAGE_KEYS as closeKeys } from '@linkdeck/tab-auto-close'
import { normalizeAutoCloseSettings } from '@linkdeck/tab-auto-close/preferences'
import { STORAGE_KEYS as groupKeys } from '@linkdeck/tab-group'
import { normalizeTabGroupSettings } from '@linkdeck/tab-group/preferences'
import { readRepositoryText, writeRepositoryText } from './repository-api'
import type { ConflictChoice, RepositoryCredentials } from './types'

const fileName = 'linkdeck-settings.json'
const settings = {
  [bookmarkKeys.tagClickMode]: normalizeTagClickMode,
  [SITE_BOOKMARK_KEY]: normalizeSiteBookmarkSettings,
  [X_BOOKMARK_KEY]: (value: unknown) => value === true,
  [newTabKeys.searchEngine]: normalizeSearchEngine,
  [newTabKeys.background]: normalizeNewTabBackground,
  [navigationKeys.sameTabSettings]: normalizeSameTabSettings,
  [closeKeys.autoCloseSettings]: normalizeAutoCloseSettings,
  [groupKeys.tabGroupSettings]: normalizeTabGroupSettings,
}
const keys = Object.keys(settings) as (keyof typeof settings)[]
export type SettingsSnapshot = Record<string, unknown>
export type SettingsConflict = { sha: string; local: SettingsSnapshot; count: number }

export function hasSettingsChange(changes: Record<string, chrome.storage.StorageChange>) {
  return keys.some((key) => key in changes)
}

function equal(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown) => JSON.stringify(value, (_key, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
  })
  return canonical(left) === canonical(right)
}

function isLocalBackground(value: unknown) {
  const { kind } = normalizeNewTabBackground(value)
  return kind === 'custom' || kind === 'fixed-bing' || kind === 'fixed-wallpaper'
}

function portableSnapshot(values: SettingsSnapshot): SettingsSnapshot {
  const snapshot: SettingsSnapshot = {}
  for (const key of keys) {
    if (values[key] === undefined) continue
    const value = settings[key](values[key])
    if (key === newTabKeys.background && isLocalBackground(value)) continue
    if (value !== undefined) snapshot[key] = value
  }
  return snapshot
}

function parseSettings(json: string): SettingsSnapshot {
  const invalid = new UserFacingError('仓库中的 linkdeck-settings.json 格式无效或版本不受支持。')
  let file
  try {
    file = JSON.parse(json)
  } catch {
    throw invalid
  }
  if (file?.version !== 1 || !file.settings || typeof file.settings !== 'object' || Array.isArray(file.settings)) throw invalid
  const snapshot = portableSnapshot(file.settings)
  if (!equal(snapshot, file.settings)) throw invalid
  return snapshot
}

export async function syncSettings(
  credentials: RepositoryCredentials,
  baseline?: SettingsSnapshot,
  resolution?: { conflict: SettingsConflict; choice: ConflictChoice },
): Promise<{ baseline: SettingsSnapshot } | { conflict: SettingsConflict }> {
  const file = await readRepositoryText(credentials, fileName)
  const remote = file ? parseSettings(file.json) : {}
  const stored = await chrome.storage.local.get(keys)
  const local = portableSnapshot(stored)
  // 自定义图片由当前设备管理，其他设备仍可共享自己的背景选择。
  const custom = isLocalBackground(stored[newTabKeys.background])
  if (custom && remote[newTabKeys.background] !== undefined) local[newTabKeys.background] = remote[newTabKeys.background]
  const choice = resolution && resolution.conflict.sha === file?.sha && equal(resolution.conflict.local, local)
    ? resolution.choice
    : undefined
  const merged: SettingsSnapshot = {}
  let conflicts = 0
  for (const key of keys) {
    let value = local[key]
    if (file && !baseline) value = remote[key] ?? value
    if (file && baseline && !equal(remote[key], baseline[key])) {
      if (!equal(value, baseline[key]) && !equal(value, remote[key])) {
        conflicts++
        if (choice === 'remote') value = remote[key]
      } else {
        value = remote[key]
      }
    }
    if (value !== undefined) merged[key] = value
  }
  if (file && conflicts && !choice) return { conflict: { sha: file.sha, local, count: conflicts } }
  if (!file || !equal(remote, merged)) {
    await writeRepositoryText(credentials, fileName, JSON.stringify({ version: 1, settings: merged }, null, 2), file?.sha ?? null, 'Sync LinkDeck settings')
  }

  const latest = await chrome.storage.local.get(keys)
  const updates: SettingsSnapshot = {}
  const removed: string[] = []
  for (const key of keys) {
    if ((custom && key === newTabKeys.background) || equal(local[key], merged[key])) continue
    if (!equal(latest[key], stored[key])) throw new UserFacingError('同步期间本机设置已修改，请重新同步。')
    if (merged[key] === undefined) removed.push(key)
    else updates[key] = merged[key]
  }
  if (Object.keys(updates).length) await chrome.storage.local.set(updates)
  if (removed.length) await chrome.storage.local.remove(removed)
  return { baseline: merged }
}
