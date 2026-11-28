import { getTabGroupSettings } from './preferences'
import { LINK_GROUP_ORIGINS, STORAGE_KEYS } from './types'

const SCRIPT_ID = 'linkdeck-tab-group-gesture-v1'
const SCRIPT_FILE = 'assets/tab-group-gesture.js'

export function registerTabGroupGestureScript(): void {
  let pending = Promise.resolve()
  const refresh = () => {
    pending = pending.then(async () => {
      const enabled = (await getTabGroupSettings()).enabled &&
        await chrome.permissions.contains({ origins: LINK_GROUP_ORIGINS })
      const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })
      if (!enabled) {
        if (registered) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
        return
      }
      if (registered) return

      await chrome.scripting.registerContentScripts([{
        id: SCRIPT_ID,
        js: [SCRIPT_FILE],
        matches: LINK_GROUP_ORIGINS,
        allFrames: true,
        runAt: 'document_start',
      }])
      const tabs = await chrome.tabs.query({ url: LINK_GROUP_ORIGINS })
      await Promise.all(tabs.map(({ id }) => id === undefined ? undefined : chrome.scripting.executeScript({
        target: { tabId: id, allFrames: true },
        files: [SCRIPT_FILE],
      }).catch(() => undefined)))
    }).catch((error: unknown) => console.warn('更新链接标签组脚本失败', error))
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && STORAGE_KEYS.tabGroupSettings in changes) refresh()
  })
  chrome.permissions.onAdded.addListener(refresh)
  chrome.permissions.onRemoved.addListener(refresh)
  refresh()
}
