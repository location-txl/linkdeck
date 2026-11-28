import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bookmark, Tag } from '@linkdeck/bookmarks'
import { installChromeMock, searchQuery, tabsCreate, tabsUpdate } from '@linkdeck/test-utils'
import {
  buildSearchUrl,
  buildSuggestions,
  matchBookmarks,
  openDestinationUrl,
  resolveDirectUrl,
  runWebSearch,
} from './search'

const tags: Tag[] = [
  { id: 'work', name: '工作', pinned: true, createdAt: 1, updatedAt: 1 },
  { id: 'dev', name: '开发', pinned: false, createdAt: 2, updatedAt: 2 },
  { id: 'read', name: '阅读', pinned: false, createdAt: 3, updatedAt: 3 },
]

const bookmarks: Bookmark[] = [
  { id: 'gh', tagIds: ['work', 'dev'], title: 'GitHub', url: 'https://github.com/', pinnedAt: 10, createdAt: 100, updatedAt: 100 },
  { id: 'gl', tagIds: ['dev'], title: 'GitLab Docs', url: 'https://docs.gitlab.com/', createdAt: 200, updatedAt: 200 },
  { id: 'git', tagIds: ['read'], title: 'Pro Git 中文手册', url: 'https://git-scm.com/book/zh/v2', createdAt: 300, updatedAt: 300 },
  { id: 'linear', tagIds: ['work'], title: 'Linear', url: 'https://linear.app/', pinnedAt: 20, createdAt: 400, updatedAt: 400 },
  { id: 'mdn', tagIds: ['dev'], title: 'MDN Web Docs', url: 'https://developer.mozilla.org/', createdAt: 500, updatedAt: 500 },
  { id: 'vite', tagIds: ['dev'], title: 'Vite', url: 'https://vite.dev/', createdAt: 600, updatedAt: 600 },
  { id: 'ts', tagIds: ['dev'], title: 'TypeScript', url: 'https://www.typescriptlang.org/', createdAt: 700, updatedAt: 700 },
  { id: 'sspai', tagIds: ['read'], title: '少数派', url: 'https://sspai.com/', createdAt: 800, updatedAt: 800 },
]

describe('new-tab search helpers', () => {
  beforeEach(() => installChromeMock())
  afterEach(() => vi.restoreAllMocks())

  it('resolves valid direct URLs and rejects invalid or search-like inputs', () => {
    expect(resolveDirectUrl('github.com')).toBe('https://github.com/')
    expect(resolveDirectUrl('https://docs.example.com/a?b=1')).toBe('https://docs.example.com/a?b=1')
    expect(resolveDirectUrl('localhost:3000/login')).toBe('http://localhost:3000/login')
    expect(resolveDirectUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/')

    expect(resolveDirectUrl('')).toBeUndefined()
    expect(resolveDirectUrl('#工作')).toBeUndefined()
    expect(resolveDirectUrl('react hooks')).toBeUndefined()
    expect(resolveDirectUrl('999.1.1.1')).toBeUndefined()
    expect(resolveDirectUrl('1.2')).toBeUndefined()
    expect(resolveDirectUrl('javascript:alert(1)')).toBeUndefined()
  })

  it('matches bookmarks by title, url, or #tag and prioritizes exact/pinned items up to limit', () => {
    expect(matchBookmarks(bookmarks, tags, 'git').map((item) => item.id)).toEqual(['gh', 'gl', 'git'])
    expect(matchBookmarks(bookmarks, tags, 'linear.app').map((item) => item.id)).toEqual(['linear'])
    expect(matchBookmarks(bookmarks, tags, '#开发', 4)).toHaveLength(4)
    expect(matchBookmarks(bookmarks, tags, '#工作').map((item) => item.id)).toEqual(['linear', 'gh'])
    expect(matchBookmarks(bookmarks, tags, '#')).toEqual([])
  })

  it('orders hybrid suggestions for keywords, direct URLs, and #tag queries', () => {
    const keywordSuggestions = buildSuggestions({ query: 'git', engine: 'browser', bookmarks, tags })
    expect(keywordSuggestions.map((item) => item.kind)).toEqual(['web-search', 'bookmark', 'bookmark', 'bookmark'])

    const urlSuggestions = buildSuggestions({ query: 'github.com', engine: 'google', bookmarks, tags })
    expect(urlSuggestions.map((item) => item.kind)).toEqual(['url', 'web-search', 'bookmark'])

    const tagSuggestions = buildSuggestions({ query: '#工作', engine: 'bing', bookmarks, tags })
    expect(tagSuggestions.map((item) => item.kind)).toEqual(['bookmark', 'bookmark', 'web-search'])
  })

  it('builds search URLs and routes web search or URL navigation to current or background tabs', async () => {
    expect(buildSearchUrl('google', 'a b')).toBe('https://www.google.com/search?q=a%20b')
    expect(buildSearchUrl('bing', 'a b')).toBe('https://www.bing.com/search?q=a%20b')
    expect(buildSearchUrl('baidu', 'a b')).toBe('https://www.baidu.com/s?wd=a%20b')
    expect(buildSearchUrl('duckduckgo', 'a b')).toBe('https://duckduckgo.com/?q=a%20b')

    await runWebSearch('LinkDeck', 'browser', false)
    expect(searchQuery).toHaveBeenCalledWith({ text: 'LinkDeck', disposition: 'CURRENT_TAB' })

    await runWebSearch('LinkDeck', 'browser', true)
    expect(searchQuery).toHaveBeenLastCalledWith({ text: 'LinkDeck', disposition: 'NEW_TAB' })

    await runWebSearch('LinkDeck', 'baidu', false)
    expect(tabsUpdate).toHaveBeenCalledWith({ url: 'https://www.baidu.com/s?wd=LinkDeck' })

    await openDestinationUrl('https://github.com/', true)
    expect(tabsCreate).toHaveBeenCalledWith({ url: 'https://github.com/', active: false })
  })
})
