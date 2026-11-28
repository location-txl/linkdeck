import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { bookmarkRepository } from '@linkdeck/bookmarks/repository'
import { STORAGE_KEYS as BOOKMARK_STORAGE_KEYS } from '@linkdeck/bookmarks'
import { getLocalStore, installChromeMock, runtimeSendMessage, searchQuery, tabsCreate } from '@linkdeck/test-utils'
import NewTabApp from './NewTabApp'
import './styles.css'

describe('LinkDeck new tab app', () => {
  beforeEach(() => {
    document.documentElement.dataset.view = 'newtab'
    installChromeMock()
    runtimeSendMessage.mockResolvedValue({ ok: true, state: { status: 'disconnected' } })
  })

  afterEach(() => {
    delete document.documentElement.dataset.view
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders pinned bookmarks, sync status, opens manager, and saves settings', async () => {
    const bookmark = (await bookmarkRepository.createBookmark({
      title: 'GitHub',
      url: 'https://github.com/',
      tagIds: [],
      newTagNames: [],
    })).bookmark
    await bookmarkRepository.setBookmarkPinned(bookmark.id, true)

    const user = userEvent.setup()
    render(<NewTabApp />)

    expect(await screen.findByText('GitHub')).toBeInTheDocument()
    expect(screen.getByText('已保存')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '全屏管理' }))
    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'chrome-extension://linkdeck/index.html?view=manager',
    })

    await user.click(screen.getByRole('button', { name: '设置' }))
    const settings = await screen.findByRole('dialog', { name: '设置' })
    await user.click(within(settings).getByRole('radio', { name: /直接多选/ }))
    await waitFor(() => expect(getLocalStore()[BOOKMARK_STORAGE_KEYS.tagClickMode]).toBe('direct-multi'))

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '设置' })).not.toBeInTheDocument()

    await user.type(screen.getByRole('combobox', { name: '搜索网页或收藏' }), 'LinkDeck{Enter}')
    expect(searchQuery).toHaveBeenCalledWith({ text: 'LinkDeck', disposition: 'CURRENT_TAB' })
  })
})
