import { normalizeTabGroupSettings } from './preferences'
import { LINK_GROUP_GESTURE, STORAGE_KEYS } from './types'

if (!(globalThis as Record<string, unknown>)[LINK_GROUP_GESTURE]) {
  (globalThis as Record<string, unknown>)[LINK_GROUP_GESTURE] = true
  const onMac = navigator.platform.startsWith('Mac')
  let enabled = true
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && STORAGE_KEYS.tabGroupSettings in changes) {
      enabled = normalizeTabGroupSettings(changes[STORAGE_KEYS.tabGroupSettings].newValue).enabled
    }
  })
  window.addEventListener('click', (event) => {
    if (!enabled || !event.isTrusted || event.button !== 0 || event.shiftKey || event.altKey) return
    if (onMac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return
    const link = event.composedPath().find((node): node is HTMLAnchorElement | HTMLAreaElement =>
      (node instanceof HTMLAnchorElement || node instanceof HTMLAreaElement) && node.hasAttribute('href'),
    )
    if (!link || !/^https?:/.test(link.href)) return
    void chrome.runtime.sendMessage({ type: LINK_GROUP_GESTURE, url: link.href, time: Date.now() }).catch(() => undefined)
  }, { capture: true, passive: true })
}
