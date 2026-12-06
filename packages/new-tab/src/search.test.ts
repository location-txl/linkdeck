import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bookmark, Tag } from '@linkdeck/bookmarks'
import { installChromeMock, searchQuery, tabsCreate, tabsRemove, tabsUpdate } from '@linkdeck/test-utils'
import { normalizeCustomSearchEngine, normalizeSearchEngine } from './preferences'
import {
  buildSearchUrl,
  buildSuggestUrl,
  buildSuggestions,
  fetchSearchSuggestions,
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

  it('orders hybrid suggestions for keywords, remote suggestions, direct URLs, and #tag queries', () => {
    const keywordSuggestions = buildSuggestions({
      query: 'git',
      engine: 'browser',
      bookmarks,
      tags,
      remoteSuggestions: ['git', 'GitHub Actions', 'github actions', 'git rebase'],
    })
    expect(keywordSuggestions.map((item) => item.kind)).toEqual([
      'web-search',
      'web-suggestion',
      'web-suggestion',
      'bookmark',
      'bookmark',
      'bookmark',
    ])
    expect(keywordSuggestions.filter((item) => item.kind === 'web-suggestion').map((item) => item.query)).toEqual([
      'GitHub Actions',
      'git rebase',
    ])

    const urlSuggestions = buildSuggestions({
      query: 'github.com',
      engine: 'google',
      bookmarks,
      tags,
      remoteSuggestions: ['github.com login'],
    })
    expect(urlSuggestions.map((item) => item.kind)).toEqual(['url', 'web-search', 'bookmark'])

    const tagSuggestions = buildSuggestions({
      query: '#工作',
      engine: 'bing',
      bookmarks,
      tags,
      remoteSuggestions: ['工作流'],
    })
    expect(tagSuggestions.map((item) => item.kind)).toEqual(['bookmark', 'bookmark', 'web-search'])
  })

  it('fetches and parses remote search suggestions per engine and degrades silently on errors', async () => {
    expect(buildSuggestUrl('google', 'a b')).toBe('https://suggestqueries.google.com/complete/search?client=firefox&q=a%20b')
    expect(buildSuggestUrl('bing', 'a b')).toBe('https://api.bing.com/osjson.aspx?query=a%20b')
    expect(buildSuggestUrl('baidu', 'a b')).toBe('https://www.baidu.com/sugrec?prod=pc&wd=a%20b')
    expect(buildSuggestUrl('duckduckgo', 'a b')).toBe('https://duckduckgo.com/ac/?q=a%20b&type=list')

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    expect(await fetchSearchSuggestions('#开发', 'google')).toEqual([])
    expect(await fetchSearchSuggestions('github.com', 'google')).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(['react', ['react hooks', 'react router']]), { status: 200 }))
    expect(await fetchSearchSuggestions('react', 'browser')).toEqual(['react hooks', 'react router'])
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://suggestqueries.google.com/complete/search?client=firefox&q=react',
      { signal: undefined },
    )

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ g: [{ q: '百度地图' }, { q: '百度翻译' }] }), { status: 200 }))
    expect(await fetchSearchSuggestions('百度', 'baidu')).toEqual(['百度地图', '百度翻译'])

    fetchMock.mockRejectedValueOnce(new Error('network error'))
    expect(await fetchSearchSuggestions('react', 'google')).toEqual([])
  })

  it('builds search URLs and routes web search or URL navigation to current or background tabs', async () => {
    expect(buildSearchUrl('google', 'a b')).toBe('https://www.google.com/search?q=a%20b')
    expect(buildSearchUrl('bing', 'a b')).toBe('https://www.bing.com/search?q=a%20b')
    expect(buildSearchUrl('baidu', 'a b')).toBe('https://www.baidu.com/s?wd=a%20b')
    expect(buildSearchUrl('duckduckgo', 'a b')).toBe('https://duckduckgo.com/?q=a%20b')

    await runWebSearch('LinkDeck', 'browser', false)
    expect(searchQuery).toHaveBeenCalledWith({ text: 'LinkDeck', disposition: 'CURRENT_TAB' })

    tabsCreate.mockResolvedValueOnce({ id: 42 })
    await runWebSearch('LinkDeck', 'browser', true)
    expect(tabsCreate).toHaveBeenCalledWith({ active: false, url: 'about:blank' })
    expect(searchQuery).toHaveBeenLastCalledWith({ text: 'LinkDeck', tabId: 42 })

    await runWebSearch('LinkDeck', 'baidu', false)
    expect(tabsUpdate).toHaveBeenCalledWith({ url: 'https://www.baidu.com/s?wd=LinkDeck' })

    await openDestinationUrl('https://github.com/', true)
    expect(tabsCreate).toHaveBeenCalledWith({ url: 'https://github.com/', active: false })
  })

  it('validates custom templates from settings and keeps the destination host fixed', () => {
    const valid = { id: 'custom:wiki', label: 'Wiki', urlTemplate: 'https://example.com/find/%s?q=%s#%s' } as const
    for (const urlTemplate of [
      'javascript:alert(%s)',
      'https://example.com/',
      'https://%s.example.com/search',
      'https://user:%s@example.com/search',
      'https:///search?q=%s',
    ]) {
      expect(normalizeCustomSearchEngine({ ...valid, urlTemplate })).toBeUndefined()
    }
    expect(buildSearchUrl(valid, '//other.example?q=a&b')).toBe(
      'https://example.com/find/%2F%2Fother.example%3Fq%3Da%26b?q=%2F%2Fother.example%3Fq%3Da%26b#%2F%2Fother.example%3Fq%3Da%26b',
    )
    expect(normalizeSearchEngine({ selected: 'custom:missing', customEngines: [valid] })).toEqual({
      selected: 'browser', customEngines: [valid],
    })
  })

  it('closes the empty background tab when the default search fails', async () => {
    const failure = new Error('Missing default search provider.')
    tabsCreate.mockResolvedValueOnce({ id: 42 })
    searchQuery.mockRejectedValueOnce(failure)

    await expect(runWebSearch('LinkDeck', 'browser', true)).rejects.toBe(failure)
    expect(tabsRemove).toHaveBeenCalledWith(42)
  })
})
