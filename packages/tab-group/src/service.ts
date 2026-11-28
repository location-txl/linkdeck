import { getTabGroupSettings } from './preferences'
import { registerTabGroupGestureScript } from './gesture-registration'
import { LINK_GROUP_GESTURE, LINK_GROUP_ORIGINS } from './types'

/** Chrome 用 -1 表示标签页尚未加入任何标签组。 */
const TAB_GROUP_ID_NONE = -1

// 导航事件按接收顺序处理，后续事件会读取前一次成组后的状态。
let pending = Promise.resolve()

function isGrouped(groupId: number | undefined): boolean {
  return groupId !== undefined && groupId !== TAB_GROUP_ID_NONE
}

/**
 * 将页面发起的导航所打开的标签页和来源页归入同一标签组。
 *
 * 来源已在组内时直接加入该组；快捷点击可用来源页面标题新建组。
 * 来源不存在、跨窗口、固定或已关闭等情况放弃本次成组，不影响新标签页本身。
 */
export function handleTabGroupNavigation(tabId: number, sourceTabId: number, gesture: boolean | Promise<boolean>): Promise<void> {
  const run = pending.then(() => groupWithSource(tabId, sourceTabId, gesture))
  // 来源或目标标签页可能已关闭，放弃本次操作后继续处理队列。
  pending = run.catch(() => undefined)
  return run
}

async function groupWithSource(tabId: number, sourceTabId: number, gesture: boolean | Promise<boolean>): Promise<void> {
  const settings = await getTabGroupSettings()
  if (!settings.enabled) return
  const tab = await chrome.tabs.get(tabId)
  if (isGrouped(tab.groupId)) return

  const source = await chrome.tabs.get(sourceTabId)
  if (source.windowId !== tab.windowId || source.pinned) return

  if (isGrouped(source.groupId)) {
    await chrome.tabs.group({ tabIds: [tabId], groupId: source.groupId })
    return
  }
  if (!await gesture || !await chrome.permissions.contains({ origins: LINK_GROUP_ORIGINS })) return
  const groupId = await chrome.tabs.group({ tabIds: [sourceTabId, tabId], createProperties: { windowId: tab.windowId } })
  const title = source.title?.trim()
  if (title) await chrome.tabGroups.update(groupId, { title })
}

const GESTURE_WINDOW_MS = 500

export function registerTabGroupService(): void {
  if (typeof chrome === 'undefined' || !chrome.webNavigation) return
  registerTabGroupGestureScript()
  const gestures = new Set<{ key: string; time: number }>()
  const navigations = new Set<{ key: string; time: number; resolve: (matched: boolean) => void }>()
  const matches = (click: { key: string; time: number }, navigation: { key: string; time: number }) =>
    click.key === navigation.key && click.time <= navigation.time && navigation.time - click.time <= GESTURE_WINDOW_MS

  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    const data = message as { type?: unknown; url?: unknown; time?: unknown } | null
    if (data?.type !== LINK_GROUP_GESTURE || typeof data.url !== 'string' || typeof data.time !== 'number' ||
      sender.tab?.id === undefined || sender.frameId === undefined) return
    const click = { key: `${sender.tab.id}:${sender.frameId}:${data.url}`, time: data.time }
    for (const navigation of navigations) {
      if (!matches(click, navigation)) continue
      navigation.resolve(true)
      navigations.delete(navigation)
      return
    }
    gestures.add(click)
    setTimeout(() => gestures.delete(click), GESTURE_WINDOW_MS)
  })

  // 浏览器的「新建标签页」也可能带 openerTabId，只有页面导航才触发成组。
  chrome.webNavigation.onCreatedNavigationTarget.addListener(({ tabId, sourceTabId, sourceFrameId, url, timeStamp }) => {
    const key = `${sourceTabId}:${sourceFrameId}:${url}`
    // 导航和页面消息从不同路径送达后台，先收到任一方时等另一方。
    const gesture = new Promise<boolean>((resolve) => {
      const navigation = { key, time: timeStamp, resolve }
      for (const click of gestures) {
        if (!matches(click, navigation)) continue
        gestures.delete(click)
        resolve(true)
        return
      }
      navigations.add(navigation)
      setTimeout(() => {
        navigations.delete(navigation)
        resolve(false)
      }, GESTURE_WINDOW_MS)
    })
    void handleTabGroupNavigation(tabId, sourceTabId, gesture)
  })
}
