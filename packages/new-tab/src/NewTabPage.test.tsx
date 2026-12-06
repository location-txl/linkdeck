import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { bookmarkRepository } from '@linkdeck/bookmarks/repository'
import { installChromeMock, permissionsRequest, searchQuery, tabsCreate, tabsUpdate } from '@linkdeck/test-utils'
import { BING_WALLPAPER_API_URL, buildBingWallpaperApiUrl } from './bingWallpaper'
import { NewTabPage } from './NewTabPage'
import { getNewTabBackground, getSearchEngine, setNewTabBackground, setSearchEngine } from './preferences'
import * as preferences from './preferences'
import { WALLHAVEN_API_URL } from './wallpaperSources'

const wallhavenPhoto = {
  id: '49w8od', purity: 'sfw', resolution: '1920x1080',
  path: 'https://w.wallhaven.cc/full/49/wallhaven-49w8od.jpg',
  thumbs: { small: 'https://th.wallhaven.cc/small/49/49w8od.jpg' },
}

const wallhavenBackground = {
  kind: 'fixed-wallpaper', wallpaper: { source: 'wallhaven', id: wallhavenPhoto.id, format: 'jpg' },
} as const

function mockWallpaperImage() {
  const decode = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  vi.stubGlobal('Image', class {
    src = ''
    decode = decode
    removeAttribute = vi.fn()
  })
  return decode
}

async function seedBookmarks() {
  await bookmarkRepository.importSnapshot({
    meta: {
      schemaVersion: 2,
      tags: [
        { id: 'work', name: '工作', pinned: true, createdAt: 1, updatedAt: 1 },
        { id: 'dev', name: '开发', pinned: false, createdAt: 2, updatedAt: 2 },
      ],
    },
    bookmarks: [
      { id: 'linear', tagIds: ['work'], title: 'Linear', url: 'https://linear.app/', pinnedAt: 20, createdAt: 100, updatedAt: 100 },
      { id: 'gh', tagIds: ['work', 'dev'], title: 'GitHub', url: 'https://github.com/', pinnedAt: 10, createdAt: 200, updatedAt: 200 },
      { id: 'mdn', tagIds: ['dev'], title: 'MDN Web Docs', url: 'https://developer.mozilla.org/', createdAt: 300, updatedAt: 300 },
    ],
  }, 'replace')
}

function renderNewTabPage(onOpenManager = vi.fn(), renderSettings = vi.fn(({ onClose }: { onClose: () => void }) => (
  <div role="dialog" aria-label="设置"><button type="button" onClick={onClose}>关闭设置</button></div>
))) {
  return render(
    <NewTabPage
      syncStatus={<span>已同步</span>}
      onOpenManager={onOpenManager}
      renderSettings={renderSettings}
    />,
  )
}

describe('NewTabPage', () => {
  beforeEach(() => {
    installChromeMock()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(['', []]), { status: 200 }))
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('renders pinned bookmarks ordered by pinnedAt and supports unpinning and pinning via modal', async () => {
    await seedBookmarks()
    const user = userEvent.setup()
    renderNewTabPage()

    const list = await screen.findByRole('list')
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['GitHub', 'Linear'])

    await user.click(screen.getByRole('button', { name: '取消固定 Linear' }))
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1))

    await user.click(screen.getByRole('button', { name: '添加固定收藏' }))
    const dialog = await screen.findByRole('dialog', { name: '管理固定收藏' })
    await user.click(within(dialog).getByRole('button', { name: '固定 MDN Web Docs' }))
    await user.click(within(dialog).getByRole('button', { name: '完成' }))

    await waitFor(() => {
      const titles = within(screen.getByRole('list')).getAllByRole('listitem').map((item) => item.textContent)
      expect(titles).toEqual(['GitHub', 'MDN Web Docs'])
    })
  })

  it('shows an error and keeps the tile pinned when unpinning fails', async () => {
    await seedBookmarks()
    vi.spyOn(bookmarkRepository, 'setBookmarkPinned').mockRejectedValueOnce(new Error('存储写入失败'))
    const user = userEvent.setup()
    renderNewTabPage()

    const unpin = await screen.findByRole('button', { name: '取消固定 Linear' })
    await user.click(unpin)

    expect(await screen.findByRole('alert')).toHaveTextContent('存储写入失败')
    expect(unpin).toBeInTheDocument()
  })

  it('supports hybrid search, keyboard navigation, IME composition guard, and engine persistence', async () => {
    await seedBookmarks()
    const user = userEvent.setup()
    renderNewTabPage()
    const searchInput = await screen.findByRole('combobox', { name: '搜索网页或收藏' })

    const engineSelect = screen.getByRole('combobox', { name: '搜索引擎' })
    await user.selectOptions(engineSelect, 'baidu')
    await waitFor(async () => expect(await getSearchEngine()).toBe('baidu'))

    await user.type(searchInput, 'git')
    const listbox = await screen.findByRole('listbox', { name: '搜索建议' })
    expect(within(listbox).getByText('使用 百度 搜索 “git”')).toBeInTheDocument()
    expect(within(listbox).getByText('GitHub')).toBeInTheDocument()

    // IME 组合态按 Enter 不应提前触发导航或搜索。
    fireEvent.keyDown(searchInput, { key: 'Enter', isComposing: true })
    expect(tabsUpdate).not.toHaveBeenCalled()

    await user.keyboard('{ArrowDown}{Enter}')
    expect(tabsUpdate).toHaveBeenCalledWith({ url: 'https://github.com/' })

    await user.selectOptions(engineSelect, 'browser')
    await user.clear(searchInput)
    await user.type(searchInput, 'vite')
    tabsCreate.mockResolvedValueOnce({ id: 42 })
    fireEvent.keyDown(searchInput, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(searchQuery).toHaveBeenCalledWith({ text: 'vite', tabId: 42 }))
    expect(tabsCreate).toHaveBeenCalledWith({ active: false, url: 'about:blank' })

    tabsCreate.mockResolvedValueOnce({ id: 43 })
    fireEvent.click(screen.getByRole('option', { name: /搜索 “vite”/ }), { ctrlKey: true })
    await waitFor(() => expect(searchQuery).toHaveBeenCalledWith({ text: 'vite', tabId: 43 }))

    await user.clear(searchInput)
    await user.type(searchInput, 'localhost:3000')
    expect(await screen.findByText('访问 localhost:3000')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    await user.clear(searchInput)
    await user.keyboard('{Escape}')
    expect(tabsCreate).toHaveBeenCalledTimes(2)
  })

  it('switches preset backgrounds, validates local wallpaper uploads, and reacts to sync changes', async () => {
    await seedBookmarks()
    const user = userEvent.setup()
    renderNewTabPage()
    await screen.findByRole('list')

    await user.click(screen.getByRole('button', { name: '背景设置' }))
    const dialog = await screen.findByRole('dialog', { name: '背景设置' })
    await user.click(within(dialog).getByRole('button', { name: /暖沙晨曦/ }))
    await waitFor(async () => expect(await getNewTabBackground()).toEqual({ kind: 'preset', preset: 'mesh-warm' }))

    const fileInput = within(dialog).getByLabelText('选择本地壁纸图片')
    const oversized = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' })
    await user.upload(fileInput, oversized)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('不能超过 4 MB')

    const validImage = new File([new Uint8Array([1, 2, 3])], 'wall.png', { type: 'image/png' })
    await user.upload(fileInput, validImage)
    await waitFor(async () => expect((await getNewTabBackground()).kind).toBe('custom'))
    expect(document.querySelector('main.newtab')).toHaveAttribute('data-bg', 'custom')

    await user.click(within(dialog).getByRole('button', { name: '移除壁纸' }))
    await waitFor(() => expect(document.querySelector('main.newtab')).toHaveAttribute('data-bg', 'mesh-aurora'))
    await user.click(within(dialog).getByRole('button', { name: '完成' }))

    await bookmarkRepository.createBookmark({ title: 'Vite', url: 'https://vite.dev/', tagIds: [], newTagNames: [] })
    const vite = (await bookmarkRepository.load()).bookmarks.find((item) => item.title === 'Vite')!
    await bookmarkRepository.setBookmarkPinned(vite.id, true)
    await waitFor(() => expect(screen.getByText('Vite')).toBeInTheDocument())
  })

  it('fetches and executes remote search suggestions when typing keywords', async () => {
    await seedBookmarks()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(['vite', ['vite config', 'vite react']]), { status: 200 }),
    )
    const user = userEvent.setup()
    renderNewTabPage()
    const searchInput = await screen.findByRole('combobox', { name: '搜索网页或收藏' })

    await user.selectOptions(screen.getByRole('combobox', { name: '搜索引擎' }), 'google')
    await user.type(searchInput, 'vite')

    const listbox = await screen.findByRole('listbox', { name: '搜索建议' })
    const suggestionButton = await within(listbox).findByRole('option', { name: 'vite config' })
    await user.click(suggestionButton)

    expect(tabsUpdate).toHaveBeenCalledWith({ url: 'https://www.google.com/search?q=vite%20config' })
  })

  it('manages custom search engines and searches with the saved template', async () => {
    await seedBookmarks()
    const user = userEvent.setup()
    const { unmount } = renderNewTabPage()
    const engineSelector = () => screen.getByRole('combobox', { name: '搜索引擎' })
    await screen.findByRole('list')
    await user.selectOptions(engineSelector(), 'manage')
    const dialog = within(screen.getByRole('dialog', { name: '管理自定义搜索引擎' }))
    const name = dialog.getByRole('textbox', { name: '引擎名称' })
    const url = dialog.getByRole('textbox', { name: '搜索网址' })
    const add = dialog.getByRole('button', { name: '添加引擎' })
    await user.type(name, '百科')
    await user.type(url, 'https://example.com/search')
    await user.click(add)
    expect(dialog.getByRole('alert')).toHaveTextContent('包含 %s')
    expect(await getSearchEngine()).toBe('browser')

    await user.type(url, '?q=%s')
    await user.click(add)
    await waitFor(() => expect(engineSelector()).toHaveDisplayValue('百科'))
    await user.click(dialog.getByRole('button', { name: '编辑 百科' }))
    await user.clear(name)
    await user.type(name, '维基百科')
    await user.click(dialog.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(engineSelector()).toHaveDisplayValue('维基百科'))
    await user.click(dialog.getByRole('button', { name: '关闭' }))
    unmount()
    renderNewTabPage()
    await waitFor(() => expect(engineSelector()).toHaveDisplayValue('维基百科'))

    const search = screen.getByRole('combobox', { name: '搜索网页或收藏' })
    await user.type(search, 'git')
    expect(within(screen.getByRole('listbox')).getByText('GitHub')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: '中文 & Git' } })
    await user.keyboard('{Enter}')
    const destination = 'https://example.com/search?q=%E4%B8%AD%E6%96%87%20%26%20Git'
    expect(tabsUpdate).toHaveBeenCalledWith({ url: destination })
    fireEvent.keyDown(search, { key: 'Enter', ctrlKey: true })
    expect(tabsCreate).toHaveBeenCalledWith({ url: destination, active: false })
    expect(fetch).not.toHaveBeenCalled()

    await user.selectOptions(engineSelector(), 'manage')
    await user.click(screen.getByRole('button', { name: '删除 维基百科' }))
    await waitFor(() => expect(engineSelector()).toHaveDisplayValue('默认引擎'))
    expect(await getSearchEngine()).toBe('browser')
  })

  it('waits for the saved engine before suggesting or submitting a search', async () => {
    await seedBookmarks()
    await setSearchEngine({
      selected: 'custom:wiki',
      customEngines: [{ id: 'custom:wiki', label: '维基百科', urlTemplate: 'https://example.com/?q=%s' }],
    })
    const saved = await getSearchEngine()
    let finishRead!: () => void
    const engineRead = new Promise<void>((resolve) => { finishRead = resolve })
    vi.spyOn(preferences, 'getSearchEngine').mockImplementationOnce(async () => {
      await engineRead
      return saved
    })
    renderNewTabPage()
    const search = screen.getByRole('combobox', { name: '搜索网页或收藏' })
    fireEvent.change(search, { target: { value: 'git' } })
    await screen.findByRole('list')
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 180)) })

    expect(screen.getByRole('combobox', { name: '搜索引擎' })).toBeDisabled()
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(searchQuery).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    await act(async () => { finishRead() })
    expect(screen.getByText('使用 维基百科 搜索 “git”')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not recreate a custom engine deleted while its editor is open', async () => {
    await setSearchEngine({
      selected: 'custom:wiki',
      customEngines: [{ id: 'custom:wiki', label: '维基百科', urlTemplate: 'https://example.com/?q=%s' }],
    })
    const user = userEvent.setup()
    renderNewTabPage()
    const selector = screen.getByRole('combobox', { name: '搜索引擎' })
    await waitFor(() => expect(selector).toHaveDisplayValue('维基百科'))
    await user.selectOptions(selector, 'manage')
    await user.click(screen.getByRole('button', { name: '编辑 维基百科' }))
    await act(async () => { await setSearchEngine('browser') })
    await user.click(screen.getByRole('button', { name: '保存修改' }))
    expect(screen.getByRole('alert')).toHaveTextContent('此引擎已删除')
    expect(await getSearchEngine()).toBe('browser')
  })

  it('applies both wallpaper sources and requests Wallhaven only after user approval', async () => {
    const decode = mockWallpaperImage()
    const user = userEvent.setup()
    const { unmount } = renderNewTabPage()
    await user.click(screen.getByRole('button', { name: '背景设置' }))
    const sources = within(screen.getByRole('region', { name: '壁纸来源' }))
    await user.click(sources.getByRole('button', { name: 'Unsplash' }))
    await user.click(sources.getByRole('button', { name: '应用 山间湖泊' }))
    expect(await screen.findByRole('link', { name: 'Jonny Gios / Unsplash' })).toHaveAttribute('href', expect.stringContaining('unsplash.com/photos/'))
    expect(permissionsRequest).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    permissionsRequest.mockResolvedValueOnce(false)
    await user.click(sources.getByRole('button', { name: 'Wallhaven' }))
    expect(await sources.findByRole('alert')).toHaveTextContent('需要允许访问 wallhaven.cc')
    expect(fetch).not.toHaveBeenCalled()
    expect((await getNewTabBackground()).kind).toBe('fixed-wallpaper')

    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ data: [
      { ...wallhavenPhoto, thumbs: { small: 'https://other.example/image.jpg' } },
      { ...wallhavenPhoto, purity: 'nsfw' },
      wallhavenPhoto,
    ] })))
    await user.click(sources.getByRole('button', { name: '加载壁纸' }))
    expect(permissionsRequest).toHaveBeenLastCalledWith({ origins: ['https://wallhaven.cc/*'] })
    expect(fetch).toHaveBeenCalledWith(WALLHAVEN_API_URL, { credentials: 'omit', signal: expect.any(AbortSignal) })
    const photo = await sources.findByRole('button', { name: '应用 Wallhaven 49w8od' })
    decode.mockRejectedValueOnce(new Error('Image failed to load'))
    await user.click(photo)
    const dialog = within(screen.getByRole('dialog', { name: '背景设置' }))
    expect(await dialog.findByText('无法加载 Wallhaven 原图，请重试或选择其他壁纸。')).toBeInTheDocument()
    expect(await getNewTabBackground()).toEqual({ kind: 'fixed-wallpaper', wallpaper: { source: 'unsplash', id: 'mountain-lake' } })

    await user.click(photo)
    expect(await screen.findByRole('link', { name: '图片来源：Wallhaven' })).toHaveAttribute('href', 'https://wallhaven.cc/w/49w8od')
    expect(await getNewTabBackground()).toEqual(wallhavenBackground)

    unmount()
    renderNewTabPage()
    expect(await screen.findByRole('link', { name: '图片来源：Wallhaven' })).toBeInTheDocument()
    expect(document.querySelector('main.newtab')).toHaveStyle({ backgroundImage: `url("${wallhavenPhoto.path}")` })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('shows a usable default background when a saved Wallhaven image no longer loads', async () => {
    mockWallpaperImage().mockRejectedValueOnce(new Error('Image failed to load'))
    await setNewTabBackground(wallhavenBackground)
    renderNewTabPage()

    expect(await screen.findByText('无法显示已保存的 Wallhaven 壁纸，可在背景设置中重新选择。')).toBeInTheDocument()
    expect(document.querySelector('main.newtab')).toHaveAttribute('data-bg', 'mesh-aurora')
    expect(screen.queryByRole('link', { name: '图片来源：Wallhaven' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '背景设置' })).toBeEnabled()
    expect(await getNewTabBackground()).toEqual(wallhavenBackground)
  })

  it.each([false, true])('keeps the newer background after a closed picker finishes loading an older image (repeated open: %j)', async (repeatedOpen) => {
    const user = userEvent.setup()
    let finishLoading!: () => void
    const decode = mockWallpaperImage().mockReturnValueOnce(new Promise<void>((resolve) => { finishLoading = resolve }))
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ data: [wallhavenPhoto] })))
    renderNewTabPage()

    const openPicker = async () => {
      await user.click(screen.getByRole('button', { name: '背景设置' }))
      return within(screen.getByRole('region', { name: '壁纸来源' }))
    }
    const first = await openPicker()
    await user.click(first.getByRole('button', { name: 'Wallhaven' }))
    await user.click(await first.findByRole('button', { name: '应用 Wallhaven 49w8od' }))
    expect(decode).toHaveBeenCalledTimes(1)
    if (repeatedOpen) {
      const settings = screen.getByRole('button', { name: '背景设置' })
      for (let count = 0; count < 40 && document.activeElement !== settings; count++) await user.tab()
      expect(settings).toHaveFocus()
      await user.keyboard('{Enter}')
      expect(screen.getByRole('dialog', { name: '背景设置' })).toBeInTheDocument()
    }
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '背景设置' })).not.toBeInTheDocument()

    const second = await openPicker()
    await user.click(second.getByRole('button', { name: 'Unsplash' }))
    await user.click(second.getByRole('button', { name: '应用 山间湖泊' }))
    await screen.findByRole('link', { name: 'Jonny Gios / Unsplash' })

    await act(async () => finishLoading())
    expect(await getNewTabBackground()).toEqual({ kind: 'fixed-wallpaper', wallpaper: { source: 'unsplash', id: 'mountain-lake' } })
    expect(screen.getByRole('link', { name: 'Jonny Gios / Unsplash' })).toBeInTheDocument()
  })

  it('keeps the last Wallhaven batch and enables retry after a request timeout', async () => {
    const user = userEvent.setup()
    const deadline = new AbortController()
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [wallhavenPhoto] })))
      .mockImplementationOnce((_, options) => new Promise((_, reject) => {
        const signal = options?.signal
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      }))
    renderNewTabPage()
    await user.click(screen.getByRole('button', { name: '背景设置' }))
    const sources = within(screen.getByRole('region', { name: '壁纸来源' }))
    await user.click(sources.getByRole('button', { name: 'Wallhaven' }))
    const previous = await sources.findByRole('button', { name: '应用 Wallhaven 49w8od' })

    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal)
    const refresh = sources.getByRole('button', { name: '换一批' })
    await user.click(refresh)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(refresh).toBeDisabled()
    deadline.abort(new DOMException('timeout', 'TimeoutError'))
    expect(await sources.findByRole('alert')).toHaveTextContent('Wallhaven 响应超时')
    expect(previous).toBeEnabled()
    expect(refresh).toBeEnabled()
  })

  it('keeps the selected bookmark when remote suggestions arrive', async () => {
    await seedBookmarks()
    let resolveResponse!: (response: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(new Promise((resolve) => {
      resolveResponse = resolve
    }))
    renderNewTabPage()
    await screen.findByRole('list')
    const searchInput = screen.getByRole('combobox', { name: '搜索网页或收藏' })

    fireEvent.change(searchInput, { target: { value: 'git' } })
    fireEvent.keyDown(searchInput, { key: 'ArrowDown' })
    const bookmark = screen.getByRole('option', { name: /^GitHub/ })
    expect(bookmark).toHaveAttribute('aria-selected', 'true')

    resolveResponse(new Response(JSON.stringify(['git', ['git tutorial']]), { status: 200 }))
    await screen.findByRole('option', { name: 'git tutorial' })

    expect(bookmark).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(searchInput, { key: 'Enter' })
    expect(tabsUpdate).toHaveBeenCalledWith({ url: 'https://github.com/' })
  })

  it('removes remote suggestions from the previous keyword as soon as the query changes', async () => {
    await seedBookmarks()
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(['react', ['react hooks']]), { status: 200 }),
    )
    renderNewTabPage()
    await screen.findByRole('list')
    const searchInput = screen.getByRole('combobox', { name: '搜索网页或收藏' })

    fireEvent.change(searchInput, { target: { value: 'react' } })
    const previousSuggestion = await screen.findByRole('option', { name: 'react hooks' })

    fireEvent.change(searchInput, { target: { value: 'python' } })
    expect(previousSuggestion).not.toBeInTheDocument()
    fireEvent.keyDown(searchInput, { key: 'ArrowDown' })
    fireEvent.keyDown(searchInput, { key: 'Enter' })
    expect(searchQuery).toHaveBeenCalledWith({ text: 'python', disposition: 'CURRENT_TAB' })
  })

  it('opens manager and settings slots from topbar actions', async () => {
    await seedBookmarks()
    const onOpenManager = vi.fn()
    const user = userEvent.setup()
    renderNewTabPage(onOpenManager)
    await screen.findByRole('list')

    await user.click(screen.getByRole('button', { name: '全屏管理' }))
    expect(onOpenManager).toHaveBeenCalledOnce()

    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(await screen.findByRole('dialog', { name: '设置' })).toBeInTheDocument()
  })

  it('enables, displays, and refreshes Bing daily wallpaper', async () => {
    await seedBookmarks()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (input === BING_WALLPAPER_API_URL) {
        return new Response(JSON.stringify({
          images: [{
            url: '/th?id=OHR.Fuji_1920x1080.jpg',
            title: '富士山日出',
            copyright: '富士山日出 (© Bing)',
            copyrightlink: 'https://www.bing.com/search?q=Fuji',
          }],
        }), { status: 200 })
      }
      return new Response(JSON.stringify(['', []]), { status: 200 })
    })

    const user = userEvent.setup()
    renderNewTabPage()
    await screen.findByRole('list')

    await user.click(screen.getByRole('button', { name: '背景设置' }))
    const dialog = await screen.findByRole('dialog', { name: '背景设置' })
    await user.click(within(dialog).getByRole('button', { name: /Bing 每日壁纸/ }))

    await waitFor(async () => expect(await getNewTabBackground()).toEqual({ kind: 'bing' }))
    expect(document.querySelector('main.newtab')).toHaveAttribute('data-bg', 'bing')
    expect(screen.getByRole('link', { name: '富士山日出 (© Bing)' })).toHaveAttribute(
      'href',
      'https://www.bing.com/search?q=Fuji',
    )

    fetchSpy.mockImplementationOnce(async () => new Response(JSON.stringify({
      images: [{
        url: '/th?id=OHR.Kyoto_1920x1080.jpg',
        title: '京都秋枫',
        copyright: '京都秋枫 (© Bing)',
      }],
    }), { status: 200 }))

    await user.click(within(dialog).getByRole('button', { name: '刷新今日壁纸' }))
    await waitFor(() => {
      expect(within(dialog).getByText('京都秋枫 (© Bing)')).toBeInTheDocument()
      expect(within(document.querySelector('footer.newtab-footer') as HTMLElement).getByText('京都秋枫 (© Bing)')).toBeInTheDocument()
    })

    await user.click(within(dialog).getByRole('button', { name: '完成' }))
    fetchSpy.mockImplementationOnce(async (input) => {
      expect(input).toBe(buildBingWallpaperApiUrl(1))
      return new Response(JSON.stringify({
        images: [{
          url: '/th?id=OHR.Iceland_1920x1080.jpg',
          title: '冰岛极光',
          copyright: '冰岛极光 (© Bing)',
        }],
      }), { status: 200 })
    })

    await user.click(screen.getByRole('button', { name: '刷新壁纸' }))
    await waitFor(() => expect(screen.getByText('冰岛极光 (© Bing)')).toBeInTheDocument())
  })
})
