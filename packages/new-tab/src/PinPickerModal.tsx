import { useMemo, useState } from 'react'
import type { Bookmark, Tag } from '@linkdeck/bookmarks'
import { getHostname } from '@linkdeck/shared'
import { Favicon } from '@linkdeck/ui/favicon'
import { Icon } from '@linkdeck/ui/icon'
import { Modal } from '@linkdeck/ui/modal'
import { matchBookmarks } from './search'

type PinPickerModalProps = {
  bookmarks: Bookmark[]
  tags: Tag[]
  onClose: () => void
  onTogglePin: (bookmark: Bookmark) => Promise<void>
}

export function PinPickerModal({ bookmarks, tags, onClose, onTogglePin }: PinPickerModalProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'pinned'>('all')
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set())
  const [error, setError] = useState<string>()

  const tagNames = useMemo(() => new Map(tags.map((tag) => [tag.id, tag.name])), [tags])
  const pinnedCount = useMemo(
    () => bookmarks.filter((bookmark) => bookmark.pinnedAt !== undefined).length,
    [bookmarks],
  )

  const visibleBookmarks = useMemo(() => {
    const scoped = filter === 'pinned'
      ? bookmarks.filter((bookmark) => bookmark.pinnedAt !== undefined)
      : bookmarks
    if (query.trim()) return matchBookmarks(scoped, tags, query, scoped.length)
    return [...scoped].sort((left, right) => {
      const leftPinned = left.pinnedAt !== undefined
      const rightPinned = right.pinnedAt !== undefined
      if (leftPinned && rightPinned) return left.pinnedAt! - right.pinnedAt!
      if (leftPinned !== rightPinned) return leftPinned ? -1 : 1
      return right.createdAt - left.createdAt || left.id.localeCompare(right.id)
    })
  }, [bookmarks, filter, query, tags])

  const handleToggle = async (bookmark: Bookmark) => {
    setError(undefined)
    setPendingIds((current) => new Set(current).add(bookmark.id))
    try {
      await onTogglePin(bookmark)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '更新固定状态失败，请稍后重试。')
    } finally {
      setPendingIds((current) => {
        const next = new Set(current)
        next.delete(bookmark.id)
        return next
      })
    }
  }

  return (
    <Modal title="管理固定收藏" onClose={onClose} size="wide">
      <div className="pin-picker">
        <div className="pin-picker__toolbar">
          <div className="search-field" role="search">
            <Icon className="search-field__icon" name="search" size={15} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索名称、网址或 #标签"
              aria-label="搜索可固定的收藏"
              autoFocus
            />
            {query && (
              <button
                className="search-field__clear"
                type="button"
                onClick={() => setQuery('')}
                aria-label="清除搜索"
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
          <div className="pin-picker__tabs" role="group" aria-label="筛选收藏">
            <button
              type="button"
              className={`pin-picker__tab ${filter === 'all' ? 'pin-picker__tab--active' : ''}`}
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              全部 ({bookmarks.length})
            </button>
            <button
              type="button"
              className={`pin-picker__tab ${filter === 'pinned' ? 'pin-picker__tab--active' : ''}`}
              aria-pressed={filter === 'pinned'}
              onClick={() => setFilter('pinned')}
            >
              已固定 ({pinnedCount})
            </button>
          </div>
        </div>

        {visibleBookmarks.length > 0 ? (
          <div className="pin-picker__list" role="list">
            {visibleBookmarks.map((bookmark) => {
              const pinned = bookmark.pinnedAt !== undefined
              const pending = pendingIds.has(bookmark.id)
              const names = bookmark.tagIds
                .map((tagId) => tagNames.get(tagId))
                .filter((name): name is string => Boolean(name))
                .slice(0, 2)
              return (
                <div className="pin-picker__row" key={bookmark.id} role="listitem">
                  <Favicon url={bookmark.url} />
                  <div className="pin-picker__copy">
                    <strong>{bookmark.title}</strong>
                    <div className="pin-picker__meta">
                      <small>{getHostname(bookmark.url)}</small>
                      {names.map((name) => (
                        <span className="pin-picker__tag" key={name}>{name}</span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`pin-picker__toggle ${pinned ? 'pin-picker__toggle--active' : ''}`}
                    aria-pressed={pinned}
                    aria-label={pinned ? `取消固定 ${bookmark.title}` : `固定 ${bookmark.title}`}
                    disabled={pending}
                    onClick={() => void handleToggle(bookmark)}
                  >
                    <Icon name="pin" size={13} />
                    <span>{pinned ? '已固定' : '固定'}</span>
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="pin-picker__empty">
            <p>{query.trim() ? `没有找到“${query.trim()}”` : filter === 'pinned' ? '还没有固定任何收藏' : '还没有可固定的收藏'}</p>
          </div>
        )}

        {error && <p className="form__error" role="alert">{error}</p>}
      </div>
      <footer className="form__footer form__footer--end">
        <button className="button button--ink" type="button" onClick={onClose}>完成</button>
      </footer>
    </Modal>
  )
}
