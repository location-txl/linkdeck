import { getTabGroupSettings } from './preferences'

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
 * 来源已在组内时直接加入该组；否则用来源标签页新建组，组名取来源页面标题。
 * 来源不存在、跨窗口、固定或已关闭等情况放弃本次成组，不影响新标签页本身。
 */
export function handleTabGroupNavigation(tabId: number, sourceTabId: number): Promise<void> {
  const run = pending.then(() => groupWithSource(tabId, sourceTabId))
  // 来源或目标标签页可能已关闭，放弃本次操作后继续处理队列。
  pending = run.catch(() => undefined)
  return run
}

async function groupWithSource(tabId: number, sourceTabId: number): Promise<void> {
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
  const groupId = await chrome.tabs.group({ tabIds: [sourceTabId, tabId], createProperties: { windowId: tab.windowId } })
  const title = source.title?.trim()
  if (title) await chrome.tabGroups.update(groupId, { title })
}

export function registerTabGroupService(): void {
  if (typeof chrome === 'undefined' || !chrome.webNavigation) return
  // 浏览器的「新建标签页」也可能带 openerTabId，只有页面导航才触发成组。
  chrome.webNavigation.onCreatedNavigationTarget.addListener(({ tabId, sourceTabId }) => {
    void handleTabGroupNavigation(tabId, sourceTabId)
  })
}
