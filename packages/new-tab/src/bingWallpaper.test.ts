import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installChromeMock } from '@linkdeck/test-utils'
import {
  BING_WALLPAPER_API_URL,
  fetchBingWallpaper,
  getCachedBingWallpaper,
  getLocalDateKey,
  loadBingWallpaper,
  normalizeBingWallpaper,
} from './bingWallpaper'

function mockBingResponse(image: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify({ images: [image] }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('bingWallpaper', () => {
  beforeEach(() => {
    installChromeMock()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fetches, resolves relative Bing URLs, and caches wallpaper for the current day', async () => {
    const today = new Date(2026, 10, 28, 10, 0, 0)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockBingResponse({
        url: '/th?id=OHR.Alps_ZH-CN1234_1920x1080.jpg&pid=hp',
        title: '阿尔卑斯山晨雾',
        copyright: '阿尔卑斯山脉的清晨 (© Photographer)',
        copyrightlink: 'https://www.bing.com/search?q=Alps',
      }),
    )

    const loaded = await loadBingWallpaper({ now: today })
    expect(fetchSpy).toHaveBeenCalledWith(BING_WALLPAPER_API_URL, { signal: undefined })
    expect(loaded).toEqual({
      date: getLocalDateKey(today),
      index: 0,
      imageUrl: 'https://www.bing.com/th?id=OHR.Alps_ZH-CN1234_1920x1080.jpg&pid=hp',
      title: '阿尔卑斯山晨雾',
      copyright: '阿尔卑斯山脉的清晨 (© Photographer)',
      copyrightLink: 'https://www.bing.com/search?q=Alps',
      fetchedAt: today.getTime(),
    })

    // 同一天再次加载应直接命中缓存，不再请求网络。
    const cached = await loadBingWallpaper({ now: today })
    expect(cached).toEqual(loaded)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(await getCachedBingWallpaper()).toEqual(loaded)
  })

  it('refreshes on a new day and falls back to stale cache when silent refresh fails', async () => {
    const day1 = new Date(2026, 10, 27, 9, 0, 0)
    const day2 = new Date(2026, 10, 28, 9, 0, 0)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockBingResponse({
          url: '/th?id=OHR.Day1_1920x1080.jpg',
          title: '第一天',
          copyright: '第一天版权',
        }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        mockBingResponse({
          url: '/th?id=OHR.Day2_1920x1080.jpg',
          title: '第二天',
          copyright: '第二天版权',
        }),
      )

    const first = await loadBingWallpaper({ now: day1 })
    expect(first.title).toBe('第一天')

    const fallback = await loadBingWallpaper({ now: day2 })
    expect(fallback).toEqual(first)

    const forced = await loadBingWallpaper({ force: true, now: day2 })
    expect(forced.title).toBe('第二天')
    expect(forced.date).toBe(getLocalDateKey(day2))
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })

  it('rejects non-Bing or insecure URLs from API responses and stored cache', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockBingResponse({
        url: 'https://evil.example.com/wall.jpg',
        title: '非法来源',
        copyright: '非法来源',
      }),
    )

    await expect(fetchBingWallpaper()).rejects.toThrow('数据异常')
    expect(normalizeBingWallpaper({
      date: '2026-11-28',
      imageUrl: 'http://www.bing.com/insecure.jpg',
      title: '',
      copyright: '',
      fetchedAt: 1,
    })).toBeNull()
  })
})
