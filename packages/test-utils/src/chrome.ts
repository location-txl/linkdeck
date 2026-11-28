import { vi } from 'vitest'
import { storageItemBytes } from '@linkdeck/shared'

type Store = Record<string, unknown>
type StorageChange = { oldValue?: unknown; newValue?: unknown }
type StorageListener = (changes: Record<string, StorageChange>, areaName: string) => void
type ActivatedListener = (activeInfo: { tabId: number; windowId: number }) => void
type UpdatedListener = (tabId: number, changeInfo: { url?: string }, tab: { active?: boolean; url?: string }) => void
type MockTab = { id?: number; active?: boolean; pinned?: boolean; audible?: boolean; incognito?: boolean; windowId?: number; openerTabId?: number; groupId?: number; title?: string; url?: string }
type CommandListener = (command: string, tab?: MockTab) => void
type CreatedListener = (tab: MockTab) => void
type RemovedListener = (tabId: number, removeInfo: { windowId: number; isWindowClosing: boolean }) => void
type AlarmListener = (alarm: { name: string; periodInMinutes?: number; scheduledTime: number }) => void

export const storageOnChangedListeners = new Set<StorageListener>()
let syncStore: Store = {}
let localStore: Store = {}
let sessionStore: Store = {}
let queriedTabs: MockTab[] | undefined
let alarmsStore: Record<string, { name: string; periodInMinutes?: number; scheduledTime: number }> = {}
let currentTab: MockTab = {
  id: 1,
  active: true,
  windowId: 1,
  title: 'Example',
  url: 'https://example.com/',
}

type RuntimeMessageListener = (message: unknown, sender: chrome.runtime.MessageSender, sendResponse: (response: unknown) => void) => boolean | undefined

export const runtimeOnMessageListeners = new Set<RuntimeMessageListener>()
export const runtimeOnStartupListeners = new Set<() => void>()
export const runtimeOnInstalledListeners = new Set<() => void>()

export const tabsCreate = vi.fn()
export const tabsQuery = vi.fn()
export const tabsGet = vi.fn()
export const tabsUpdate = vi.fn()
export const tabsRemove = vi.fn()
export const tabsGroup = vi.fn()
export const tabGroupsUpdate = vi.fn()
export const historySearch = vi.fn()
export const scriptingExecuteScript = vi.fn()
export const scriptingGetRegisteredContentScripts = vi.fn()
export const scriptingRegisterContentScripts = vi.fn()
export const scriptingUnregisterContentScripts = vi.fn()
export const permissionsContains = vi.fn()
export const permissionsRequest = vi.fn()
export const permissionsGetAll = vi.fn()
export const permissionsRemove = vi.fn()
export const permissionsOnAddedListeners = new Set<(permissions: { origins?: string[] }) => void>()
export const permissionsOnRemovedListeners = new Set<(permissions: { origins?: string[] }) => void>()
export const tabsSendMessage = vi.fn()
export const runtimeSendMessage = vi.fn()
export const searchQuery = vi.fn()
export const actionSetBadgeText = vi.fn()
export const actionSetBadgeBackgroundColor = vi.fn()
export const actionSetTitle = vi.fn()
export const tabsOnActivatedListeners = new Set<ActivatedListener>()
export const tabsOnUpdatedListeners = new Set<UpdatedListener>()
export const tabsOnCreatedListeners = new Set<CreatedListener>()
export const navigationTargetListeners = new Set<(details: chrome.webNavigation.WebNavigationSourceCallbackDetails) => void>()
export const tabsOnRemovedListeners = new Set<RemovedListener>()
export const commandsOnCommandListeners = new Set<CommandListener>()
export const alarmsOnAlarmListeners = new Set<AlarmListener>()
export const alarmsCreate = vi.fn()
export const alarmsGet = vi.fn()
export const alarmsClear = vi.fn()

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function originIncludes(granted: string, requested: string): boolean {
  const [scheme, host] = requested.split('://')
  const [grantedScheme, grantedHost] = granted.split('://')
  const target = host.split('/')[0]
  const allowed = grantedHost.split('/')[0]
  return (grantedScheme === scheme || grantedScheme === '*') &&
    (allowed === '*' || allowed === target || (allowed.startsWith('*.') &&
      (target.replace(/^\*\./, '') === allowed.slice(2) || target.endsWith(`.${allowed.slice(2)}`))))
}

function select(store: Store, keys?: string | string[] | Record<string, unknown> | null): Store {
  if (keys === undefined || keys === null) return clone(store)
  const requested = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys)

  return requested.reduce<Store>((result, key) => {
    if (key in store) result[key] = clone(store[key])
    return result
  }, {})
}

function createArea(getStore: () => Store, setStore: (next: Store) => void, areaName: string) {
  return {
    get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => select(getStore(), keys)),
    set: vi.fn(async (items: Store) => {
      const current = getStore()
      const changes: Record<string, StorageChange> = {}
      const next = { ...current }
      Object.entries(items).forEach(([key, value]) => {
        changes[key] = { oldValue: current[key], newValue: clone(value) }
        next[key] = clone(value)
      })
      setStore(next)
      storageOnChangedListeners.forEach((listener) => listener(changes, areaName))
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const current = getStore()
      const targets = Array.isArray(keys) ? keys : [keys]
      const changes: Record<string, StorageChange> = {}
      const next = { ...current }
      targets.forEach((key) => {
        if (key in next) {
          changes[key] = { oldValue: next[key] }
          delete next[key]
        }
      })
      setStore(next)
      storageOnChangedListeners.forEach((listener) => listener(changes, areaName))
    }),
    getBytesInUse: vi.fn(async (keys?: string | string[] | null) => {
      return Object.entries(select(getStore(), keys)).reduce(
        (total, [key, value]) => total + storageItemBytes(key, value),
        0,
      )
    }),
  }
}

export function installChromeMock(initialSync: Store = {}) {
  storageOnChangedListeners.clear()
  runtimeOnMessageListeners.clear()
  runtimeOnStartupListeners.clear()
  runtimeOnInstalledListeners.clear()
  syncStore = clone(initialSync)
  localStore = {}
  sessionStore = {}
  queriedTabs = undefined
  alarmsStore = {}
  tabsCreate.mockReset()
  tabsQuery.mockReset()
  tabsGet.mockReset()
  tabsUpdate.mockReset()
  tabsRemove.mockReset()
  tabsGroup.mockReset()
  tabGroupsUpdate.mockReset()
  historySearch.mockReset()
  scriptingExecuteScript.mockReset()
  scriptingGetRegisteredContentScripts.mockReset()
  scriptingRegisterContentScripts.mockReset()
  scriptingUnregisterContentScripts.mockReset()
  permissionsContains.mockReset()
  permissionsRequest.mockReset()
  permissionsGetAll.mockReset()
  permissionsRemove.mockReset()
  permissionsOnAddedListeners.clear()
  permissionsOnRemovedListeners.clear()
  tabsSendMessage.mockReset()
  runtimeSendMessage.mockReset()
  searchQuery.mockReset()
  actionSetBadgeText.mockReset()
  actionSetBadgeBackgroundColor.mockReset()
  actionSetTitle.mockReset()
  tabsOnActivatedListeners.clear()
  tabsOnUpdatedListeners.clear()
  tabsOnCreatedListeners.clear()
  navigationTargetListeners.clear()
  tabsOnRemovedListeners.clear()
  commandsOnCommandListeners.clear()
  alarmsOnAlarmListeners.clear()
  alarmsCreate.mockReset()
  alarmsGet.mockReset()
  alarmsClear.mockReset()
  tabsCreate.mockResolvedValue(undefined)
  tabsQuery.mockImplementation(async () => (queriedTabs ?? [currentTab]).map((tab) => ({ ...tab })))
  tabsGet.mockImplementation(async (tabId: number) => {
    const tab = (queriedTabs ?? [currentTab]).find((candidate) => candidate.id === tabId) ?? currentTab
    return { ...tab, id: tabId }
  })
  tabsUpdate.mockResolvedValue(undefined)
  tabsRemove.mockImplementation(async (tabId: number) => {
    if (queriedTabs) queriedTabs = queriedTabs.filter((tab) => tab.id !== tabId)
  })
  tabsGroup.mockResolvedValue(1)
  tabGroupsUpdate.mockResolvedValue({ id: 1, windowId: 1, title: '', color: 'grey', collapsed: false })
  historySearch.mockResolvedValue([])
  scriptingExecuteScript.mockResolvedValue([])
  let registeredScripts: chrome.scripting.RegisteredContentScript[] = []
  let grantedOrigins: string[] = []
  scriptingGetRegisteredContentScripts.mockImplementation(async (filter?: { ids?: string[] }) =>
    clone(filter?.ids ? registeredScripts.filter((script) => filter.ids?.includes(script.id)) : registeredScripts))
  scriptingRegisterContentScripts.mockImplementation(async (scripts: chrome.scripting.RegisteredContentScript[]) => {
    registeredScripts.push(...clone(scripts))
  })
  scriptingUnregisterContentScripts.mockImplementation(async ({ ids }: { ids: string[] }) => {
    registeredScripts = registeredScripts.filter((script) => !ids.includes(script.id))
  })
  permissionsContains.mockImplementation(async ({ origins }: { origins: string[] }) => origins.every((requested) =>
    grantedOrigins.some((granted) => originIncludes(granted, requested))))
  permissionsGetAll.mockImplementation(async () => ({ origins: [...grantedOrigins] }))
  permissionsRequest.mockImplementation(async ({ origins }: { origins: string[] }) => {
    grantedOrigins = [...new Set([...grantedOrigins, ...origins])]
    permissionsOnAddedListeners.forEach((listener) => listener({ origins }))
    return true
  })
  permissionsRemove.mockImplementation(async ({ origins }: { origins: string[] }) => {
    // Chrome 撤销父域模式时也会移除它覆盖的已获授权，包含更具体的域名模式。
    const removed = grantedOrigins.filter((origin) => origins.some((requested) => originIncludes(requested, origin)))
    grantedOrigins = grantedOrigins.filter((origin) => !removed.includes(origin))
    permissionsOnRemovedListeners.forEach((listener) => listener({ origins: removed }))
    return true
  })
  tabsSendMessage.mockResolvedValue(undefined)
  runtimeSendMessage.mockResolvedValue({ ok: true, rule: null })
  searchQuery.mockResolvedValue(undefined)
  actionSetBadgeText.mockResolvedValue(undefined)
  actionSetBadgeBackgroundColor.mockResolvedValue(undefined)
  actionSetTitle.mockResolvedValue(undefined)
  alarmsCreate.mockImplementation(async (nameOrInfo: string | undefined | { periodInMinutes?: number }, maybeInfo?: { periodInMinutes?: number }) => {
    const name = typeof nameOrInfo === 'string' ? nameOrInfo : ''
    const info = typeof nameOrInfo === 'string' ? maybeInfo : nameOrInfo
    alarmsStore[name] = { name, periodInMinutes: info?.periodInMinutes, scheduledTime: Date.now() }
  })
  alarmsGet.mockImplementation(async (name: string) => alarmsStore[name])
  alarmsClear.mockImplementation(async (name: string) => {
    const existed = Boolean(alarmsStore[name])
    delete alarmsStore[name]
    return existed
  })

  const sync = createArea(
    () => syncStore,
    (next) => {
      syncStore = next
    },
    'sync',
  )
  const local = createArea(
    () => localStore,
    (next) => {
      localStore = next
    },
    'local',
  )
  const session = createArea(
    () => sessionStore,
    (next) => {
      sessionStore = next
    },
    'session',
  )
  const mockedChrome = {
    storage: {
      sync,
      local,
      session,
      onChanged: {
        addListener: (listener: StorageListener) => storageOnChangedListeners.add(listener),
        removeListener: (listener: StorageListener) => storageOnChangedListeners.delete(listener),
      },
    },
    tabs: {
      query: tabsQuery,
      create: tabsCreate,
      get: tabsGet,
      update: tabsUpdate,
      onActivated: {
        addListener: (listener: ActivatedListener) => tabsOnActivatedListeners.add(listener),
        removeListener: (listener: ActivatedListener) => tabsOnActivatedListeners.delete(listener),
      },
      onUpdated: {
        addListener: (listener: UpdatedListener) => tabsOnUpdatedListeners.add(listener),
        removeListener: (listener: UpdatedListener) => tabsOnUpdatedListeners.delete(listener),
      },
      onCreated: {
        addListener: (listener: CreatedListener) => tabsOnCreatedListeners.add(listener),
        removeListener: (listener: CreatedListener) => tabsOnCreatedListeners.delete(listener),
      },
      onRemoved: {
        addListener: (listener: RemovedListener) => tabsOnRemovedListeners.add(listener),
        removeListener: (listener: RemovedListener) => tabsOnRemovedListeners.delete(listener),
      },
      remove: tabsRemove,
      group: tabsGroup,
      sendMessage: tabsSendMessage,
    },
    tabGroups: {
      update: tabGroupsUpdate,
    },
    webNavigation: {
      onCreatedNavigationTarget: {
        addListener: (listener: (details: chrome.webNavigation.WebNavigationSourceCallbackDetails) => void) => navigationTargetListeners.add(listener),
      },
    },
    history: {
      search: historySearch,
    },
    action: {
      setBadgeText: actionSetBadgeText,
      setBadgeBackgroundColor: actionSetBadgeBackgroundColor,
      setTitle: actionSetTitle,
    },
    alarms: {
      create: alarmsCreate,
      get: alarmsGet,
      clear: alarmsClear,
      onAlarm: {
        addListener: (listener: AlarmListener) => alarmsOnAlarmListeners.add(listener),
        removeListener: (listener: AlarmListener) => alarmsOnAlarmListeners.delete(listener),
      },
    },
    commands: {
      onCommand: {
        addListener: (listener: CommandListener) => commandsOnCommandListeners.add(listener),
        removeListener: (listener: CommandListener) => commandsOnCommandListeners.delete(listener),
      },
    },
    scripting: {
      executeScript: scriptingExecuteScript,
      getRegisteredContentScripts: scriptingGetRegisteredContentScripts,
      registerContentScripts: scriptingRegisterContentScripts,
      unregisterContentScripts: scriptingUnregisterContentScripts,
    },
    permissions: {
      contains: permissionsContains,
      request: permissionsRequest,
      getAll: permissionsGetAll,
      remove: permissionsRemove,
      onAdded: {
        addListener: (listener: (permissions: { origins?: string[] }) => void) => permissionsOnAddedListeners.add(listener),
        removeListener: (listener: (permissions: { origins?: string[] }) => void) => permissionsOnAddedListeners.delete(listener),
      },
      onRemoved: {
        addListener: (listener: (permissions: { origins?: string[] }) => void) => permissionsOnRemovedListeners.add(listener),
        removeListener: (listener: (permissions: { origins?: string[] }) => void) => permissionsOnRemovedListeners.delete(listener),
      },
    },
    runtime: {
      sendMessage: runtimeSendMessage,
      getManifest: () => ({ version: '1.0.1' }),
      getURL: (path: string) => `chrome-extension://linkdeck/${path}`,
      onMessage: {
        addListener: vi.fn((listener: RuntimeMessageListener) => { runtimeOnMessageListeners.add(listener) }),
        removeListener: vi.fn((listener: RuntimeMessageListener) => { runtimeOnMessageListeners.delete(listener) }),
      },
      onStartup: {
        addListener: vi.fn((listener: () => void) => { runtimeOnStartupListeners.add(listener) }),
        removeListener: vi.fn((listener: () => void) => { runtimeOnStartupListeners.delete(listener) }),
      },
      onInstalled: {
        addListener: vi.fn((listener: () => void) => { runtimeOnInstalledListeners.add(listener) }),
        removeListener: vi.fn((listener: () => void) => { runtimeOnInstalledListeners.delete(listener) }),
      },
    },
    search: {
      query: searchQuery,
    },
    contextMenus: {
      create: vi.fn(),
      removeAll: vi.fn((callback: () => void) => callback()),
      onClicked: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  }

  vi.stubGlobal('chrome', mockedChrome)
  return mockedChrome
}

export function setCurrentTab(tab: MockTab) {
  currentTab = tab
}

export function setTabs(tabs: MockTab[]) {
  queriedTabs = tabs.map((tab) => ({ ...tab }))
}

export function getSyncStore(): Store {
  return clone(syncStore)
}

export function getLocalStore(): Store {
  return clone(localStore)
}
