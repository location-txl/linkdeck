import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleTabGroupNavigation, registerTabGroupService } from './service'
import { setTabGroupSettings } from './preferences'
import { LINK_GROUP_GESTURE, LINK_GROUP_ORIGINS } from './types'
import {
  installChromeMock,
  navigationTargetListeners,
  runtimeOnMessageListeners,
  scriptingExecuteScript,
  scriptingRegisterContentScripts,
  scriptingUnregisterContentScripts,
  setTabs,
  tabGroupsUpdate,
  tabsGet,
  tabsGroup,
  tabsOnCreatedListeners,
} from '@linkdeck/test-utils'

async function emitCreated(tab: Partial<chrome.tabs.Tab>) {
  for (const listener of tabsOnCreatedListeners) listener(tab)
  for (let index = 0; index < 5; index += 1) await Promise.resolve()
}

/** 模拟真实 Chrome：tabsGroup 分配组号并更新标签页归属，供后续 chrome.tabs.get 读到。 */
function useRealisticGrouping(
  tabs: Array<{ id: number; windowId: number; groupId: number; title: string; url: string }>,
) {
  setTabs(tabs)
  let nextGroupId = 77
  tabsGroup.mockImplementation(async ({ tabIds, groupId }: { tabIds: number[]; groupId?: number }) => {
    const resolved = groupId ?? nextGroupId++
    for (const tab of tabs) {
      if (tabIds.includes(tab.id)) tab.groupId = resolved
    }
    setTabs(tabs)
    return resolved
  })
}

describe('tab group service', () => {
  beforeEach(async () => {
    installChromeMock()
    await chrome.permissions.request({ origins: LINK_GROUP_ORIGINS })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('creates a group from the opener and names it with the opener title', async () => {
    setTabs([
      { id: 10, windowId: 3, title: '来源页面' },
      { id: 11, windowId: 3, groupId: -1 },
    ])
    await setTabGroupSettings({ enabled: true })
    tabsGroup.mockResolvedValueOnce(77)

    await handleTabGroupNavigation(11, 10, true)

    expect(tabsGroup).toHaveBeenCalledWith({ tabIds: [10, 11], createProperties: { windowId: 3 } })
    expect(tabGroupsUpdate).toHaveBeenCalledWith(77, { title: '来源页面' })
  })

  it('joins the opener group without renaming it', async () => {
    setTabs([
      { id: 10, windowId: 3, groupId: 55, title: '来源页面' },
      { id: 11, windowId: 3, groupId: -1 },
    ])
    await setTabGroupSettings({ enabled: true })

    await handleTabGroupNavigation(11, 10, false)

    expect(tabsGroup).toHaveBeenCalledWith({ tabIds: [11], groupId: 55 })
    expect(tabGroupsUpdate).not.toHaveBeenCalled()
  })

  it('leaves a regular link outside of a group when its opener is ungrouped', async () => {
    setTabs([{ id: 10, windowId: 3 }, { id: 11, windowId: 3 }])
    await setTabGroupSettings({ enabled: true })

    await handleTabGroupNavigation(11, 10, false)

    expect(tabsGroup).not.toHaveBeenCalled()
  })

  it('injects the gesture script into all frames of already-open tabs', async () => {
    setTabs([{ id: 10, url: 'https://source.example.com/' }])
    await setTabGroupSettings({ enabled: true })
    registerTabGroupService()

    await vi.waitFor(() => expect(scriptingExecuteScript).toHaveBeenCalledExactlyOnceWith({
      target: { tabId: 10, allFrames: true },
      files: ['assets/tab-group-gesture.js'],
    }))
  })

  it('removes the gesture script and stops creating groups when access is revoked', async () => {
    setTabs([{ id: 10, windowId: 3 }, { id: 11, windowId: 3 }])
    await setTabGroupSettings({ enabled: true })
    registerTabGroupService()
    await vi.waitFor(() => expect(scriptingRegisterContentScripts).toHaveBeenCalledOnce())

    await chrome.permissions.remove({ origins: LINK_GROUP_ORIGINS })
    await vi.waitFor(() => expect(scriptingUnregisterContentScripts).toHaveBeenCalledOnce())
    await handleTabGroupNavigation(11, 10, true)

    expect(tabsGroup).not.toHaveBeenCalled()
  })

  it('skips naming when the opener has no title', async () => {
    setTabs([
      { id: 10, windowId: 3, title: '' },
      { id: 11, windowId: 3, groupId: -1 },
    ])
    await setTabGroupSettings({ enabled: true })
    tabsGroup.mockResolvedValueOnce(77)

    await handleTabGroupNavigation(11, 10, true)

    expect(tabsGroup).toHaveBeenCalledWith({ tabIds: [10, 11], createProperties: { windowId: 3 } })
    expect(tabGroupsUpdate).not.toHaveBeenCalled()
  })

  it('does nothing while the feature is disabled', async () => {
    setTabs([
      { id: 10, windowId: 3, title: '来源页面' },
      { id: 11, windowId: 3, groupId: -1 },
    ])

    await handleTabGroupNavigation(11, 10, true)

    expect(tabsGroup).not.toHaveBeenCalled()
  })

  it.each([
    ['新标签页已在组内', { id: 10, windowId: 3 }, { id: 11, windowId: 3, groupId: 5 }],
    ['跨窗口打开', { id: 10, windowId: 3 }, { id: 11, windowId: 9 }],
    ['来源是固定标签页', { id: 10, windowId: 3, pinned: true }, { id: 11, windowId: 3 }],
  ])('ignores a new tab when %s', async (_label, source, target) => {
    setTabs([source, target])
    await setTabGroupSettings({ enabled: true })

    await handleTabGroupNavigation(target.id, source.id, true)

    expect(tabsGroup).not.toHaveBeenCalled()
  })

  it('serializes concurrent child tabs into one group', async () => {
    const tabs = [
      { id: 10, windowId: 3, groupId: -1, title: '来源页面', url: 'https://source.example.com' },
      { id: 11, windowId: 3, groupId: -1, title: '子页面 1', url: 'https://child1.example.com' },
      { id: 12, windowId: 3, groupId: -1, title: '子页面 2', url: 'https://child2.example.com' },
    ]
    useRealisticGrouping(tabs)
    await setTabGroupSettings({ enabled: true })

    const first = handleTabGroupNavigation(11, 10, true)
    const second = handleTabGroupNavigation(12, 10, true)
    await Promise.all([first, second])

    expect(tabsGroup).toHaveBeenNthCalledWith(1, { tabIds: [10, 11], createProperties: { windowId: 3 } })
    expect(tabsGroup).toHaveBeenNthCalledWith(2, { tabIds: [12], groupId: 77 })
    expect(tabs.map((tab) => tab.groupId)).toEqual([77, 77, 77])
  })

  it('serializes chained openers into one group', async () => {
    const tabs = [
      { id: 10, windowId: 3, groupId: -1, title: '页面 A', url: 'https://a.example.com' },
      { id: 11, windowId: 3, groupId: -1, title: '页面 B', url: 'https://b.example.com' },
      { id: 12, windowId: 3, groupId: -1, title: '页面 C', url: 'https://c.example.com' },
    ]
    useRealisticGrouping(tabs)
    await setTabGroupSettings({ enabled: true })

    const first = handleTabGroupNavigation(11, 10, true)
    const second = handleTabGroupNavigation(12, 11, true)
    await Promise.all([first, second])

    expect(tabsGroup).toHaveBeenNthCalledWith(1, { tabIds: [10, 11], createProperties: { windowId: 3 } })
    expect(tabsGroup).toHaveBeenNthCalledWith(2, { tabIds: [12], groupId: 77 })
    expect(tabs.map((tab) => tab.groupId)).toEqual([77, 77, 77])
  })

  it('continues processing when a source tab is gone', async () => {
    setTabs([
      { id: 10, windowId: 3 },
      { id: 11, windowId: 3 },
      { id: 12, windowId: 3 },
    ])
    await setTabGroupSettings({ enabled: true })
    tabsGet.mockResolvedValueOnce({ id: 11, windowId: 3 })
    tabsGet.mockRejectedValueOnce(new Error('No tab with id: 9'))

    const failed = handleTabGroupNavigation(11, 9, true)
    const next = handleTabGroupNavigation(12, 10, true)

    await expect(failed).rejects.toThrow('No tab with id: 9')
    await next
    expect(tabsGroup).toHaveBeenCalledExactlyOnceWith({ tabIds: [10, 12], createProperties: { windowId: 3 } })
  })

  it('ignores the browser new-tab event even when it has an opener', async () => {
    setTabs([{ id: 10, windowId: 3 }, { id: 11, windowId: 3 }])
    await setTabGroupSettings({ enabled: true })
    registerTabGroupService()

    await emitCreated({
      id: 11, windowId: 3, groupId: -1, openerTabId: 10, active: true, pendingUrl: 'chrome://newtab/',
    })
    expect(tabsGroup).not.toHaveBeenCalled()
  })

  it.each([
    { order: 'click first', delay: 100, grouped: true },
    { order: 'navigation first', delay: 100, grouped: true },
    { order: 'click first', delay: 501, grouped: false },
    { order: 'navigation first', delay: 501, grouped: false },
  ])('matches by worker receipt time ($order, $delay ms apart)', async ({ order, delay, grouped }) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    setTabs([{ id: 10, windowId: 3 }, { id: 12, windowId: 3 }])
    await setTabGroupSettings({ enabled: true })
    registerTabGroupService()

    expect(navigationTargetListeners).toHaveLength(1)
    expect(runtimeOnMessageListeners).toHaveLength(1)
    const url = 'https://target.example.com/'
    const navigate = () => {
      for (const listener of navigationTargetListeners) {
        listener({ sourceTabId: 10, tabId: 12, sourceFrameId: 2, sourceProcessId: 1, timeStamp: Date.now() - 60_000, url })
      }
    }
    const click = () => {
      for (const listener of runtimeOnMessageListeners) {
        // 保留旧版消息中的时间，验证它即使存在也不参与匹配。
        listener({ type: LINK_GROUP_GESTURE, url, time: Date.now() }, { tab: { id: 10 } as chrome.tabs.Tab, frameId: 2 }, () => undefined)
      }
    }
    const [first, second] = order === 'click first' ? [click, navigate] : [navigate, click]
    first()
    await vi.advanceTimersByTimeAsync(delay)
    second()
    await vi.runAllTimersAsync()

    if (grouped) {
      expect(tabsGroup).toHaveBeenCalledExactlyOnceWith({ tabIds: [10, 12], createProperties: { windowId: 3 } })
    } else {
      expect(tabsGroup).not.toHaveBeenCalled()
    }
  })
})
