function hasChromeTabs(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.tabs)
}

export async function openBookmark(url: string, background = false): Promise<void> {
  if (hasChromeTabs()) {
    await chrome.tabs.create({ url, active: !background })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

/** 让已打开的页面跟随后台同步或其他页面写入的设置。 */
export function subscribeLocalSetting(key: string, apply: (value: unknown) => void): () => void {
  const event = globalThis.chrome?.storage?.onChanged
  if (!event) return () => undefined
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && key in changes) apply(changes[key].newValue)
  }
  event.addListener(listener)
  return () => event.removeListener(listener)
}
