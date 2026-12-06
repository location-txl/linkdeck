import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { bookmarkRepository } from '@linkdeck/bookmarks/repository'
import type { Bookmark, CollectionSnapshot } from '@linkdeck/bookmarks'
import { getHostname } from '@linkdeck/shared'
import { Favicon } from '@linkdeck/ui/favicon'
import { Icon } from '@linkdeck/ui/icon'
import { BackgroundModal } from './BackgroundModal'
import {
  BING_WALLPAPER_MAX_INDEX,
  getCachedBingWallpaper,
  loadBingWallpaper,
  subscribeBingWallpaper,
} from './bingWallpaper'
import { PinPickerModal } from './PinPickerModal'
import { SearchEngineModal } from './SearchEngineModal'
import {
  getNewTabBackground,
  getSearchEngine,
  setNewTabBackground,
  setSearchEngine,
  subscribeNewTabBackground,
  subscribeSearchEngine,
} from './preferences'
import { buildSuggestions, engineLabel, fetchSearchSuggestions, openDestinationUrl, resolveDirectUrl, runWebSearch } from './search'
import {
  DEFAULT_NEW_TAB_BACKGROUND,
  SEARCH_ENGINES,
  type BingWallpaper,
  type CustomSearchEngine,
  type NewTabBackground,
  type SearchEngineId,
  type SearchEnginePreference,
  type SearchSuggestion,
} from './types'
import { loadWallhavenImage, wallpaperCredit, wallpaperImageUrl } from './wallpaperSources'

export type NewTabPageProps = {
  syncStatus?: ReactNode
  onOpenManager: () => void
  renderSettings: (props: { onClose: () => void }) => ReactNode
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '出现未知错误，请稍后重试。'
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tagName = target.tagName
  return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target.isContentEditable
}

function shortcutHint(): string {
  return typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘K' : 'Ctrl K'
}

/** LinkDeck 新标签页：极简居中混合搜索与固定收藏快捷网格。 */
export function NewTabPage({ syncStatus, onOpenManager, renderSettings }: NewTabPageProps) {
  const [snapshot, setSnapshot] = useState<CollectionSnapshot | null>(null)
  const [enginePreference, setEnginePreference] = useState<SearchEnginePreference>()
  const [background, setBackgroundState] = useState<NewTabBackground>(DEFAULT_NEW_TAB_BACKGROUND)
  const [bingWallpaper, setBingWallpaper] = useState<BingWallpaper | null>(null)
  const [bingRefreshing, setBingRefreshing] = useState(false)
  const [wallhavenImage, setWallhavenImage] = useState<{ url: string; available: boolean } | null>(null)
  const [query, setQuery] = useState('')
  const [composing, setComposing] = useState(false)
  const [remoteResult, setRemoteResult] = useState<{
    query: string
    engine: SearchEngineId
    items: string[]
  } | null>(null)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [activeSuggestionId, setActiveSuggestionId] = useState<string | null>(null)
  const [pinPickerOpen, setPinPickerOpen] = useState(false)
  const [backgroundPicker, setBackgroundPicker] = useState<AbortController | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [engineSettingsOpen, setEngineSettingsOpen] = useState(false)
  const [switchingEngine, setSwitchingEngine] = useState(false)
  const [error, setError] = useState<string>()

  const searchBoxRef = useRef<HTMLDivElement>(null)
  const engineSelectRef = useRef<HTMLSelectElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const customEngines = typeof enginePreference === 'object' ? enginePreference.customEngines : []
  const selected = typeof enginePreference === 'object' ? enginePreference.selected : enginePreference ?? 'browser'
  const engine = customEngines.find(({ id }) => id === selected)
    ?? (selected.startsWith('custom:') ? 'browser' : selected as SearchEngineId)
  const sourceWallpaper = background.kind === 'fixed-wallpaper' ? background.wallpaper : null
  const wallhavenUrl = sourceWallpaper?.source === 'wallhaven' ? wallpaperImageUrl(sourceWallpaper) : undefined

  useEffect(() => {
    let alive = true
    const initialize = async () => {
      try {
        const [loadedSnapshot, savedBackground, cachedBing] = await Promise.all([
          bookmarkRepository.load(),
          getNewTabBackground(),
          getCachedBingWallpaper(),
        ])
        if (!alive) return
        setSnapshot(loadedSnapshot)
        setBackgroundState(savedBackground)
        setBingWallpaper(cachedBing)
      } catch (caught) {
        if (alive) setError(errorMessage(caught))
      }
    }
    void initialize()
    void getSearchEngine().then(
      (savedEngine) => { if (alive) setEnginePreference((current) => current ?? savedEngine) },
      (caught: unknown) => { if (alive) setError(errorMessage(caught)) },
    )

    const unsubscribeBookmarks = bookmarkRepository.subscribe(
      (next) => {
        if (alive) setSnapshot(next)
      },
      (caught) => {
        if (alive) setError(errorMessage(caught))
      },
    )
    const unsubscribeEngine = subscribeSearchEngine((next) => {
      if (alive) setEnginePreference(next)
    })
    const unsubscribeBackground = subscribeNewTabBackground((next) => {
      if (alive) setBackgroundState(next)
    })
    const unsubscribeBing = subscribeBingWallpaper((next) => {
      if (alive) setBingWallpaper(next)
    })

    return () => {
      alive = false
      unsubscribeBookmarks()
      unsubscribeEngine()
      unsubscribeBackground()
      unsubscribeBing()
    }
  }, [])

  useEffect(() => {
    if (background.kind !== 'bing') return
    const controller = new AbortController()
    void loadBingWallpaper({ signal: controller.signal })
      .then((loaded) => {
        if (!controller.signal.aborted) setBingWallpaper(loaded)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [background.kind])

  useEffect(() => {
    if (!wallhavenUrl) {
      setWallhavenImage(null)
      return
    }
    if (wallhavenImage?.url === wallhavenUrl) return

    let active = true
    void loadWallhavenImage(wallhavenUrl).then(
      () => { if (active) setWallhavenImage({ url: wallhavenUrl, available: true }) },
      () => { if (active) setWallhavenImage({ url: wallhavenUrl, available: false }) },
    )
    return () => { active = false }
  }, [wallhavenUrl, wallhavenImage?.url])

  useEffect(() => {
    if (composing || enginePreference === undefined) return
    const trimmed = query.trim()
    if (typeof engine !== 'string' || !trimmed || trimmed.startsWith('#') || resolveDirectUrl(trimmed)) {
      setRemoteResult(null)
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void fetchSearchSuggestions(trimmed, engine, controller.signal).then((items) => {
        if (!controller.signal.aborted) setRemoteResult({ query, engine, items })
      })
    }, 160)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [composing, engine, enginePreference, query])

  const suggestions = useMemo(() => {
    if (!snapshot || enginePreference === undefined) return []
    return buildSuggestions({
      query,
      engine,
      bookmarks: snapshot.bookmarks,
      tags: snapshot.meta.tags,
      remoteSuggestions: remoteResult?.query === query && remoteResult.engine === engine
        ? remoteResult.items
        : undefined,
    })
  }, [engine, enginePreference, query, remoteResult, snapshot])
  const activeIndex = Math.max(0, suggestions.findIndex((item) => item.id === activeSuggestionId))

  useEffect(() => {
    setActiveSuggestionId(null)
  }, [engine, query])

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (searchBoxRef.current && event.target instanceof Node && !searchBoxRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (engineSettingsOpen) return
      const hasModalOpen = pinPickerOpen || backgroundPicker || settingsOpen
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        if (query.trim()) setDropdownOpen(true)
        return
      }
      if (!hasModalOpen && event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !isEditableElement(event.target)) {
        event.preventDefault()
        searchInputRef.current?.focus()
        if (query.trim()) setDropdownOpen(true)
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [backgroundPicker, engineSettingsOpen, pinPickerOpen, query, settingsOpen])

  const tagNames = useMemo(
    () => new Map(snapshot?.meta.tags.map((tag) => [tag.id, tag.name])),
    [snapshot],
  )

  const pinnedBookmarks = useMemo(() => {
    if (!snapshot) return []
    return snapshot.bookmarks
      .filter((bookmark) => bookmark.pinnedAt !== undefined)
      .sort((left, right) =>
        (left.pinnedAt ?? 0) - (right.pinnedAt ?? 0) ||
        left.createdAt - right.createdAt ||
        left.id.localeCompare(right.id),
      )
  }, [snapshot])

  const executeSuggestion = useCallback(async (suggestion: SearchSuggestion, backgroundTab: boolean) => {
    setError(undefined)
    try {
      if (suggestion.kind === 'web-search' || suggestion.kind === 'web-suggestion') {
        await runWebSearch(suggestion.query, suggestion.engine, backgroundTab)
        return
      }
      const targetUrl = suggestion.kind === 'url' ? suggestion.url : suggestion.bookmark.url
      await openDestinationUrl(targetUrl, backgroundTab)
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }, [])

  const saveEnginePreference = async (next: SearchEnginePreference) => {
    await setSearchEngine(next)
    setEnginePreference(next)
  }

  const handleEngineChange = async (next: string) => {
    if (next === 'manage') {
      setDropdownOpen(false)
      setEngineSettingsOpen(true)
      return
    }
    setSwitchingEngine(true)
    setError(undefined)
    try {
      await saveEnginePreference(customEngines.length
        ? { selected: next as typeof selected, customEngines }
        : next as SearchEngineId)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSwitchingEngine(false)
    }
  }

  const saveCustomEngine = async (next: CustomSearchEngine) => {
    const existing = customEngines.some(({ id }) => id === next.id)
    await saveEnginePreference({
      selected: existing ? selected : next.id,
      customEngines: existing ? customEngines.map((item) => item.id === next.id ? next : item) : [...customEngines, next],
    })
  }

  const removeCustomEngine = async (id: CustomSearchEngine['id']) => {
    const remaining = customEngines.filter((item) => item.id !== id)
    const next = selected === id ? 'browser' : selected
    await saveEnginePreference(remaining.length
      ? { selected: next, customEngines: remaining }
      : typeof engine === 'string' ? engine : 'browser')
  }

  const handleBackgroundChange = async (next: NewTabBackground, signal: AbortSignal) => {
    if (signal.aborted) return
    const nextWallhavenUrl = next.kind === 'fixed-wallpaper' && next.wallpaper.source === 'wallhaven'
      ? wallpaperImageUrl(next.wallpaper) : undefined
    if (nextWallhavenUrl) await loadWallhavenImage(nextWallhavenUrl)
    if (next.kind === 'bing') {
      const loaded = await loadBingWallpaper({ signal })
      if (!signal.aborted) setBingWallpaper(loaded)
    }
    if (signal.aborted) return
    await setNewTabBackground(next)
    if (signal.aborted) return
    setWallhavenImage(nextWallhavenUrl ? { url: nextWallhavenUrl, available: true } : null)
    setBackgroundState(next)
  }

  const handleRefreshBingWallpaper = async () => {
    const loaded = await loadBingWallpaper({ force: true, index: 0 })
    setBingWallpaper(loaded)
  }

  const handleQuickRefreshBing = async () => {
    if (bingRefreshing) return
    setBingRefreshing(true)
    setError(undefined)
    try {
      const nextIndex = bingWallpaper ? ((bingWallpaper.index ?? 0) + 1) % BING_WALLPAPER_MAX_INDEX : 0
      const loaded = await loadBingWallpaper({ force: true, index: nextIndex })
      setBingWallpaper(loaded)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBingRefreshing(false)
    }
  }

  const togglePin = async (bookmark: Bookmark) => {
    const nextPinned = bookmark.pinnedAt === undefined
    await bookmarkRepository.setBookmarkPinned(bookmark.id, nextPinned)
    setSnapshot(await bookmarkRepository.load())
  }

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (suggestions.length === 0) return
      event.preventDefault()
      setDropdownOpen(true)
      const direction = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (activeIndex + direction + suggestions.length) % suggestions.length
      setActiveSuggestionId(suggestions[nextIndex].id)
      return
    }
    if (event.key === 'Escape') {
      if (dropdownOpen && suggestions.length > 0) {
        event.preventDefault()
        setDropdownOpen(false)
        return
      }
      if (query) {
        event.preventDefault()
        setQuery('')
      }
      return
    }
    if (event.key === 'Enter') {
      if (suggestions.length === 0) return
      event.preventDefault()
      void executeSuggestion(suggestions[activeIndex], event.metaKey || event.ctrlKey)
    }
  }

  const firstBookmarkIndex = suggestions.findIndex((item) => item.kind === 'bookmark')
  const showDropdown = dropdownOpen && suggestions.length > 0
  const displayedBing = background.kind === 'fixed-bing' ? background.wallpaper
    : background.kind === 'bing' ? bingWallpaper : null
  const wallhavenAvailable = wallhavenImage?.url === wallhavenUrl ? wallhavenImage?.available : undefined
  const displayedSource = wallhavenUrl && !wallhavenAvailable ? null : sourceWallpaper
  const imageUrl = background.kind === 'custom' ? background.imageDataUrl
    : displayedSource ? wallpaperImageUrl(displayedSource) : displayedBing?.imageUrl
  const backgroundAttr = background.kind === 'custom' || displayedSource ? 'custom' : displayedBing ? 'bing'
    : background.kind === 'preset' ? background.preset : DEFAULT_NEW_TAB_BACKGROUND.preset
  const backgroundStyle = imageUrl ? { backgroundImage: `url("${imageUrl}")` } : undefined
  const credit = displayedSource ? wallpaperCredit(displayedSource)
    : { label: displayedBing?.copyright || displayedBing?.title, url: displayedBing?.copyrightLink }
  const pageError = error ?? (wallhavenAvailable === false
    ? '无法显示已保存的 Wallhaven 壁纸，可在背景设置中重新选择。' : undefined)

  return (
    <main className="newtab" data-bg={backgroundAttr} style={backgroundStyle}>
      <header className="newtab-topbar">
        <div className="newtab-brand">
          <Icon name="deck" size={16} />
          <span>LinkDeck</span>
        </div>
        <div className="newtab-topbar__actions">
          {syncStatus && <div className="newtab-sync">{syncStatus}</div>}
          <button
            className="newtab-ghost-btn"
            type="button"
            onClick={() => setBackgroundPicker((picker) => picker ?? new AbortController())}
            aria-label="背景设置"
            title="背景设置"
          >
            <Icon name="image" size={17} />
          </button>
          <button
            className="newtab-ghost-btn"
            type="button"
            onClick={() => setPinPickerOpen(true)}
            aria-label="编辑固定"
            title="编辑固定收藏"
          >
            <Icon name="pin" size={17} />
          </button>
          <button
            className="newtab-ghost-btn"
            type="button"
            onClick={onOpenManager}
            aria-label="全屏管理"
            title="打开全屏管理"
          >
            <Icon name="expand" size={17} />
          </button>
          <button
            className="newtab-ghost-btn"
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="设置"
            title="设置"
          >
            <Icon name="settings" size={17} />
          </button>
        </div>
      </header>

      <section className="newtab-stage">
        {pageError && (
          <div className="message message--error newtab-alert" role="alert">
            <Icon name="warning" size={15} />
            <span>{pageError}</span>
            {error && (
              <button className="message__close" type="button" onClick={() => setError(undefined)} aria-label="关闭提示">
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
        )}

        <div className="newtab-search" ref={searchBoxRef}>
          <div className="newtab-search__bar" role="search">
            <label className="newtab-engine">
              <Icon name="search" size={15} className="newtab-engine__icon" />
              <select
                ref={engineSelectRef}
                aria-label="搜索引擎"
                value={selected}
                disabled={switchingEngine || enginePreference === undefined}
                onChange={(event) => void handleEngineChange(event.target.value)}
              >
                {SEARCH_ENGINES.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
                {customEngines.map(({ id, label }) => (
                  <option key={id} value={id}>{label}</option>
                ))}
                <option value="manage">管理自定义搜索引擎…</option>
              </select>
            </label>
            <input
              ref={searchInputRef}
              className="newtab-search__input"
              type="search"
              role="combobox"
              aria-label="搜索网页或收藏"
              aria-expanded={showDropdown}
              aria-autocomplete="list"
              aria-controls="newtab-suggestions-listbox"
              value={query}
              placeholder="搜索网页、输入网址，或 #标签 检索收藏…"
              onFocus={() => {
                if (query.trim()) setDropdownOpen(true)
              }}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onChange={(event) => {
                const next = event.target.value
                setQuery(next)
                setDropdownOpen(next.trim().length > 0)
              }}
              onKeyDown={handleSearchKeyDown}
            />
            {query ? (
              <button
                className="newtab-search__clear"
                type="button"
                onClick={() => {
                  setQuery('')
                  setDropdownOpen(false)
                  searchInputRef.current?.focus()
                }}
                aria-label="清除搜索"
              >
                <Icon name="close" size={14} />
              </button>
            ) : (
              <kbd className="newtab-search__kbd" aria-hidden="true">{shortcutHint()}</kbd>
            )}
          </div>

          {showDropdown && (
            <div id="newtab-suggestions-listbox" className="newtab-suggestions" role="listbox" aria-label="搜索建议">
              {suggestions.map((suggestion, index) => {
                const active = index === activeIndex
                const showBookmarkHeading = index === firstBookmarkIndex
                const labels = suggestion.kind === 'bookmark'
                  ? suggestion.bookmark.tagIds
                    .map((tagId) => tagNames.get(tagId))
                    .filter((name): name is string => Boolean(name))
                    .slice(0, 2)
                  : []
                return (
                  <div key={suggestion.id}>
                    {showBookmarkHeading && <div className="newtab-suggestions__label">LinkDeck 收藏</div>}
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`newtab-suggestion ${active ? 'newtab-suggestion--active' : ''}`}
                      onMouseEnter={() => setActiveSuggestionId(suggestion.id)}
                      onClick={(event) => void executeSuggestion(suggestion, event.metaKey || event.ctrlKey)}
                    >
                      {suggestion.kind === 'url' && (
                        <>
                          <span className="newtab-suggestion__mark"><Icon name="globe" size={15} /></span>
                          <span className="newtab-suggestion__copy">
                            <strong>访问 {suggestion.display}</strong>
                          </span>
                          <kbd className="newtab-suggestion__enter">Enter</kbd>
                        </>
                      )}
                      {suggestion.kind === 'web-search' && (
                        <>
                          <span className="newtab-suggestion__mark"><Icon name="search" size={15} /></span>
                          <span className="newtab-suggestion__copy">
                            <strong>使用 {engineLabel(suggestion.engine)} 搜索 “{suggestion.query}”</strong>
                          </span>
                          <kbd className="newtab-suggestion__enter">Enter</kbd>
                        </>
                      )}
                      {suggestion.kind === 'web-suggestion' && (
                        <>
                          <span className="newtab-suggestion__mark newtab-suggestion__mark--muted">
                            <Icon name="search" size={14} />
                          </span>
                          <span className="newtab-suggestion__copy">
                            <strong>{suggestion.query}</strong>
                          </span>
                        </>
                      )}
                      {suggestion.kind === 'bookmark' && (
                        <>
                          <Favicon url={suggestion.bookmark.url} />
                          <span className="newtab-suggestion__copy">
                            <strong>{suggestion.bookmark.title}</strong>
                            <small>{getHostname(suggestion.bookmark.url)}</small>
                          </span>
                          {labels.length > 0 && (
                            <span className="newtab-suggestion__tags">
                              {labels.map((name) => (
                                <span className="newtab-suggestion__tag" key={name}>{name}</span>
                              ))}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <section className="newtab-pinned" aria-label="固定收藏">
          {snapshot === null ? (
            <div className="newtab-loading" role="status">正在加载固定收藏…</div>
          ) : pinnedBookmarks.length > 0 ? (
            <div className="newtab-grid" role="list">
              {pinnedBookmarks.map((bookmark) => (
                <div className="newtab-tile" key={bookmark.id} role="listitem">
                  <a
                    className="newtab-tile__link"
                    href={bookmark.url}
                    title={`${bookmark.title}\n${bookmark.url}`}
                  >
                    <span className="newtab-tile__icon">
                      <Favicon url={bookmark.url} />
                    </span>
                    <span className="newtab-tile__title">{bookmark.title}</span>
                  </a>
                  <button
                    className="newtab-tile__unpin"
                    type="button"
                    aria-label={`取消固定 ${bookmark.title}`}
                    title="取消固定"
                    onClick={() => {
                      setError(undefined)
                      void togglePin(bookmark).catch((caught) => setError(errorMessage(caught)))
                    }}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              ))}
              <button
                className="newtab-tile__add"
                type="button"
                onClick={() => setPinPickerOpen(true)}
                aria-label="添加固定收藏"
              >
                <span className="newtab-tile__icon newtab-tile__icon--dashed">
                  <Icon name="add" size={20} />
                </span>
                <span className="newtab-tile__title">添加</span>
              </button>
            </div>
          ) : snapshot.bookmarks.length > 0 ? (
            <div className="newtab-empty">
              <strong>把常用收藏固定在这里</strong>
              <p>从已保存的 LinkDeck 收藏中挑选网站，打开新标签页就能直达。</p>
              <button className="button button--ink" type="button" onClick={() => setPinPickerOpen(true)}>
                <Icon name="pin" size={15} />
                <span>选择收藏固定</span>
              </button>
            </div>
          ) : (
            <div className="newtab-empty">
              <strong>还没有收藏的网址</strong>
              <p>先在全屏管理中添加常用网站，再固定到新标签页。</p>
              <button className="button button--ink" type="button" onClick={onOpenManager}>
                <Icon name="expand" size={15} />
                <span>前往全屏管理添加</span>
              </button>
            </div>
          )}
        </section>
      </section>

      <footer className="newtab-footer">
        <span className="newtab-footer__item">
          <Icon name="globe" size={12} />
          <span>网站图标会从 favicon.im 获取</span>
        </span>
        {credit.label && (
          <>
            <span className="newtab-footer__sep" aria-hidden="true">·</span>
            {credit.url ? (
              <a
                className="newtab-footer__link"
                href={credit.url}
                target="_blank"
                rel="noreferrer"
              >
                {credit.label}
              </a>
            ) : (
              <span className="newtab-footer__item">{credit.label}</span>
            )}
          </>
        )}
      </footer>

      {background.kind === 'bing' && (
        <button
          className={`newtab-wallpaper-refresh ${bingRefreshing ? 'newtab-wallpaper-refresh--loading' : ''}`}
          type="button"
          disabled={bingRefreshing}
          onClick={() => void handleQuickRefreshBing()}
          aria-label="刷新壁纸"
          title="切换下一张 Bing 壁纸"
        >
          <Icon name="refresh" size={15} />
        </button>
      )}

      {pinPickerOpen && snapshot && (
        <PinPickerModal
          bookmarks={snapshot.bookmarks}
          tags={snapshot.meta.tags}
          onClose={() => setPinPickerOpen(false)}
          onTogglePin={togglePin}
        />
      )}
      {backgroundPicker && (
        <BackgroundModal
          background={background}
          bingWallpaper={bingWallpaper}
          onSelect={(next) => handleBackgroundChange(next, backgroundPicker.signal)}
          onRefreshBing={handleRefreshBingWallpaper}
          onClose={() => {
            backgroundPicker.abort()
            setBackgroundPicker(null)
          }}
        />
      )}
      {settingsOpen && renderSettings({ onClose: () => setSettingsOpen(false) })}
      {engineSettingsOpen && (
        <SearchEngineModal
          engines={customEngines}
          onSave={saveCustomEngine}
          onRemove={removeCustomEngine}
          onClose={() => {
            setEngineSettingsOpen(false)
            engineSelectRef.current?.focus()
          }}
        />
      )}
    </main>
  )
}
